import { io, type Socket } from 'socket.io-client';
import {
  ERROR_MESSAGES,
  ErrorCode,
  type Ack,
  type ClientEventName,
  type ErrorCodeValue,
} from '@droply/shared';
import { config } from '../config';

export class SignalingError extends Error {
  constructor(
    readonly code: ErrorCodeValue | 'TIMEOUT' | 'OFFLINE',
    readonly retryAfterMs?: number,
  ) {
    super(
      code === 'TIMEOUT'
        ? 'The server did not respond in time.'
        : code === 'OFFLINE'
          ? 'Cannot reach the Droply server. Check your connection.'
          : ERROR_MESSAGES[code],
    );
    this.name = 'SignalingError';
  }
}

export type SignalingStatus = 'connecting' | 'online' | 'offline';

/**
 * Thin wrapper over a Socket.IO connection to the signaling server.
 *
 * The server only coordinates: it never receives file data. Every request
 * uses an acknowledgement with a timeout so the UI can show a clear error
 * instead of waiting forever.
 */
export class SignalingClient {
  readonly socket: Socket;
  private statusListeners = new Set<(s: SignalingStatus) => void>();
  private reconnectListeners = new Set<() => void>();
  private hasConnected = false;

  constructor(url: string = config.signalingUrl) {
    this.socket = io(url || undefined, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10_000,
      autoConnect: true,
    });
    this.socket.on('connect', () => {
      this.emitStatus('online');
      if (this.hasConnected) for (const l of this.reconnectListeners) l();
      this.hasConnected = true;
    });
    this.socket.on('disconnect', () => this.emitStatus('offline'));
    this.socket.on('connect_error', () => this.emitStatus('offline'));
  }

  get status(): SignalingStatus {
    return this.socket.connected ? 'online' : this.hasConnected ? 'offline' : 'connecting';
  }

  onStatus(listener: (s: SignalingStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Called after the socket reconnects (not on the first connect). */
  onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => this.reconnectListeners.delete(listener);
  }

  on<T>(event: string, listener: (payload: T) => void): () => void {
    this.socket.on(event, listener);
    return () => this.socket.off(event, listener);
  }

  /** Waits for the first connection (or fails after `timeoutMs`). */
  ready(timeoutMs = 10_000): Promise<void> {
    if (this.socket.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new SignalingError('OFFLINE'));
      }, timeoutMs);
      const onConnect = () => {
        cleanup();
        resolve();
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.off('connect', onConnect);
      };
      this.socket.on('connect', onConnect);
    });
  }

  async request<T>(event: ClientEventName, payload: unknown, timeoutMs = 10_000): Promise<T> {
    await this.ready();
    let response: Ack<T>;
    try {
      response = (await this.socket.timeout(timeoutMs).emitWithAck(event, payload)) as Ack<T>;
    } catch {
      throw new SignalingError('TIMEOUT');
    }
    if (!response || typeof response !== 'object') throw new SignalingError(ErrorCode.Internal);
    if (!response.ok) throw new SignalingError(response.error, response.retryAfterMs);
    return response as T;
  }

  /** Fire-and-forget variant for signaling payloads; errors are swallowed. */
  send(event: ClientEventName, payload: unknown): void {
    this.socket.timeout(10_000).emit(event, payload, () => undefined);
  }

  close(): void {
    this.statusListeners.clear();
    this.reconnectListeners.clear();
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }

  private emitStatus(status: SignalingStatus): void {
    for (const l of this.statusListeners) l(status);
  }
}
