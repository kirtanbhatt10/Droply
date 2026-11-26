import {
  LIMITS,
  PROTOCOL_VERSION,
  TransferMessageType as T,
  type ControlMessage,
} from '@droply/shared';
import type { DataChannelLike } from '../connection/types.js';
import { TransferChannel, type TransferChannelOptions } from '../protocol/channel.js';
import type { ChunkFrame } from '../protocol/frame.js';
import { Emitter } from '../utils/emitter.js';
import { IncomingTransfer, type IncomingLimits } from './incoming.js';
import { OutgoingTransfer, type OutgoingOptions, type SourceFile } from './outgoing.js';
import type { SinkFactory } from './sink.js';
import type { TransferSnapshot } from './types.js';

export interface TransferPeerOptions {
  role: 'sender' | 'receiver';
  /** Shown to the other side in HELLO. */
  label: string;
  channel?: TransferChannelOptions;
  /** Receiver: where incoming bytes are stored. */
  sinkFactory?: SinkFactory;
  /** Receiver: size limits for incoming batches. */
  limits?: Partial<IncomingLimits>;
  /**
   * Receiver: return true to accept an offer without asking the user (e.g.
   * the batch the user already approved on the join screen, or a retry).
   */
  autoAccept?: (offer: TransferSnapshot) => boolean;
}

type PeerEvents = {
  hello: { label: string };
  /** A new outgoing or incoming transfer exists. */
  transfer: OutgoingTransfer | IncomingTransfer;
  /** Receiver: an offer needs a user decision. */
  offer: IncomingTransfer;
  update: TransferSnapshot;
  /** The remote side broke the protocol; the channel is closed. */
  violation: string;
  open: void;
  close: void;
};

/**
 * Protocol endpoint for one remote device over one DataChannel at a time.
 *
 * The peer survives channel loss: transfers are marked `interrupted`, and
 * when `attach()` is called with a fresh channel the HELLO exchange tells the
 * receiver which transfer to resume and from where.
 */
export class TransferPeer extends Emitter<PeerEvents> {
  remoteLabel = '';
  private channel: TransferChannel | null = null;
  private readonly transfers = new Map<string, OutgoingTransfer | IncomingTransfer>();
  private readonly queue: OutgoingTransfer[] = [];
  private offPrevious: Array<() => void> = [];
  private violations = 0;

  constructor(private readonly options: TransferPeerOptions) {
    super();
  }

  get isOpen(): boolean {
    return this.channel?.isOpen ?? false;
  }

  /** Uses a (new) DataChannel for this peer. */
  attach(raw: DataChannelLike): void {
    this.detachChannel();
    const channel = new TransferChannel(raw, {
      ...this.options.channel,
      maxChunkBytes: LIMITS.MAX_CHUNK_BYTES,
    });
    this.channel = channel;
    this.offPrevious = [
      channel.on('control', (m) => this.onControl(m)),
      channel.on('frame', (f) => this.onFrame(f)),
      channel.on('violation', (reason) => this.onViolation(reason)),
      channel.on('close', () => this.onChannelClosed()),
    ];

    const onOpen = () => {
      for (const t of this.transfers.values()) if (t instanceof OutgoingTransfer) t.rebind(channel);
      channel.sendControl({
        type: T.Hello,
        v: PROTOCOL_VERSION,
        label: this.options.label.slice(0, LIMITS.DEVICE_LABEL_MAX_LENGTH),
        activeTransferId: this.activeOutgoing()?.transferId ?? null,
      });
      this.emit('open', undefined);
      this.pump();
    };
    if (raw.readyState === 'open') onOpen();
    else {
      const listener = () => {
        raw.removeEventListener('open', listener);
        onOpen();
      };
      raw.addEventListener('open', listener);
    }
  }

  /** Sender: queues a batch. It starts as soon as no other batch is active. */
  send(sources: readonly SourceFile[], options: OutgoingOptions = {}): OutgoingTransfer {
    if (this.options.role !== 'sender') throw new Error('only the sender can send');
    const transfer = new OutgoingTransfer(sources, options);
    this.register(transfer);
    this.queue.push(transfer);
    this.pump();
    return transfer;
  }

  /** Sender: re-sends the files that failed verification in an earlier batch. */
  retry(transferId: string): OutgoingTransfer | null {
    const previous = this.transfers.get(transferId);
    if (!(previous instanceof OutgoingTransfer)) return null;
    const failed = previous.failedSources();
    if (failed.length === 0) return null;
    return this.send(failed, {
      chunkSize: previous.chunkSize,
      label: previous.label,
      retryOf: transferId,
    });
  }

  get(transferId: string): OutgoingTransfer | IncomingTransfer | undefined {
    return this.transfers.get(transferId);
  }

  all(): Array<OutgoingTransfer | IncomingTransfer> {
    return [...this.transfers.values()];
  }

  /** Cancels everything and releases the channel. */
  dispose(reason = 'Connection closed'): void {
    for (const t of this.transfers.values()) t.cancel(reason);
    this.queue.length = 0;
    this.detachChannel(true);
    this.removeAllListeners();
  }

  // ------------------------------------------------------------------------

  private register(transfer: OutgoingTransfer | IncomingTransfer): void {
    this.transfers.set(transfer.transferId, transfer);
    const onUpdate = (snapshot: TransferSnapshot) => {
      this.emit('update', snapshot);
      if (transfer instanceof OutgoingTransfer && !transfer.isActive) this.pump();
    };
    if (transfer instanceof OutgoingTransfer) transfer.on('update', onUpdate);
    else transfer.on('update', onUpdate);
    this.emit('transfer', transfer);
  }

  private activeOutgoing(): OutgoingTransfer | undefined {
    for (const t of this.transfers.values()) {
      if (t instanceof OutgoingTransfer && t.isActive && !this.queue.includes(t)) return t;
    }
    return undefined;
  }

  /** Starts the next queued batch when the channel is open and nothing is in flight. */
  private pump(): void {
    if (!this.channel?.isOpen || this.activeOutgoing()) return;
    const next = this.queue.shift();
    if (!next) return;
    if (!next.isActive) {
      this.pump();
      return;
    }
    try {
      next.start(this.channel);
    } catch {
      next.interrupt();
    }
  }

  private onControl(message: ControlMessage): void {
    if (message.type === T.Hello) {
      this.remoteLabel = message.label;
      this.emit('hello', { label: message.label });
      if (this.options.role === 'receiver') this.resumeAfterHello(message.activeTransferId);
      return;
    }

    if (message.type === T.TransferRequest) {
      if (this.options.role !== 'receiver' || this.transfers.has(message.transferId)) {
        this.onViolation('unexpected transfer request');
        return;
      }
      const busy = [...this.transfers.values()].some((t) => t.isActive);
      const transfer = new IncomingTransfer(message, this.channel!, {
        ...(this.options.sinkFactory ? { sinkFactory: this.options.sinkFactory } : {}),
        ...(this.options.limits ? { limits: this.options.limits } : {}),
      });
      this.register(transfer);
      transfer.once('offer', (offer) => {
        const auto = offer.retryOf !== null && this.transfers.has(offer.retryOf);
        if (auto || this.options.autoAccept?.(offer)) transfer.accept();
        else this.emit('offer', transfer);
      });
      if (busy) transfer.reject('Another transfer is still in progress.');
      return;
    }

    const transfer =
      'transferId' in message && message.transferId
        ? this.transfers.get(message.transferId)
        : undefined;
    if (!transfer) {
      // Messages for unknown transfers are ignored; they may race a cancel.
      return;
    }
    if (message.type === T.TransferManifest) {
      if (transfer instanceof IncomingTransfer) transfer.addManifest(message.files);
      return;
    }
    transfer.handle(message);
  }

  private onFrame(frame: ChunkFrame): void {
    if (this.options.role !== 'receiver') {
      this.onViolation('sender received file data');
      return;
    }
    const active = [...this.transfers.values()].find(
      (t): t is IncomingTransfer =>
        t instanceof IncomingTransfer &&
        (t.currentStatus === 'transferring' || t.currentStatus === 'paused'),
    );
    if (!active) {
      // Chunks already in flight when a transfer was cancelled or failed are
      // expected; drop them. Data with no transfer at all is a violation.
      const recentlyStopped = [...this.transfers.values()].some(
        (t) =>
          t instanceof IncomingTransfer &&
          (t.currentStatus === 'cancelled' || t.currentStatus === 'failed'),
      );
      if (!recentlyStopped) this.onViolation('file data without an accepted transfer');
      return;
    }
    active.handleFrame(frame);
  }

  private resumeAfterHello(activeTransferId: string | null): void {
    for (const t of this.transfers.values()) {
      if (!(t instanceof IncomingTransfer) || t.currentStatus !== 'interrupted') continue;
      if (t.transferId === activeTransferId) void t.rebind(this.channel!);
      else t.cancel('The sender no longer has this transfer.');
    }
  }

  private onViolation(reason: string): void {
    this.violations += 1;
    this.emit('violation', reason);
    // A misbehaving peer gets no second chance on this channel.
    for (const t of this.transfers.values()) {
      if (t.isActive) {
        if (t instanceof IncomingTransfer)
          t.handle({
            type: T.TransferError,
            transferId: t.transferId,
            code: 'PROTOCOL_VIOLATION',
            message: 'The other device sent invalid data.',
          });
        else t.cancel('Protocol violation');
      }
    }
    this.detachChannel(true);
  }

  private onChannelClosed(): void {
    for (const t of this.transfers.values()) t.interrupt();
    this.detachChannel();
    this.emit('close', undefined);
  }

  private detachChannel(close = false): void {
    for (const off of this.offPrevious) off();
    this.offPrevious = [];
    if (this.channel) {
      if (close) this.channel.close();
      else this.channel.release();
    }
    this.channel = null;
  }

  /** Number of protocol violations observed (diagnostics). */
  get violationCount(): number {
    return this.violations;
  }
}
