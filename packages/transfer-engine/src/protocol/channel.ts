import { LIMITS, controlMessageSchema, type ControlMessage } from '@droply/shared';
import type { DataChannelLike } from '../connection/types.js';
import { Emitter } from '../utils/emitter.js';
import { FRAME_HEADER_BYTES, decodeFrame, type ChunkFrame } from './frame.js';

export interface TransferChannelOptions {
  /** Pause sending while `bufferedAmount` is above this many bytes. */
  highWaterMark?: number;
  /** Resume once `bufferedAmount` falls to this many bytes. */
  lowWaterMark?: number;
  /** Largest chunk payload this side will accept. */
  maxChunkBytes?: number;
}

type ChannelEvents = {
  control: ControlMessage;
  frame: ChunkFrame;
  /** The peer sent something that violates the protocol. */
  violation: string;
  close: void;
};

export class ChannelClosedError extends Error {
  constructor() {
    super('DataChannel closed');
    this.name = 'ChannelClosedError';
  }
}

/**
 * Typed wrapper around a DataChannel.
 *
 * - Incoming strings are parsed as JSON and validated against the control
 *   message schema; anything else is reported as a `violation`.
 * - Incoming binary messages are decoded as chunk frames with a size cap.
 * - `sendFrame` honours DataChannel backpressure using `bufferedAmount`,
 *   `bufferedAmountLowThreshold` and the `bufferedamountlow` event, so the
 *   sender never floods the SCTP buffer (Chrome closes the channel when it
 *   overflows).
 */
export class TransferChannel extends Emitter<ChannelEvents> {
  readonly highWaterMark: number;
  readonly lowWaterMark: number;
  private readonly maxChunkBytes: number;
  private closed = false;
  private drainWaiters: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];

  constructor(
    readonly raw: DataChannelLike,
    options: TransferChannelOptions = {},
  ) {
    super();
    this.highWaterMark = options.highWaterMark ?? LIMITS.BUFFER_HIGH_WATER_BYTES;
    this.lowWaterMark = Math.min(
      options.lowWaterMark ?? LIMITS.BUFFER_LOW_WATER_BYTES,
      this.highWaterMark,
    );
    this.maxChunkBytes = options.maxChunkBytes ?? LIMITS.MAX_CHUNK_BYTES;

    raw.binaryType = 'arraybuffer';
    raw.bufferedAmountLowThreshold = this.lowWaterMark;
    raw.addEventListener('message', this.onMessage);
    raw.addEventListener('bufferedamountlow', this.onLow);
    raw.addEventListener('close', this.onClose);
    raw.addEventListener('error', this.onClose);
  }

  get isOpen(): boolean {
    return !this.closed && this.raw.readyState === 'open';
  }

  sendControl(message: ControlMessage): void {
    if (!this.isOpen) throw new ChannelClosedError();
    const json = JSON.stringify(message);
    if (json.length > LIMITS.CONTROL_MESSAGE_MAX_BYTES) {
      throw new RangeError(`control message too large (${json.length} bytes)`);
    }
    this.raw.send(json);
  }

  /** Sends a binary frame, waiting first if the send buffer is above the high-water mark. */
  async sendFrame(frame: Uint8Array<ArrayBuffer>): Promise<void> {
    if (this.raw.bufferedAmount > this.highWaterMark) await this.waitForDrain();
    if (!this.isOpen) throw new ChannelClosedError();
    this.raw.send(frame);
  }

  /** Resolves once `bufferedAmount` drops to the low-water mark. */
  waitForDrain(): Promise<void> {
    if (!this.isOpen) return Promise.reject(new ChannelClosedError());
    if (this.raw.bufferedAmount <= this.lowWaterMark) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.drainWaiters.push({ resolve, reject });
    });
  }

  /** Detaches listeners without closing the underlying channel. */
  release(): void {
    this.raw.removeEventListener('message', this.onMessage);
    this.raw.removeEventListener('bufferedamountlow', this.onLow);
    this.raw.removeEventListener('close', this.onClose);
    this.raw.removeEventListener('error', this.onClose);
    this.markClosed();
  }

  close(): void {
    this.release();
    try {
      this.raw.close();
    } catch {
      /* already closed */
    }
  }

  private readonly onMessage = (event: { data: unknown }): void => {
    if (this.closed) return;
    const { data } = event;
    if (typeof data === 'string') {
      if (data.length > LIMITS.CONTROL_MESSAGE_MAX_BYTES) {
        this.emit('violation', 'oversized control message');
        return;
      }
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        this.emit('violation', 'control message is not JSON');
        return;
      }
      const parsed = controlMessageSchema.safeParse(json);
      if (!parsed.success) {
        this.emit('violation', 'invalid control message');
        return;
      }
      this.emit('control', parsed.data);
      return;
    }
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      try {
        this.emit('frame', decodeFrame(data as ArrayBuffer, this.maxChunkBytes));
      } catch (error) {
        this.emit('violation', (error as Error).message);
      }
      return;
    }
    this.emit('violation', 'unsupported message type');
  };

  private readonly onLow = (): void => {
    if (this.raw.bufferedAmount > this.lowWaterMark) return;
    const waiters = this.drainWaiters;
    this.drainWaiters = [];
    for (const w of waiters) w.resolve();
  };

  private readonly onClose = (): void => {
    if (this.closed) return;
    this.markClosed();
    this.emit('close', undefined);
  };

  private markClosed(): void {
    this.closed = true;
    const waiters = this.drainWaiters;
    this.drainWaiters = [];
    for (const w of waiters) w.reject(new ChannelClosedError());
  }
}

/** Bytes of framing overhead added to each chunk payload. */
export const FRAME_OVERHEAD = FRAME_HEADER_BYTES;
