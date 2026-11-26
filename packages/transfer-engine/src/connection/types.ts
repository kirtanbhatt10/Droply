/**
 * The subset of `RTCDataChannel` the transfer engine relies on. Keeping the
 * engine coded against this interface lets the same protocol code run over a
 * real DataChannel in the browser and an in-memory channel in tests.
 */
export interface DataChannelLike {
  readonly label: string;
  readonly readyState: 'connecting' | 'open' | 'closing' | 'closed';
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  binaryType: string;
  send(data: string | ArrayBuffer | ArrayBufferView<ArrayBuffer>): void;
  addEventListener(type: string, listener: (event: never) => void): void;
  removeEventListener(type: string, listener: (event: never) => void): void;
  close(): void;
}

export type ConnectionRoute = 'direct-lan' | 'direct' | 'relay' | 'unknown';

export type LinkState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';
