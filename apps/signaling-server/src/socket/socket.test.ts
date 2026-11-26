import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { ClientEvent, ErrorCode, ServerEvent, type Ack } from '@droply/shared';
import { createDroplyServer, type DroplyServer } from '../server.js';
import { testConfig } from '../test-helpers.js';
import { createLogger } from '../utils/logger.js';

/**
 * Network-level tests: a real Socket.IO server on an ephemeral port and real
 * Socket.IO clients. These exercise validation, authorization and rate
 * limiting exactly as a browser would hit them (WebRTC itself is not
 * involved; that is covered by the Playwright suite).
 */

let server: DroplyServer;
let url: string;
const sockets: Socket[] = [];

function client(origin?: string): Promise<Socket> {
  const socket = connect(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: origin ? { origin } : {},
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function emit<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown,
): Promise<Ack<T>> {
  return socket.timeout(2000).emitWithAck(event, payload) as Promise<Ack<T>>;
}

function next<T = Record<string, unknown>>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve) => socket.once(event, resolve));
}

async function createRoom(owner: Socket, extra: Record<string, unknown> = {}) {
  const ack = await emit<{
    room: { roomId: string; joinToken: string; ownerPeerId: string; pairingCode: string };
  }>(owner, ClientEvent.RoomCreate, { fileCount: 1, totalSize: 10, ...extra });
  if (!ack.ok) throw new Error(ack.error);
  return ack.room;
}

beforeEach(async () => {
  server = createDroplyServer({ config: testConfig(), logger: createLogger('silent') });
  const address = await server.listen();
  url = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.disconnect();
  await server.close();
});

describe('signaling server over Socket.IO', () => {
  it('serves a health endpoint without leaking details', async () => {
    const res = await fetch(`${url}/healthz`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect((await fetch(`${url}/api/rooms`)).status).toBe(404);
  });

  it('runs the full create → join → approve → signal flow', async () => {
    const owner = await client();
    const receiver = await client();
    const room = await createRoom(owner);

    const preview = await emit<{ preview: { fileCount: number }; joinToken: string }>(
      receiver,
      ClientEvent.RoomPreview,
      { pairingCode: room.pairingCode.toLowerCase() },
    );
    expect(preview.ok && preview.preview.fileCount).toBe(1);

    const request = next<{ peer: { peerId: string } }>(owner, ServerEvent.PeerRequest);
    const join = await emit<{ peerId: string }>(receiver, ClientEvent.RoomJoin, {
      roomId: room.roomId,
      joinToken: room.joinToken,
      label: 'Phone',
    });
    expect(join.ok).toBe(true);
    const { peer } = await request;

    const approved = next<{ ownerPeerId: string }>(receiver, ServerEvent.JoinApproved);
    expect(
      (
        await emit(owner, ClientEvent.PeerDecision, {
          roomId: room.roomId,
          peerId: peer.peerId,
          approve: true,
        })
      ).ok,
    ).toBe(true);
    expect((await approved).ownerPeerId).toBe(room.ownerPeerId);

    const signal = next<{ from: string; payload: unknown }>(receiver, ServerEvent.Signal);
    const offer = { kind: 'description', description: { type: 'offer', sdp: 'v=0\r\n' } };
    expect(
      (
        await emit(owner, ClientEvent.Signal, {
          roomId: room.roomId,
          to: peer.peerId,
          payload: offer,
        })
      ).ok,
    ).toBe(true);
    expect(await signal).toEqual({ roomId: room.roomId, from: room.ownerPeerId, payload: offer });
  });

  it('rejects malformed, oversized and unknown-key payloads', async () => {
    const socket = await client();
    for (const payload of [
      null,
      'x',
      42,
      [],
      { fileCount: 'many' },
      { fileCount: 1, totalSize: 1, admin: true },
    ]) {
      expect(await emit(socket, ClientEvent.RoomCreate, payload)).toEqual({
        ok: false,
        error: ErrorCode.InvalidPayload,
      });
    }
    // Frames above maxHttpBufferSize are refused at the transport layer: the
    // server drops the connection instead of parsing the payload.
    const dropped = next(socket, 'disconnect');
    await expect(
      emit(socket, ClientEvent.RoomPreview, { pairingCode: 'x'.repeat(70_000) }),
    ).rejects.toThrow();
    await dropped;
    expect(server.manager.stats().bindings).toBe(0);
  });

  it('ignores events without an acknowledgement callback', async () => {
    const socket = await client();
    socket.emit(ClientEvent.RoomCreate, { fileCount: 1, totalSize: 1 });
    await new Promise((r) => setTimeout(r, 100));
    expect(server.manager.stats().rooms).toBe(0);
  });

  it('refuses signaling from a socket that is not in the room', async () => {
    const owner = await client();
    const intruder = await client();
    const room = await createRoom(owner);
    const result = await emit(intruder, ClientEvent.Signal, {
      roomId: room.roomId,
      to: room.ownerPeerId,
      payload: { kind: 'restart' },
    });
    expect(result).toEqual({ ok: false, error: ErrorCode.NotAuthorized });
  });

  it('refuses a payload that tries to spoof the sender id', async () => {
    const owner = await client();
    const room = await createRoom(owner);
    const result = await emit(owner, ClientEvent.Signal, {
      roomId: room.roomId,
      to: room.ownerPeerId,
      from: 'AAAAAAAAAAAAAAAA',
      payload: { kind: 'restart' },
    });
    expect(result).toEqual({ ok: false, error: ErrorCode.InvalidPayload });
  });

  it('throttles credential guessing per IP', async () => {
    const owner = await client();
    await createRoom(owner);
    const attacker = await client();
    const results: Ack[] = [];
    for (let i = 0; i < 12; i++) {
      results.push(
        await emit(attacker, ClientEvent.RoomPreview, {
          pairingCode: `ZZZZZZ${'23456789ABCD'[i]}Z`,
        }),
      );
    }
    const errors = results.map((r) => (r.ok ? 'ok' : r.error));
    expect(errors.slice(0, 10).every((e) => e === ErrorCode.RoomUnavailable)).toBe(true);
    expect(errors.slice(10)).toEqual([ErrorCode.RateLimited, ErrorCode.RateLimited]);
  });

  it('rejects WebSocket connections from origins outside the allowlist', async () => {
    await expect(client('https://evil.example')).rejects.toBeTruthy();
    await expect(client('http://localhost:5173')).resolves.toBeTruthy();
  });

  it('cleans up the room when the owner closes it', async () => {
    const owner = await client();
    const receiver = await client();
    const room = await createRoom(owner);
    await emit(receiver, ClientEvent.RoomJoin, { roomId: room.roomId, joinToken: room.joinToken });
    const ended = next<{ reason: string }>(receiver, ServerEvent.RoomEnded);
    expect((await emit(owner, ClientEvent.RoomClose, { roomId: room.roomId })).ok).toBe(true);
    expect((await ended).reason).toBe('closed');
    expect(server.manager.stats()).toEqual({ rooms: 0, bindings: 0 });
  });

  it('releases bindings when sockets disconnect', async () => {
    const owner = await client();
    const receiver = await client();
    const room = await createRoom(owner);
    await emit(receiver, ClientEvent.RoomJoin, { roomId: room.roomId, joinToken: room.joinToken });
    const left = next<{ reason: string }>(owner, ServerEvent.PeerLeft);
    receiver.disconnect();
    expect((await left).reason).toBe('left');
    expect(server.manager.stats().bindings).toBe(1);
  });

  it('notifies everyone and closes rooms on graceful shutdown', async () => {
    const owner = await client();
    await createRoom(owner);
    const ended = next<{ reason: string }>(owner, ServerEvent.RoomEnded);
    await server.close();
    expect((await ended).reason).toBe('closed');
  });
});
