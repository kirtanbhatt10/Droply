import { beforeEach, describe, expect, it } from 'vitest';
import {
  ErrorCode,
  RoomState,
  ServerEvent,
  roomCreateSchema,
  type RoomCreateInput,
} from '@droply/shared';
import { FakeClock, testConfig } from '../test-helpers.js';
import { RoomError, RoomManager } from './room-manager.js';

interface Sent {
  socketId: string;
  event: string;
  payload: Record<string, unknown>;
}

function setup(roomOverrides: Partial<ReturnType<typeof testConfig>['rooms']> = {}) {
  const clock = new FakeClock();
  const sent: Sent[] = [];
  const config = testConfig({ rooms: { ...testConfig().rooms, ...roomOverrides } });
  const manager = new RoomManager({
    config: config.rooms,
    now: clock.now,
    iceServersFor: () => [{ urls: 'stun:stun.example.org' }],
    notify: (socketId, event, payload) =>
      sent.push({ socketId, event, payload: payload as Record<string, unknown> }),
  });
  const create = (
    socketId = 'owner',
    input: RoomCreateInput = { fileCount: 2, totalSize: 100 },
    ip = '1.1.1.1',
  ) => manager.create(socketId, ip, roomCreateSchema.parse(input));
  const eventsFor = (socketId: string, event?: string) =>
    sent.filter((s) => s.socketId === socketId && (!event || s.event === event));
  return { clock, sent, manager, create, eventsFor };
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RoomError);
    expect((error as RoomError).code).toBe(code);
    return;
  }
  throw new Error(`expected RoomError ${code}`);
}

describe('RoomManager', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  describe('creation', () => {
    it('creates rooms with unpredictable credentials and waits for a peer', () => {
      const { room, iceServers } = t.create();
      expect(room.roomId).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(room.ownerToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(room.joinToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(room.ownerToken).not.toBe(room.joinToken);
      expect(room.pairingCode).toMatch(/^[2-9A-HJKMNP-TV-Z]{8}$/);
      expect(room.state).toBe(RoomState.WaitingForPeer);
      expect(iceServers).toHaveLength(1);
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.WaitingForPeer);
    });

    it('never produces sequential or repeated ids', () => {
      const ids = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const { room } = t.manager.create(
          `s${i}`,
          `10.0.${i}.1`,
          roomCreateSchema.parse({ fileCount: 1, totalSize: 1 }),
        );
        ids.add(room.roomId);
      }
      expect(ids.size).toBe(200);
    });

    it('caps TTL and forces one participant unless group sharing is enabled', () => {
      const single = t.create('a', {
        fileCount: 1,
        totalSize: 1,
        ttlSeconds: 86_400,
        maxParticipants: 5,
      });
      expect(single.room.maxParticipants).toBe(1);
      expect(single.room.expiresAt - t.clock.time).toBe(3600 * 1000);

      const group = t.create('b', {
        fileCount: 1,
        totalSize: 1,
        allowGroup: true,
        maxParticipants: 9,
      });
      expect(group.room.maxParticipants).toBe(5);
    });

    it('limits rooms per IP', () => {
      for (let i = 0; i < 10; i++) t.create(`s${i}`);
      expectCode(() => t.create('s-extra'), ErrorCode.TooManyRooms);
    });

    it('closes the previous room when the same socket creates a new one', () => {
      const first = t.create();
      t.create();
      expect(t.manager.stateOf(first.room.roomId)).toBeUndefined();
    });
  });

  describe('joining and approval', () => {
    it('requires a valid join token and does not distinguish missing rooms', () => {
      const { room } = t.create();
      expectCode(
        () => t.manager.join('r', room.roomId, 'x'.repeat(43), '', undefined),
        ErrorCode.RoomUnavailable,
      );
      expectCode(
        () => t.manager.join('r', 'Z'.repeat(22), room.joinToken, '', undefined),
        ErrorCode.RoomUnavailable,
      );
      expectCode(
        () => t.manager.preview({ roomId: room.roomId, joinToken: 'y'.repeat(43) }),
        ErrorCode.RoomUnavailable,
      );
      expectCode(() => t.manager.preview({ pairingCode: 'ZZZZZZZZ' }), ErrorCode.RoomUnavailable);
    });

    it('previews by pairing code and reveals the join token only then', () => {
      const { room } = t.create('owner', {
        fileCount: 3,
        totalSize: 300,
        label: 'Holiday',
        senderLabel: 'MacBook',
      });
      const byCode = t.manager.preview({ pairingCode: room.pairingCode });
      expect(byCode.joinToken).toBe(room.joinToken);
      expect(byCode.preview).toMatchObject({
        fileCount: 3,
        totalSize: 300,
        label: 'Holiday',
        senderLabel: 'MacBook',
      });
      const byLink = t.manager.preview({ roomId: room.roomId, joinToken: room.joinToken });
      expect(byLink.joinToken).toBeUndefined();
      expect(JSON.stringify(byLink)).not.toContain(room.ownerToken);
    });

    it('puts receivers in a pending state until the owner approves', () => {
      const { room } = t.create();
      const join = t.manager.join(
        'r1',
        room.roomId,
        room.joinToken,
        'Pixel',
        'Mozilla/5.0 (Linux; Android 14) Mobile Chrome/120',
      );
      expect(join.status).toBe('pending');

      const request = t.eventsFor('owner', ServerEvent.PeerRequest)[0]!;
      expect(request.payload.peer).toMatchObject({
        peerId: join.peerId,
        label: 'Pixel',
        status: 'pending',
        deviceHint: 'Chrome on Android phone',
      });
      expect(JSON.stringify(request.payload)).not.toContain(join.peerToken);

      // Pending peers cannot signal.
      expectCode(
        () => t.manager.relay('r1', room.roomId, room.ownerPeerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );

      const peer = t.manager.decide('owner', room.roomId, join.peerId, true);
      expect(peer?.status).toBe('approved');
      expect(t.eventsFor('r1', ServerEvent.JoinApproved)[0]!.payload).toMatchObject({
        ownerPeerId: room.ownerPeerId,
      });
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.Connecting);
    });

    it('lets the owner reject a receiver', () => {
      const { room } = t.create();
      const join = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      expect(t.manager.decide('owner', room.roomId, join.peerId, false)).toBeNull();
      expect(t.eventsFor('r1', ServerEvent.JoinRejected)).toHaveLength(1);
      expectCode(
        () => t.manager.decide('owner', room.roomId, join.peerId, true),
        ErrorCode.PeerNotFound,
      );
    });

    it('only lets the owner decide', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.join('r2', room.roomId, room.joinToken, '', undefined);
      expectCode(
        () => t.manager.decide('r2', room.roomId, a.peerId, true),
        ErrorCode.NotAuthorized,
      );
      expectCode(
        () => t.manager.decide('stranger', room.roomId, a.peerId, true),
        ErrorCode.NotAuthorized,
      );
    });

    it('enforces participant limits', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      expectCode(
        () => t.manager.join('r2', room.roomId, room.joinToken, '', undefined),
        ErrorCode.RoomFull,
      );
    });

    it('supports multiple approved receivers in group rooms', () => {
      const { room } = t.create('owner', {
        fileCount: 1,
        totalSize: 1,
        allowGroup: true,
        maxParticipants: 3,
      });
      const peers = ['r1', 'r2', 'r3'].map((s) =>
        t.manager.join(s, room.roomId, room.joinToken, s, undefined),
      );
      for (const p of peers) t.manager.decide('owner', room.roomId, p.peerId, true);
      expectCode(
        () => t.manager.join('r4', room.roomId, room.joinToken, '', undefined),
        ErrorCode.RoomFull,
      );
      expect(
        t.manager.preview({ roomId: room.roomId, joinToken: room.joinToken }).preview
          .participantCount,
      ).toBe(3);
    });

    it('caps pending requests to stop request flooding', () => {
      const { room } = t.create('owner', { fileCount: 1, totalSize: 1, allowGroup: true });
      for (let i = 0; i < 8; i++)
        t.manager.join(`r${i}`, room.roomId, room.joinToken, '', undefined);
      expectCode(
        () => t.manager.join('r9', room.roomId, room.joinToken, '', undefined),
        ErrorCode.RoomFull,
      );
    });

    it('does not let the owner join its own room as a receiver', () => {
      const { room } = t.create();
      expectCode(
        () => t.manager.join('owner', room.roomId, room.joinToken, '', undefined),
        ErrorCode.NotAuthorized,
      );
    });
  });

  describe('signaling relay', () => {
    function connected() {
      const { room } = t.create('owner', { fileCount: 1, totalSize: 1, allowGroup: true });
      const a = t.manager.join('r1', room.roomId, room.joinToken, 'A', undefined);
      const b = t.manager.join('r2', room.roomId, room.joinToken, 'B', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      t.manager.decide('owner', room.roomId, b.peerId, true);
      return { room, a, b };
    }

    it('relays between owner and approved receivers with a server-set sender id', () => {
      const { room, a } = connected();
      t.manager.relay('owner', room.roomId, a.peerId, { kind: 'restart' });
      expect(t.eventsFor('r1', ServerEvent.Signal)[0]!.payload).toEqual({
        roomId: room.roomId,
        from: room.ownerPeerId,
        payload: { kind: 'restart' },
      });
      t.manager.relay('r1', room.roomId, room.ownerPeerId, { kind: 'candidate', candidate: null });
      expect(t.eventsFor('owner', ServerEvent.Signal)[0]!.payload.from).toBe(a.peerId);
    });

    it('blocks receiver-to-receiver signaling', () => {
      const { room, b } = connected();
      expectCode(
        () => t.manager.relay('r1', room.roomId, b.peerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );
    });

    it('blocks cross-room signaling', () => {
      const { room, a } = connected();
      const other = t.manager.create(
        'owner2',
        '2.2.2.2',
        roomCreateSchema.parse({ fileCount: 1, totalSize: 1 }),
      );
      expectCode(
        () => t.manager.relay('owner2', room.roomId, a.peerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );
      expectCode(
        () => t.manager.relay('r1', other.room.roomId, other.room.ownerPeerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );
      expectCode(
        () => t.manager.relay('owner', room.roomId, other.room.ownerPeerId, { kind: 'restart' }),
        ErrorCode.PeerNotFound,
      );
    });

    it('blocks unknown sockets', () => {
      const { room } = connected();
      expectCode(
        () => t.manager.relay('ghost', room.roomId, room.ownerPeerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );
    });
  });

  describe('status reports', () => {
    it('validates owner-reported transitions', () => {
      const { room } = t.create();
      expectCode(
        () => t.manager.reportStatus('owner', room.roomId, RoomState.Transferring),
        ErrorCode.InvalidTransition,
      );
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      expect(t.manager.reportStatus('owner', room.roomId, RoomState.Connected)).toBe(
        RoomState.Connected,
      );
      expect(t.manager.reportStatus('owner', room.roomId, RoomState.Transferring)).toBe(
        RoomState.Transferring,
      );
      expect(t.manager.reportStatus('owner', room.roomId, RoomState.Completed)).toBe(
        RoomState.Completed,
      );
      expectCode(
        () => t.manager.reportStatus('owner', room.roomId, RoomState.Expired),
        ErrorCode.InvalidTransition,
      );
      expectCode(
        () => t.manager.reportStatus('r1', room.roomId, RoomState.Connected),
        ErrorCode.NotAuthorized,
      );
      expect(t.eventsFor('r1', ServerEvent.RoomState).map((e) => e.payload.state)).toContain(
        RoomState.Completed,
      );
    });

    it('falls back to WAITING_FOR_PEER when the last receiver leaves', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      t.manager.reportStatus('owner', room.roomId, RoomState.Connected);
      t.manager.leave('r1', room.roomId);
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.WaitingForPeer);
      expect(t.eventsFor('owner', ServerEvent.PeerLeft)[0]!.payload).toMatchObject({
        peerId: a.peerId,
        reason: 'left',
      });
    });
  });

  describe('expiry, closure and reconnection', () => {
    it('expires rooms and notifies everyone', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.clock.advance(900 * 1000);
      expectCode(
        () => t.manager.preview({ roomId: room.roomId, joinToken: room.joinToken }),
        ErrorCode.RoomUnavailable,
      );
      t.manager.sweep();
      expect(t.manager.stateOf(room.roomId)).toBeUndefined();
      expect(t.eventsFor('owner', ServerEvent.RoomEnded)[0]!.payload).toMatchObject({
        reason: 'expired',
      });
      expect(t.eventsFor('r1', ServerEvent.RoomEnded)).toHaveLength(1);
      expect(t.manager.stats()).toEqual({ rooms: 0, bindings: 0 });
      expectCode(
        () => t.manager.rejoin('r1', room.roomId, a.peerId, a.peerToken),
        ErrorCode.RoomUnavailable,
      );
    });

    it('frees the pairing code and IP quota when a room ends', () => {
      const { room } = t.create();
      t.manager.close('owner', room.roomId);
      expectCode(
        () => t.manager.preview({ pairingCode: room.pairingCode }),
        ErrorCode.RoomUnavailable,
      );
      for (let i = 0; i < 10; i++) t.create(`s${i}`);
    });

    it('keeps the room through a short owner disconnect and resumes with the owner token', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);

      t.manager.disconnect('owner');
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.Disconnected);
      expect(t.eventsFor('r1', ServerEvent.OwnerPresence).at(-1)!.payload.online).toBe(false);

      expectCode(
        () => t.manager.resume('owner-new', room.roomId, 'x'.repeat(43)),
        ErrorCode.RoomUnavailable,
      );
      const resumed = t.manager.resume('owner-new', room.roomId, room.ownerToken);
      expect(resumed.peers).toHaveLength(1);
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.Connecting);
      expect(t.eventsFor('r1', ServerEvent.OwnerPresence).at(-1)!.payload.online).toBe(true);
    });

    it('closes the room when the owner grace period runs out', () => {
      const { room } = t.create();
      t.manager.disconnect('owner');
      t.clock.advance(30_000);
      t.manager.sweep();
      expect(t.manager.stateOf(room.roomId)).toBeUndefined();
    });

    it('lets an approved receiver rejoin within its grace period', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      t.manager.disconnect('r1');
      t.clock.advance(10_000);
      t.manager.sweep();
      const back = t.manager.rejoin('r1b', room.roomId, a.peerId, a.peerToken);
      expect(back).toMatchObject({ status: 'approved', ownerPeerId: room.ownerPeerId });
      t.manager.relay('r1b', room.roomId, room.ownerPeerId, { kind: 'restart' });
      expectCode(
        () => t.manager.rejoin('evil', room.roomId, a.peerId, 'z'.repeat(43)),
        ErrorCode.RoomUnavailable,
      );
    });

    it('drops receivers that do not come back in time', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      t.manager.disconnect('r1');
      t.clock.advance(30_000);
      t.manager.sweep();
      expect(t.eventsFor('owner', ServerEvent.PeerLeft).at(-1)!.payload).toMatchObject({
        reason: 'timeout',
      });
      expect(t.manager.stateOf(room.roomId)).toBe(RoomState.WaitingForPeer);
    });

    it('removes pending receivers immediately on disconnect', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.disconnect('r1');
      expectCode(
        () => t.manager.decide('owner', room.roomId, a.peerId, true),
        ErrorCode.PeerNotFound,
      );
    });

    it('kicks receivers on request', () => {
      const { room } = t.create();
      const a = t.manager.join('r1', room.roomId, room.joinToken, '', undefined);
      t.manager.decide('owner', room.roomId, a.peerId, true);
      t.manager.kick('owner', room.roomId, a.peerId);
      expect(t.eventsFor('r1', ServerEvent.RoomEnded)).toHaveLength(1);
      expectCode(
        () => t.manager.relay('r1', room.roomId, room.ownerPeerId, { kind: 'restart' }),
        ErrorCode.NotAuthorized,
      );
    });

    it('closeAll ends every room', () => {
      t.create('a');
      t.create('b');
      t.manager.closeAll();
      expect(t.manager.stats().rooms).toBe(0);
    });
  });
});
