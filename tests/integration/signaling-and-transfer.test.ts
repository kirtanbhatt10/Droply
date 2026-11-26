import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import {
  ClientEvent,
  ServerEvent,
  type Ack,
  type JoinAck,
  type PeerRequestEvent,
  type RoomCreatedAck,
} from '@droply/shared';
import { TransferPeer, type IncomingTransfer } from '@droply/transfer-engine';
import { createDroplyServer, type DroplyServer } from '../../apps/signaling-server/src/server.js';
import { testConfig } from '../../apps/signaling-server/src/test-helpers.js';
import { createLogger } from '../../apps/signaling-server/src/utils/logger.js';
import { createChannelPair } from '../../packages/transfer-engine/src/testing/memory-channel.js';
import {
  makeFile,
  sha256Hex,
  waitFor,
} from '../../packages/transfer-engine/src/testing/helpers.js';

/**
 * MOCKED integration test.
 *
 * Real: the signaling server, Socket.IO clients, room approval flow, the
 * transfer protocol and SHA-256 verification. Mocked: the WebRTC transport —
 * an in-memory DataChannel pair replaces RTCPeerConnection. Proof of real
 * peer-to-peer WebRTC lives in tests/e2e (Playwright).
 */

let server: DroplyServer;
let url: string;
const sockets: Socket[] = [];

async function client(): Promise<Socket> {
  const s = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    s.once('connect', resolve);
    s.once('connect_error', reject);
  });
  return s;
}

async function request<T>(s: Socket, event: string, payload: unknown): Promise<T> {
  const ack = (await s.timeout(2000).emitWithAck(event, payload)) as Ack<T>;
  if (!ack.ok) throw new Error(ack.error);
  return ack as T;
}

beforeEach(async () => {
  server = createDroplyServer({ config: testConfig(), logger: createLogger('silent') });
  url = `http://127.0.0.1:${(await server.listen()).port}`;
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.disconnect();
  await server.close();
});

describe('room pairing followed by a protocol-level transfer', () => {
  it('pairs through the server, then transfers and verifies files', async () => {
    const owner = await client();
    const phone = await client();
    const sources = [makeFile('a.bin', 700_000, 1), makeFile('dir/b.txt', 1234, 2, 'dir/b.txt')];

    const { room } = await request<RoomCreatedAck>(owner, ClientEvent.RoomCreate, {
      fileCount: sources.length,
      totalSize: sources.reduce((n, s) => n + s.file.size, 0),
      senderLabel: 'Laptop',
    });
    const preview = await request<{ preview: { fileCount: number; totalSize: number } }>(
      phone,
      ClientEvent.RoomPreview,
      {
        pairingCode: room.pairingCode,
      },
    );
    expect(preview.preview.fileCount).toBe(2);

    const requested = new Promise<PeerRequestEvent>((r) => owner.once(ServerEvent.PeerRequest, r));
    const join = await request<JoinAck>(phone, ClientEvent.RoomJoin, {
      roomId: room.roomId,
      joinToken: room.joinToken,
      label: 'Phone',
    });
    const { peer } = await requested;
    expect(peer.peerId).toBe(join.peerId);

    const approved = new Promise((r) => phone.once(ServerEvent.JoinApproved, r));
    await request(owner, ClientEvent.PeerDecision, {
      roomId: room.roomId,
      peerId: peer.peerId,
      approve: true,
    });
    await approved;

    // Stand-in for the WebRTC DataChannel the browsers would now open.
    const [a, b] = createChannelPair();
    const sender = new TransferPeer({ role: 'sender', label: 'Laptop' });
    const receiver = new TransferPeer({
      role: 'receiver',
      label: 'Phone',
      autoAccept: (offer) =>
        offer.files.length === preview.preview.fileCount &&
        offer.totalBytes === preview.preview.totalSize,
    });
    sender.attach(a);
    receiver.attach(b);
    const out = sender.send(sources);

    await request(owner, ClientEvent.RoomStatus, { roomId: room.roomId, state: 'CONNECTED' });
    await request(owner, ClientEvent.RoomStatus, { roomId: room.roomId, state: 'TRANSFERRING' });
    await waitFor(() => out.snapshot().status === 'completed');
    await request(owner, ClientEvent.RoomStatus, { roomId: room.roomId, state: 'COMPLETED' });
    expect(server.manager.stateOf(room.roomId)).toBe('COMPLETED');

    const incoming = receiver.all()[0] as IncomingTransfer;
    const files = incoming.snapshot().files;
    expect(files.map((f) => f.path)).toEqual(['a.bin', 'dir/b.txt']);
    for (const [i, f] of files.entries())
      expect(await sha256Hex(f.blob!)).toBe(await sha256Hex(sources[i]!.file));

    // The owner closes the room; the server forgets it entirely.
    await request(owner, ClientEvent.RoomClose, { roomId: room.roomId });
    expect(server.manager.stats()).toEqual({ rooms: 0, bindings: 0 });
  });
});
