import {
  LIMITS,
  TransferMessageType as T,
  checkRelativePath,
  dedupePaths,
  normalizeMime,
  baseName,
  type ControlMessage,
  type ControlMessageOf,
  type FileDescriptor,
  type ResumePoint,
} from '@droply/shared';
import { IncrementalSha256, digestsEqual } from '../integrity/sha256.js';
import type { TransferChannel } from '../protocol/channel.js';
import type { ChunkFrame } from '../protocol/frame.js';
import { Emitter } from '../utils/emitter.js';
import { SpeedMeter, throttle } from './progress.js';
import { memorySinkFactory, type FileSink, type SinkFactory } from './sink.js';
import {
  ProtocolViolationError,
  isTransferActive,
  type FileProgress,
  type TransferSnapshot,
  type TransferStatus,
} from './types.js';

export interface IncomingLimits {
  /** Largest single file accepted. */
  maxFileBytes: number;
  /** Largest batch accepted (lower it when only in-memory storage is available). */
  maxTotalBytes: number;
}

export interface IncomingOptions {
  sinkFactory?: SinkFactory;
  limits?: Partial<IncomingLimits>;
  now?: () => number;
  /** Queue depth (bytes) at which the receiver asks the sender to pause. */
  flowHighBytes?: number;
  flowLowBytes?: number;
}

type IncomingEvents = {
  update: TransferSnapshot;
  /** The manifest is complete and the transfer awaits a decision. */
  offer: TransferSnapshot;
};

interface ReceiveState {
  sink: FileSink | null;
  hasher: IncrementalSha256;
  expectedSeq: number;
}

/**
 * One batch of files received from one sender.
 *
 * Everything the sender says is validated: manifest bounds, sanitized paths,
 * chunk order (`seq`), chunk sizes, total sizes and finally the SHA-256
 * digest. Any violation fails the transfer and discards partial data.
 *
 * Incoming messages are processed strictly in order through a single async
 * queue, so slow storage cannot reorder writes. When that queue grows past
 * `flowHighBytes` the receiver asks the sender to pause (flow control).
 */
export class IncomingTransfer extends Emitter<IncomingEvents> {
  readonly transferId: string;
  readonly chunkSize: number;
  readonly label: string;
  readonly retryOf: string | null;
  readonly fileCount: number;
  readonly declaredTotal: number;

  private channel: TransferChannel | null;
  private status: TransferStatus = 'collecting';
  private readonly files: FileProgress[] = [];
  private readonly state = new Map<number, ReceiveState>();
  private activeFile: number | null = null;
  private nextFile = 0;
  private receivedTotal = 0;
  private inbox: Promise<void> = Promise.resolve();
  private queuedBytes = 0;
  private flowPaused = false;
  private userPaused = false;
  private remotePaused = false;
  private startedAt: number | null = null;
  private completedAt: number | null = null;
  private error: string | null = null;
  private readonly meter = new SpeedMeter();
  private readonly sinkFactory: SinkFactory;
  private readonly limits: IncomingLimits;
  private readonly now: () => number;
  private readonly flowHigh: number;
  private readonly flowLow: number;
  private readonly reportProgress = throttle(() => {
    this.trySend({
      type: T.TransferProgress,
      transferId: this.transferId,
      bytesReceived: this.receivedTotal,
    });
    this.publish();
  }, 200);

  constructor(
    request: ControlMessageOf<typeof T.TransferRequest>,
    channel: TransferChannel,
    options: IncomingOptions = {},
  ) {
    super();
    this.transferId = request.transferId;
    this.chunkSize = request.chunkSize;
    this.label = request.label;
    this.retryOf = request.retryOf;
    this.fileCount = request.fileCount;
    this.declaredTotal = request.totalSize;
    this.channel = channel;
    this.sinkFactory = options.sinkFactory ?? memorySinkFactory;
    this.limits = {
      maxFileBytes: options.limits?.maxFileBytes ?? LIMITS.MAX_FILE_SIZE_BYTES,
      maxTotalBytes: options.limits?.maxTotalBytes ?? Number.MAX_SAFE_INTEGER,
    };
    this.now = options.now ?? Date.now;
    this.flowHigh = options.flowHighBytes ?? 32 * 1024 * 1024;
    this.flowLow = options.flowLowBytes ?? 8 * 1024 * 1024;

    if (request.totalSize > this.limits.maxTotalBytes) {
      this.rejectInternal('TOO_LARGE', 'This batch is larger than this device can receive.');
    }
  }

  get currentStatus(): TransferStatus {
    return this.status;
  }

  get isActive(): boolean {
    return isTransferActive(this.status);
  }

  /** Adds a manifest page. Emits `offer` once every file is described and valid. */
  addManifest(page: readonly FileDescriptor[]): void {
    if (this.status !== 'collecting') return;
    try {
      for (const descriptor of page) {
        if (descriptor.id !== this.files.length)
          throw new ProtocolViolationError('manifest out of order');
        if (this.files.length >= this.fileCount)
          throw new ProtocolViolationError('manifest too long');
        if (descriptor.size > this.limits.maxFileBytes) {
          this.rejectInternal(
            'TOO_LARGE',
            `“${baseName(descriptor.name)}” is larger than this device accepts.`,
          );
          return;
        }
        const path = checkRelativePath(descriptor.path);
        if (!path.ok) throw new ProtocolViolationError(`unsafe path (${path.reason})`);
        this.files.push({
          id: descriptor.id,
          name: baseName(path.path),
          path: path.path,
          size: descriptor.size,
          mime: normalizeMime(descriptor.mime),
          lastModified: descriptor.lastModified,
          bytes: 0,
          status: 'queued',
        });
      }
      if (this.files.length === this.fileCount) {
        const sum = this.files.reduce((n, f) => n + f.size, 0);
        if (sum !== this.declaredTotal) throw new ProtocolViolationError('manifest size mismatch');
        const unique = dedupePaths(this.files.map((f) => f.path));
        this.files.forEach((f, i) => {
          f.path = unique[i]!;
          f.name = baseName(f.path);
        });
        this.status = 'offered';
        const snap = this.snapshot();
        this.emit('offer', snap);
        this.emit('update', snap);
      }
    } catch (error) {
      this.violation(error as Error);
    }
  }

  accept(): void {
    if (this.status !== 'offered') return;
    this.status = 'transferring';
    this.startedAt = this.now();
    this.trySend({ type: T.TransferAccept, transferId: this.transferId });
    this.publish();
  }

  reject(reason = 'Declined by receiver'): void {
    if (this.status !== 'offered' && this.status !== 'collecting') return;
    this.trySend({ type: T.TransferReject, transferId: this.transferId, reason });
    this.finish('rejected', null);
  }

  pause(): void {
    if (this.status !== 'transferring' && this.status !== 'paused') return;
    this.userPaused = true;
    this.status = 'paused';
    this.sendPauseState();
    this.publish();
  }

  resume(): void {
    if (!this.userPaused) return;
    this.userPaused = false;
    if (this.status === 'paused' && !this.remotePaused) this.status = 'transferring';
    this.sendPauseState();
    this.publish();
  }

  cancel(reason = 'Cancelled by receiver'): void {
    if (!this.isActive) return;
    this.trySend({ type: T.TransferCancel, transferId: this.transferId, reason });
    void this.discardPartial();
    this.finish('cancelled', null);
  }

  handle(message: ControlMessage): void {
    this.enqueue(0, () => this.process(message));
  }

  handleFrame(frame: ChunkFrame): void {
    const size = frame.payload.byteLength;
    this.enqueue(size, () => this.processFrame(frame));
  }

  /** The DataChannel dropped. Keep everything and wait for a reconnect. */
  interrupt(): void {
    if (!this.isActive) return;
    this.channel = null;
    if (this.status === 'transferring' || this.status === 'paused') this.status = 'interrupted';
    else if (this.status === 'offered' || this.status === 'collecting') {
      this.finish('failed', 'The sender disconnected before the transfer started.');
      return;
    }
    this.publish();
  }

  /** Called on reconnect when the sender announces this transfer is still open. */
  async rebind(channel: TransferChannel): Promise<void> {
    if (!this.isActive) return;
    this.channel = channel;
    // Let queued chunks finish writing so the resume point is exact.
    await this.inbox;
    if (!this.isActive) return;
    this.status = this.userPaused ? 'paused' : 'transferring';
    this.remotePaused = false;
    this.flowPaused = false;
    this.pausedSent = false;
    this.trySend({ type: T.TransferResume, transferId: this.transferId, from: this.resumePoint() });
    this.sendPauseState();
    this.publish();
  }

  /** First unfinished file and the number of bytes of it already held. */
  resumePoint(): ResumePoint | null {
    const file = this.files.find((f) => f.status !== 'verified' && f.status !== 'failed');
    if (!file) return null;
    // Restart a file whose FILE_COMPLETE we never processed from our exact byte count.
    return { fileId: file.id, offset: file.bytes };
  }

  snapshot(): TransferSnapshot {
    const verified = this.files.filter((f) => f.status === 'verified').length;
    const failed = this.files.filter((f) => f.status === 'failed').length;
    return {
      transferId: this.transferId,
      direction: 'receive',
      status: this.status,
      label: this.label,
      files: this.files.map((f) => ({ ...f })),
      totalBytes: this.declaredTotal,
      transferredBytes: this.receivedTotal,
      bytesPerSecond: this.status === 'transferring' ? this.meter.bytesPerSecond : 0,
      etaSeconds:
        this.status === 'transferring'
          ? this.meter.etaSeconds(this.declaredTotal - this.receivedTotal)
          : null,
      startedAt: this.startedAt,
      completedAt: this.completedAt,
      pausedBy: this.userPaused ? 'local' : this.remotePaused ? 'remote' : null,
      verifiedFiles: verified,
      failedFiles: failed,
      retryOf: this.retryOf,
      error: this.error,
    };
  }

  // ------------------------------------------------------------------------

  private enqueue(bytes: number, task: () => Promise<void> | void): void {
    this.queuedBytes += bytes;
    if (!this.flowPaused && this.queuedBytes > this.flowHigh && this.isActive) {
      this.flowPaused = true;
      this.sendPauseState();
    }
    this.inbox = this.inbox
      .then(task)
      .catch((error: unknown) => this.violation(error as Error))
      .finally(() => {
        this.queuedBytes -= bytes;
        if (this.flowPaused && this.queuedBytes <= this.flowLow) {
          this.flowPaused = false;
          this.sendPauseState();
        }
      });
  }

  /** Tells the sender to pause while either the user or flow control wants it. */
  private pausedSent = false;
  private sendPauseState(): void {
    const want = this.userPaused || this.flowPaused;
    if (want === this.pausedSent) return;
    this.pausedSent = want;
    this.trySend(
      want
        ? { type: T.TransferPause, transferId: this.transferId }
        : { type: T.TransferResume, transferId: this.transferId, from: null },
    );
  }

  private async process(message: ControlMessage): Promise<void> {
    if (!this.isActive) return;
    switch (message.type) {
      case T.FileMetadata:
        await this.startFile(message.fileId, message.offset);
        break;
      case T.FileComplete:
        await this.completeFile(message.fileId, message.size, message.sha256);
        break;
      case T.TransferPause:
        this.remotePaused = true;
        if (this.status === 'transferring') this.status = 'paused';
        this.publish();
        break;
      case T.TransferResume:
        this.remotePaused = false;
        if (this.status === 'paused' && !this.userPaused) this.status = 'transferring';
        this.publish();
        break;
      case T.TransferCancel:
        await this.discardPartial();
        this.finish('cancelled', message.reason || 'The sender cancelled the transfer.');
        break;
      case T.TransferError:
        await this.discardPartial();
        this.finish('failed', message.message || 'The sender reported an error.');
        break;
      case T.TransferComplete:
        if (this.files.every((f) => f.status === 'verified' || f.status === 'failed'))
          this.finishReceived();
        break;
      default:
        break;
    }
  }

  private async startFile(fileId: number, offset: number): Promise<void> {
    if (this.status !== 'transferring' && this.status !== 'paused') {
      throw new ProtocolViolationError('file data before acceptance');
    }
    const file = this.files[fileId];
    if (!file) throw new ProtocolViolationError('unknown file');
    if (this.activeFile !== null && this.activeFile !== fileId)
      throw new ProtocolViolationError('file overlap');
    if (fileId !== this.nextFile) throw new ProtocolViolationError('files out of order');
    // The sender must continue exactly where we are.
    if (offset !== file.bytes) throw new ProtocolViolationError('offset mismatch');

    let st = this.state.get(fileId);
    if (!st) {
      st = { sink: null, hasher: new IncrementalSha256(), expectedSeq: 0 };
      this.state.set(fileId, st);
    }
    st.sink ??= await this.sinkFactory({
      name: file.name,
      size: file.size,
      transferId: this.transferId,
      fileId,
    });
    st.expectedSeq = Math.floor(offset / this.chunkSize);
    this.activeFile = fileId;
    file.status = 'transferring';
    this.publish();
  }

  private async processFrame(frame: ChunkFrame): Promise<void> {
    if (!this.isActive) return;
    if (this.activeFile === null || frame.fileId !== this.activeFile) {
      throw new ProtocolViolationError('chunk for inactive file');
    }
    const file = this.files[frame.fileId]!;
    const st = this.state.get(frame.fileId)!;
    const length = frame.payload.byteLength;
    if (frame.seq !== st.expectedSeq) throw new ProtocolViolationError('chunk out of sequence');
    if (length === 0 || file.bytes + length > file.size)
      throw new ProtocolViolationError('chunk overflows file');
    if (length !== this.chunkSize && file.bytes + length !== file.size) {
      throw new ProtocolViolationError('short chunk before end of file');
    }

    st.hasher.update(frame.payload);
    st.expectedSeq += 1;
    try {
      await st.sink!.write(frame.payload);
    } catch {
      throw new StorageError();
    }
    file.bytes += length;
    this.receivedTotal += length;
    this.meter.record(this.receivedTotal);
    this.reportProgress();
  }

  private async completeFile(fileId: number, size: number, sha256: string): Promise<void> {
    const file = this.files[fileId];
    if (!file || this.activeFile !== fileId)
      throw new ProtocolViolationError('completion for inactive file');
    if (size !== file.size || file.bytes !== file.size)
      throw new ProtocolViolationError('size mismatch');

    const st = this.state.get(fileId)!;
    file.status = 'verifying';
    this.publish();
    const actual = st.hasher.digestHex();
    const ok = digestsEqual(actual, sha256);
    if (ok) {
      file.blob = await st.sink!.close();
      file.sha256 = actual;
      file.status = 'verified';
    } else {
      // Corrupted data is never handed to the user.
      await st.sink!.abort();
      file.status = 'failed';
    }
    st.sink = null;
    this.state.delete(fileId);
    this.activeFile = null;
    this.nextFile = fileId + 1;
    this.trySend({ type: T.FileVerified, transferId: this.transferId, fileId, ok });
    this.reportProgress.flush();
    if (this.nextFile === this.files.length) this.finishReceived();
    else this.publish();
  }

  private finishReceived(): void {
    const failed = this.files.filter((f) => f.status === 'failed').length;
    this.finish(
      'completed',
      failed > 0 ? `${failed} file(s) failed integrity verification.` : null,
    );
  }

  private violation(error: Error): void {
    if (!this.isActive) return;
    const storage = error instanceof StorageError;
    const code = storage ? 'STORAGE_FAILED' : 'PROTOCOL_VIOLATION';
    const message = storage
      ? 'This device ran out of storage space or cannot store the file.'
      : 'The sender sent invalid data, so the transfer was stopped.';
    this.trySend({ type: T.TransferError, transferId: this.transferId, code, message });
    void this.discardPartial();
    this.finish('failed', message);
  }

  private rejectInternal(code: string, message: string): void {
    this.trySend({ type: T.TransferReject, transferId: this.transferId, reason: message });
    this.finish('rejected', message);
    void code;
  }

  private async discardPartial(): Promise<void> {
    const states = [...this.state.values()];
    this.state.clear();
    await Promise.all(states.map((s) => s.sink?.abort().catch(() => undefined)));
  }

  private finish(status: TransferStatus, error: string | null): void {
    if (!this.isActive) return;
    this.status = status;
    this.error = error;
    this.completedAt = this.now();
    this.reportProgress.cancel();
    for (const f of this.files) {
      if (f.status === 'queued' || f.status === 'transferring' || f.status === 'verifying') {
        f.status = 'cancelled';
      }
    }
    this.publish();
  }

  private trySend(message: ControlMessage): void {
    try {
      this.channel?.sendControl(message);
    } catch {
      /* channel gone */
    }
  }

  private publish(): void {
    this.emit('update', this.snapshot());
  }
}

class StorageError extends Error {
  constructor() {
    super('storage write failed');
    this.name = 'StorageError';
  }
}
