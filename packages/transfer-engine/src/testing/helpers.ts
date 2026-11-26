import { TransferPeer, type TransferPeerOptions } from '../transfer/peer.js';
import type { SourceFile } from '../transfer/outgoing.js';
import {
  createChannelPair,
  type MemoryChannelOptions,
  type MemoryDataChannel,
} from './memory-channel.js';

/** Test-only helpers for wiring two TransferPeers together in memory. */

export function makeFile(name: string, size: number, seed = 1, path = name): SourceFile {
  const data = new Uint8Array(size);
  let x = seed * 2654435761;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    data[i] = x >>> 24;
  }
  return { file: new Blob([data]), name, path, mime: 'application/octet-stream', lastModified: 0 };
}

/** Reference SHA-256 via WebCrypto (independent of the engine's own hasher). */
export async function sha256Hex(data: Blob | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function waitFor(
  predicate: () => boolean,
  timeoutMs = 10_000,
  label = 'condition',
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export interface PeerPair {
  sender: TransferPeer;
  receiver: TransferPeer;
  channels: [MemoryDataChannel, MemoryDataChannel];
  /** Simulates a dropped connection followed by a fresh DataChannel. */
  reconnect(): [MemoryDataChannel, MemoryDataChannel];
}

export function connectPeers(
  options: {
    link?: MemoryChannelOptions;
    sender?: Partial<TransferPeerOptions>;
    receiver?: Partial<TransferPeerOptions>;
  } = {},
): PeerPair {
  const sender = new TransferPeer({ role: 'sender', label: 'Laptop', ...options.sender });
  const receiver = new TransferPeer({
    role: 'receiver',
    label: 'Phone',
    autoAccept: () => true,
    ...options.receiver,
  });
  const channels = createChannelPair(options.link);
  sender.attach(channels[0]);
  receiver.attach(channels[1]);
  const pair: PeerPair = {
    sender,
    receiver,
    channels,
    reconnect() {
      const next = createChannelPair(options.link);
      pair.channels = next;
      sender.attach(next[0]);
      receiver.attach(next[1]);
      return next;
    },
  };
  return pair;
}
