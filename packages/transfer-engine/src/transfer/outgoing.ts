import {
  LIMITS,
  TransferMessageType as T,
  normalizeMime,
  type ControlMessage,
  type FileDescriptor,
  type ResumePoint,
} from '@droply/shared';
import { IncrementalSha256 } from '../integrity/sha256.js';
import { ChannelClosedError, type TransferChannel } from '../protocol/channel.js';
import { encodeFrame } from '../protocol/frame.js';
import { hashPrefix, isValidResumePoint } from '../recovery/resume.js';
import { Emitter } from '../utils/emitter.js';
import { randomId } from '../utils/ids.js';
import { ChunkReader } from './chunk-reader.js';
import { SpeedMeter } from './progress.js';
import {
  TransferAbortedError,
  isTransferActive,
  type FileProgress,
  type TransferSnapshot,
  type TransferStatus,
} from './types.js';

export interface SourceFile {
  file: Blob;
  name: string;
  /** Relative path inside a selected folder, or just the name. */
  path: string;
  mime?: string;
  lastModified?: number;
}

export interface OutgoingOptions {
  chunkSize?: number;
  label?: string;
  retryOf?: string | null;
  now?: () => number;
}

type OutgoingEvents = { update: TransferSnapshot };

/**
 * One batch of files sent to one receiver over one (re-bindable) channel.
 *
 * Files are streamed sequentially in bounded chunks. Each file is hashed
 * incrementally while it is read; the digest travels in FILE_COMPLETE and the
 * receiver answers FILE_VERIFIED. Overall progress is driven by the bytes
 * the *receiver* reports, so the bar never runs ahead of reality.
 */
export class OutgoingTransfer extends Emitter<OutgoingEvents> {
  readonly transferId = randomId();
  readonly chunkSize: number;
  readonly label: string;
  readonly retryOf: string | null;

  private channel: TransferChannel | null = null;
  private status: TransferStatus = 'awaiting-accept';
  private readonly files: FileProgress[];
  private readonly verified = new Map<number, boolean>();
  private readonly pauseReasons = new Set<'local' | 'remote'>();
  private resumeWaiters: Array<() => void> = [];
  private runToken = 0;
  private allSent = false;
  private receivedTotal = 0;
  private startedAt: number | null = null;
  private completedAt: number | null = null;
  private error: string | null = null;
  private readonly meter: SpeedMeter;
  private readonly now: () => number;

  constructor(
    private readonly sources: readonly SourceFile[],
    options: OutgoingOptions = {},
  ) {
    super();
    if (sources.length === 0) throw new RangeError('nothing to send');
    if (sources.length > LIMITS.MAX_FILES_PER_TRANSFER) throw new RangeError('too many files');
    const chunk = options.chunkSize ?? LIMITS.DEFAULT_CHUNK_BYTES;
    this.chunkSize = Math.min(
      LIMITS.MAX_CHUNK_BYTES,
      Math.max(LIMITS.MIN_CHUNK_BYTES, Math.floor(chunk)),
    );
    this.label = (options.label ?? '').slice(0, LIMITS.ROOM_LABEL_MAX_LENGTH);
    this.retryOf = options.retryOf ?? null;
    this.now = options.now ?? Date.now;
    this.meter = new SpeedMeter();
    this.files = sources.map((s, id) => ({
      id,
      name: s.name,
      path: s.path || s.name,
      size: s.file.size,
      mime: normalizeMime(s.mime ?? (s.file as File).type),
      lastModified: Math.max(0, Math.floor(s.lastModified ?? (s.file as File).lastModified ?? 0)),
      bytes: 0,
      status: 'queued',
    }));
  }

  get totalBytes(): number {
    return this.files.reduce((n, f) => n + f.size, 0);
  }

  get isActive(): boolean {
    return isTransferActive(this.status);
  }

  get currentStatus(): TransferStatus {
    return this.status;
  }

  /** Files that failed verification, for a retry batch. */
  failedSources(): SourceFile[] {
    return this.files.filter((f) => f.status === 'failed').map((f) => this.sources[f.id]!);
  }

  /** Sends TRANSFER_REQUEST and the manifest. */
  start(channel: TransferChannel): void {
    this.channel = channel;
    channel.sendControl({
      type: T.TransferRequest,
      transferId: this.transferId,
      fileCount: this.files.length,
      totalSize: this.totalBytes,
      chunkSize: this.chunkSize,
      label: this.label,
      retryOf: this.retryOf,
    });
    for (let i = 0; i < this.files.length; i += LIMITS.MANIFEST_PAGE_SIZE) {
      const page: FileDescriptor[] = this.files
        .slice(i, i + LIMITS.MANIFEST_PAGE_SIZE)
        .map((f) => ({
          id: f.id,
          name: f.name.slice(0, LIMITS.FILE_NAME_MAX_LENGTH),
          path: f.path.slice(0, LIMITS.FILE_PATH_MAX_LENGTH),
          size: f.size,
          mime: f.mime,
          lastModified: f.lastModified,
        }));
      channel.sendControl({ type: T.TransferManifest, transferId: this.transferId, files: page });
    }
    this.publish();
  }

  /** Routes a control message addressed to this transfer. */
  handle(message: ControlMessage): void {
    switch (message.type) {
      case T.TransferAccept:
        if (this.status !== 'awaiting-accept') return;
        this.status = 'transferring';
        this.startedAt = this.now();
        void this.run({ fileId: 0, offset: 0 });
        break;
      case T.TransferReject:
        if (this.status !== 'awaiting-accept') return;
        this.finish('rejected', message.reason || 'The receiver declined the transfer.');
        break;
      case T.TransferProgress:
        this.receivedTotal = Math.min(message.bytesReceived, this.totalBytes);
        this.meter.record(this.receivedTotal);
        this.applyReceived();
        this.publish();
        break;
      case T.FileVerified: {
        const file = this.files[message.fileId];
        if (!file || this.verified.has(file.id)) return;
        this.verified.set(file.id, message.ok);
        file.status = message.ok ? 'verified' : 'failed';
        file.bytes = message.ok ? file.size : file.bytes;
        this.maybeComplete();
        this.publish();
        break;
      }
      case T.TransferPause:
        if (!this.isActive) return;
        this.pauseReasons.add('remote');
        if (this.status === 'transferring') this.status = 'paused';
        this.publish();
        break;
      case T.TransferResume:
        this.onRemoteResume(message.from);
        break;
      case T.TransferCancel:
        this.abortRun();
        this.finish('cancelled', message.reason || 'The receiver cancelled the transfer.');
        break;
      case T.TransferError:
        this.abortRun();
        this.finish('failed', message.message || 'The receiver reported an error.');
        break;
      default:
        break;
    }
  }

  pause(): void {
    if (!this.isActive || this.status === 'awaiting-accept') return;
    this.pauseReasons.add('local');
    if (this.status === 'transferring') this.status = 'paused';
    this.trySend({ type: T.TransferPause, transferId: this.transferId });
    this.publish();
  }

  resume(): void {
    if (!this.pauseReasons.delete('local')) return;
    this.trySend({ type: T.TransferResume, transferId: this.transferId, from: null });
    this.wakeIfUnpaused();
  }

  cancel(reason = 'Cancelled by sender'): void {
    if (!this.isActive) return;
    this.trySend({ type: T.TransferCancel, transferId: this.transferId, reason });
    this.abortRun();
    this.finish('cancelled', null);
  }

  /** The channel dropped: stop the send loop and wait for a new channel. */
  interrupt(): void {
    if (!this.isActive) return;
    this.abortRun();
    this.channel = null;
    if (this.status !== 'awaiting-accept') this.status = 'interrupted';
    else this.finish('failed', 'The connection closed before the receiver answered.');
    this.publish();
  }

  /** A new channel is available; the receiver will tell us where to resume. */
  rebind(channel: TransferChannel): void {
    if (!this.isActive) return;
    this.channel = channel;
  }

  snapshot(): TransferSnapshot {
    const transferred = this.files.reduce((n, f) => n + f.bytes, 0);
    return {
      transferId: this.transferId,
      direction: 'send',
      status: this.status,
      label: this.label,
      files: this.files.map((f) => ({ ...f })),
      totalBytes: this.totalBytes,
      transferredBytes: transferred,
      bytesPerSecond: this.status === 'transferring' ? this.meter.bytesPerSecond : 0,
      etaSeconds:
        this.status === 'transferring'
          ? this.meter.etaSeconds(this.totalBytes - transferred)
          : null,
      startedAt: this.startedAt,
      completedAt: this.completedAt,
      pausedBy: this.pauseReasons.has('local')
        ? 'local'
        : this.pauseReasons.has('remote')
          ? 'remote'
          : null,
      verifiedFiles: [...this.verified.values()].filter(Boolean).length,
      failedFiles: [...this.verified.values()].filter((ok) => !ok).length,
      retryOf: this.retryOf,
      error: this.error,
    };
  }

  // ------------------------------------------------------------------------

  private onRemoteResume(from: ResumePoint | null): void {
    if (!this.isActive) return;
    if (this.status === 'interrupted') {
      // Reconnect: restart the send loop from the receiver's resume point.
      if (from === null) {
        // The receiver already holds everything; only verification messages were lost.
        this.allSent = true;
        this.status = 'transferring';
        this.maybeComplete();
        this.publish();
        return;
      }
      const file = this.files[from.fileId];
      if (!file || !isValidResumePoint(from, this.files.length, file.size, this.chunkSize)) {
        this.failWithError('INVALID_RESUME', 'The receiver sent an invalid resume point.');
        return;
      }
      this.pauseReasons.delete('remote');
      this.status = this.pauseReasons.size > 0 ? 'paused' : 'transferring';
      this.publish();
      void this.run(from);
      return;
    }
    this.pauseReasons.delete('remote');
    this.wakeIfUnpaused();
  }

  private async run(from: ResumePoint): Promise<void> {
    const token = ++this.runToken;
    this.allSent = false;
    try {
      for (let id = from.fileId; id < this.files.length; id++) {
        if (this.verified.has(id)) continue;
        await this.sendFile(id, id === from.fileId ? from.offset : 0, token);
      }
      this.allSent = true;
      this.maybeComplete();
      this.publish();
    } catch (error) {
      if (error instanceof TransferAbortedError || token !== this.runToken) return;
      if (error instanceof ChannelClosedError) {
        this.interrupt();
        return;
      }
      const message =
        (error as Error)?.name === 'NotReadableError'
          ? 'A file could not be read. It may have been moved or changed.'
          : 'Sending failed unexpectedly.';
      this.failWithError('SEND_FAILED', message);
    }
  }

  private async sendFile(id: number, offset: number, token: number): Promise<void> {
    const source = this.sources[id]!;
    const file = this.files[id]!;
    const channel = this.requireChannel();
    const hasher = new IncrementalSha256();

    file.status = 'transferring';
    if (offset > 0) await hashPrefix(source.file, offset, hasher, () => this.checkpoint(token));
    channel.sendControl({ type: T.FileMetadata, transferId: this.transferId, fileId: id, offset });

    const reader = new ChunkReader(source.file, this.chunkSize, offset);
    let seq = Math.floor(offset / this.chunkSize);
    for (;;) {
      await this.checkpoint(token);
      const chunk = await reader.next();
      if (!chunk) break;
      hasher.update(chunk);
      await this.requireChannel().sendFrame(encodeFrame(id, seq, chunk));
      seq += 1;
    }
    await this.checkpoint(token);
    file.status = 'verifying';
    this.requireChannel().sendControl({
      type: T.FileComplete,
      transferId: this.transferId,
      fileId: id,
      size: file.size,
      sha256: hasher.digestHex(),
    });
    this.publish();
  }

  private async checkpoint(token: number): Promise<void> {
    for (;;) {
      if (token !== this.runToken || !this.isActive) throw new TransferAbortedError();
      if (this.pauseReasons.size === 0) return;
      await new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
    }
  }

  private wakeIfUnpaused(): void {
    if (this.pauseReasons.size > 0) {
      this.publish();
      return;
    }
    if (this.status === 'paused') this.status = 'transferring';
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    for (const w of waiters) w();
    this.publish();
  }

  private abortRun(): void {
    this.runToken += 1;
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    for (const w of waiters) w();
  }

  private maybeComplete(): void {
    if (!this.allSent || this.verified.size < this.files.length || !this.isActive) return;
    const verifiedFiles = [...this.verified.values()].filter(Boolean).length;
    this.trySend({
      type: T.TransferComplete,
      transferId: this.transferId,
      verifiedFiles,
      failedFiles: this.files.length - verifiedFiles,
    });
    this.finish(
      'completed',
      verifiedFiles === this.files.length ? null : 'Some files failed verification.',
    );
  }

  private applyReceived(): void {
    let remaining = this.receivedTotal;
    for (const file of this.files) {
      if (file.status === 'verified') {
        remaining -= file.size;
        continue;
      }
      const bytes = Math.max(0, Math.min(file.size, remaining));
      if (file.status !== 'failed') file.bytes = bytes;
      remaining -= file.size;
    }
  }

  private failWithError(code: string, message: string): void {
    this.trySend({ type: T.TransferError, transferId: this.transferId, code, message });
    this.abortRun();
    this.finish('failed', message);
  }

  private finish(status: TransferStatus, error: string | null): void {
    if (!this.isActive) return;
    this.status = status;
    this.error = error;
    this.completedAt = this.now();
    this.pauseReasons.clear();
    for (const f of this.files) {
      if (f.status === 'queued' || f.status === 'transferring' || f.status === 'verifying') {
        f.status = status === 'completed' ? f.status : 'cancelled';
      }
    }
    this.publish();
  }

  private requireChannel(): TransferChannel {
    if (!this.channel || !this.channel.isOpen) throw new ChannelClosedError();
    return this.channel;
  }

  private trySend(message: ControlMessage): void {
    try {
      this.channel?.sendControl(message);
    } catch {
      /* channel already gone; the state change still applies locally */
    }
  }

  private publish(): void {
    this.emit('update', this.snapshot());
  }
}
