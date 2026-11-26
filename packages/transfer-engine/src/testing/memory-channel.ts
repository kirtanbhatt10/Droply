import type { DataChannelLike } from '../connection/types.js';

/**
 * In-memory stand-in for a pair of connected RTCDataChannels. **Test only.**
 *
 * It models the parts of the real thing that matter to the transfer engine:
 * asynchronous delivery, `bufferedAmount` growing as data is queued and
 * draining at a configurable rate, `bufferedamountlow` events, and a hard
 * buffer limit that closes the channel like Chrome does on overflow.
 *
 * Passing these tests does NOT prove real peer-to-peer WebRTC works — that
 * is what the Playwright suite in tests/e2e is for.
 */
export interface MemoryChannelOptions {
  /** Bytes delivered per tick (simulated link speed). */
  bytesPerTick?: number;
  /** Delay between ticks in ms. */
  tickMs?: number;
  /** Close the channel if bufferedAmount exceeds this (Chrome: 16 MiB). */
  maxBuffered?: number;
}

type Listener = (event: never) => void;

export class MemoryDataChannel implements DataChannelLike {
  readonly label = 'droply';
  readyState: DataChannelLike['readyState'] = 'connecting';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  binaryType = 'arraybuffer';
  peer: MemoryDataChannel | null = null;
  /** Largest bufferedAmount ever observed (lets tests assert backpressure). */
  peakBuffered = 0;
  sentMessages = 0;
  /** Optional hook to tamper with or drop outgoing messages in tests. */
  intercept: ((data: string | ArrayBuffer) => string | ArrayBuffer | null) | null = null;

  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly queue: Array<string | ArrayBuffer> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: Required<MemoryChannelOptions>) {}

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | ArrayBuffer | ArrayBufferView<ArrayBuffer>): void {
    if (this.readyState !== 'open') throw new DOMException('channel not open', 'InvalidStateError');
    let message: string | ArrayBuffer =
      typeof data === 'string'
        ? data
        : data instanceof ArrayBuffer
          ? data.slice(0)
          : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    if (this.intercept) {
      const replaced = this.intercept(message);
      if (replaced === null) return;
      message = replaced;
    }
    const size = typeof message === 'string' ? message.length : message.byteLength;
    this.bufferedAmount += size;
    this.peakBuffered = Math.max(this.peakBuffered, this.bufferedAmount);
    this.sentMessages += 1;
    if (this.bufferedAmount > this.options.maxBuffered) {
      this.close();
      return;
    }
    this.queue.push(message);
    this.schedule();
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.queue.length = 0;
    this.bufferedAmount = 0;
    if (this.timer) clearTimeout(this.timer);
    setTimeout(() => this.dispatch('close', {}), 0);
    const peer = this.peer;
    if (peer && peer.readyState !== 'closed') peer.close();
  }

  /** Simulates a network drop: both ends close without draining. */
  drop(): void {
    this.close();
  }

  open(): void {
    this.readyState = 'open';
    setTimeout(() => this.dispatch('open', {}), 0);
  }

  private schedule(): void {
    if (this.timer || this.readyState !== 'open') return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deliver();
    }, this.options.tickMs);
  }

  private deliver(): void {
    let budget = this.options.bytesPerTick;
    while (budget > 0 && this.queue.length > 0 && this.readyState === 'open') {
      const message = this.queue.shift()!;
      const size = typeof message === 'string' ? message.length : message.byteLength;
      budget -= size;
      this.bufferedAmount -= size;
      this.peer?.dispatch('message', { data: message });
    }
    if (this.bufferedAmount <= this.bufferedAmountLowThreshold)
      this.dispatch('bufferedamountlow', {});
    if (this.queue.length > 0) this.schedule();
  }

  dispatch(type: string, event: object): void {
    for (const l of [...(this.listeners.get(type) ?? [])]) (l as (e: object) => void)(event);
  }
}

export function createChannelPair(
  options: MemoryChannelOptions = {},
): [MemoryDataChannel, MemoryDataChannel] {
  const opts: Required<MemoryChannelOptions> = {
    bytesPerTick: options.bytesPerTick ?? 1024 * 1024,
    tickMs: options.tickMs ?? 0,
    maxBuffered: options.maxBuffered ?? 16 * 1024 * 1024,
  };
  const a = new MemoryDataChannel(opts);
  const b = new MemoryDataChannel(opts);
  a.peer = b;
  b.peer = a;
  a.open();
  b.open();
  return [a, b];
}
