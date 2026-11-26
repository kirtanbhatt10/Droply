import {
  ErrorCode,
  LIMITS,
  OWNER_REPORTABLE_STATES,
  RoomState,
  ServerEvent,
  canTransition,
  isTerminal,
  type ErrorCodeValue,
  type IceServerConfig,
  type JoinAck,
  type OwnerRoomInfo,
  type PeerStatus,
  type PeerSummary,
  type PreviewAck,
  type RejoinAck,
  type RoomCreatePayload,
  type RoomCreatedAck,
  type RoomStateValue,
  type ServerEventName,
  type SignalPayload,
} from '@droply/shared';
import type { AppConfig } from '../config/env.js';
import { newPairingCode, newPeerId, newRoomId, newSecret, safeEqual } from '../utils/crypto.js';
import { deviceHintFromUserAgent } from '../utils/device-hint.js';

/**
 * Authoritative, in-memory room registry.
 *
 * This class is transport-agnostic: it knows sockets only by id and reports
 * outgoing messages through the `notify` callback. That keeps every security
 * decision (who may join, who may signal whom) in one unit-testable place.
 *
 * Nothing here ever touches file contents — rooms hold only coordination
 * metadata, and they disappear on expiry, closure or process restart.
 */

export class RoomError extends Error {
  constructor(readonly code: ErrorCodeValue) {
    super(code);
    this.name = 'RoomError';
  }
}

export type Notify = (socketId: string, event: ServerEventName, payload: unknown) => void;

interface Peer {
  peerId: string;
  peerToken: string;
  label: string;
  deviceHint: string;
  status: PeerStatus;
  socketId: string | null;
  requestedAt: number;
  disconnectedAt: number | null;
}

interface Room {
  id: string;
  ownerToken: string;
  joinToken: string;
  pairingCode: string;
  label: string;
  senderLabel: string;
  fileCount: number;
  totalSize: number;
  createdAt: number;
  expiresAt: number;
  maxParticipants: number;
  allowGroup: boolean;
  state: RoomStateValue;
  ownerIp: string;
  owner: { peerId: string; socketId: string | null; disconnectedAt: number | null };
  peers: Map<string, Peer>;
}

interface Binding {
  roomId: string;
  peerId: string;
  role: 'owner' | 'peer';
}

export interface RoomManagerOptions {
  config: AppConfig['rooms'];
  notify: Notify;
  iceServersFor: (label: string) => IceServerConfig[];
  now?: () => number;
}

const ACTIVE_STATES: ReadonlySet<RoomStateValue> = new Set([
  RoomState.Connecting,
  RoomState.Connected,
  RoomState.Transferring,
  RoomState.Completed,
  RoomState.Failed,
]);

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly codes = new Map<string, string>();
  private readonly bindings = new Map<string, Binding>();
  private readonly roomsByIp = new Map<string, number>();
  private readonly config: AppConfig['rooms'];
  private readonly notify: Notify;
  private readonly iceServersFor: (label: string) => IceServerConfig[];
  private readonly now: () => number;

  constructor(options: RoomManagerOptions) {
    this.config = options.config;
    this.notify = options.notify;
    this.iceServersFor = options.iceServersFor;
    this.now = options.now ?? Date.now;
  }

  // ---------------------------------------------------------------- owner ---

  create(socketId: string, ip: string, input: RoomCreatePayload): RoomCreatedAck {
    this.detach(socketId);

    if (this.rooms.size >= this.config.maxTotalRooms) throw new RoomError(ErrorCode.TooManyRooms);
    if ((this.roomsByIp.get(ip) ?? 0) >= this.config.maxRoomsPerIp) {
      throw new RoomError(ErrorCode.TooManyRooms);
    }

    const now = this.now();
    const ttl = Math.min(
      input.ttlSeconds ?? this.config.defaultTtlSeconds,
      this.config.maxTtlSeconds,
    );
    const maxParticipants = input.allowGroup
      ? Math.min(input.maxParticipants ?? this.config.maxParticipants, this.config.maxParticipants)
      : 1;

    let id = newRoomId();
    while (this.rooms.has(id)) id = newRoomId();
    let code = newPairingCode();
    while (this.codes.has(code)) code = newPairingCode();

    const room: Room = {
      id,
      ownerToken: newSecret(),
      joinToken: newSecret(),
      pairingCode: code,
      label: input.label,
      senderLabel: input.senderLabel,
      fileCount: input.fileCount,
      totalSize: input.totalSize,
      createdAt: now,
      expiresAt: now + ttl * 1000,
      maxParticipants,
      allowGroup: input.allowGroup,
      state: RoomState.Created,
      ownerIp: ip,
      owner: { peerId: newPeerId(), socketId, disconnectedAt: null },
      peers: new Map(),
    };

    this.rooms.set(id, room);
    this.codes.set(code, id);
    this.roomsByIp.set(ip, (this.roomsByIp.get(ip) ?? 0) + 1);
    this.bindings.set(socketId, { roomId: id, peerId: room.owner.peerId, role: 'owner' });
    this.setState(room, RoomState.WaitingForPeer);

    return {
      room: this.ownerInfo(room),
      iceServers: this.iceServersFor(room.owner.peerId),
      peers: [],
    };
  }

  /** Re-attaches the owner after a signaling reconnect, using the owner token. */
  resume(socketId: string, roomId: string, ownerToken: string): RoomCreatedAck {
    const room = this.rooms.get(roomId);
    if (!room || !safeEqual(room.ownerToken, ownerToken) || !this.isLive(room)) {
      throw new RoomError(ErrorCode.RoomUnavailable);
    }
    const existing = this.bindings.get(socketId);
    if (existing && existing.roomId !== roomId) this.detach(socketId);

    if (room.owner.socketId && room.owner.socketId !== socketId) {
      this.bindings.delete(room.owner.socketId);
    }
    room.owner.socketId = socketId;
    room.owner.disconnectedAt = null;
    this.bindings.set(socketId, { roomId, peerId: room.owner.peerId, role: 'owner' });

    if (room.state === RoomState.Disconnected) {
      this.setState(
        room,
        this.approvedPeers(room).length > 0 ? RoomState.Connecting : RoomState.WaitingForPeer,
      );
    }
    for (const peer of this.approvedPeers(room)) {
      this.notifyPeer(peer, ServerEvent.OwnerPresence, { roomId, online: true });
    }
    return {
      room: this.ownerInfo(room),
      iceServers: this.iceServersFor(room.owner.peerId),
      peers: [...room.peers.values()].map((p) => this.summary(p)),
    };
  }

  update(socketId: string, roomId: string, fileCount: number, totalSize: number): void {
    const room = this.requireOwner(socketId, roomId);
    room.fileCount = fileCount;
    room.totalSize = totalSize;
  }

  close(socketId: string, roomId: string): void {
    const room = this.requireOwner(socketId, roomId);
    this.end(room, 'closed');
  }

  /** Lets the owner report WebRTC-level progress (CONNECTED, TRANSFERRING, …). */
  reportStatus(socketId: string, roomId: string, state: RoomStateValue): RoomStateValue {
    const room = this.requireOwner(socketId, roomId);
    if (!OWNER_REPORTABLE_STATES.has(state)) throw new RoomError(ErrorCode.InvalidTransition);
    if (state === room.state) return room.state;
    if (!canTransition(room.state, state)) throw new RoomError(ErrorCode.InvalidTransition);
    // A transfer cannot be "in progress" with nobody to receive it.
    if (state !== RoomState.Failed && this.approvedPeers(room).length === 0) {
      throw new RoomError(ErrorCode.InvalidTransition);
    }
    this.setState(room, state);
    return room.state;
  }

  decide(socketId: string, roomId: string, peerId: string, approve: boolean): PeerSummary | null {
    const room = this.requireOwner(socketId, roomId);
    const peer = room.peers.get(peerId);
    if (!peer) throw new RoomError(ErrorCode.PeerNotFound);
    if (peer.status !== 'pending') throw new RoomError(ErrorCode.InvalidTransition);

    if (!approve) {
      this.removePeer(room, peer, 'rejected');
      return null;
    }
    if (this.approvedPeers(room).length >= room.maxParticipants) {
      throw new RoomError(ErrorCode.RoomFull);
    }
    peer.status = 'approved';
    this.notifyPeer(peer, ServerEvent.JoinApproved, {
      roomId,
      ownerPeerId: room.owner.peerId,
      iceServers: this.iceServersFor(peer.peerId),
    });
    if (room.state === RoomState.WaitingForPeer) this.setState(room, RoomState.Connecting);
    else this.notifyPeer(peer, ServerEvent.RoomState, { roomId, state: room.state });
    return this.summary(peer);
  }

  kick(socketId: string, roomId: string, peerId: string): void {
    const room = this.requireOwner(socketId, roomId);
    const peer = room.peers.get(peerId);
    if (!peer) throw new RoomError(ErrorCode.PeerNotFound);
    this.removePeer(room, peer, 'kicked');
  }

  // ------------------------------------------------------------- receiver ---

  preview(input: { roomId: string; joinToken: string } | { pairingCode: string }): PreviewAck {
    let room: Room | undefined;
    let viaCode = false;
    if ('pairingCode' in input) {
      const id = this.codes.get(input.pairingCode);
      room = id ? this.rooms.get(id) : undefined;
      viaCode = true;
    } else {
      room = this.rooms.get(input.roomId);
      if (room && !safeEqual(room.joinToken, input.joinToken)) room = undefined;
    }
    if (!room || !this.isLive(room)) throw new RoomError(ErrorCode.RoomUnavailable);

    return {
      preview: {
        roomId: room.id,
        label: room.label,
        senderLabel: room.senderLabel,
        fileCount: room.fileCount,
        totalSize: room.totalSize,
        expiresAt: room.expiresAt,
        participantCount: this.approvedPeers(room).length,
        maxParticipants: room.maxParticipants,
        allowGroup: room.allowGroup,
      },
      ...(viaCode ? { joinToken: room.joinToken } : {}),
    };
  }

  join(
    socketId: string,
    roomId: string,
    joinToken: string,
    label: string,
    userAgent: string | undefined,
  ): JoinAck {
    const room = this.rooms.get(roomId);
    if (!room || !safeEqual(room.joinToken, joinToken) || !this.isLive(room)) {
      throw new RoomError(ErrorCode.RoomUnavailable);
    }
    if (room.owner.socketId === socketId) throw new RoomError(ErrorCode.NotAuthorized);
    this.detach(socketId);

    const peers = [...room.peers.values()];
    if (peers.filter((p) => p.status === 'pending').length >= LIMITS.MAX_PENDING_PEERS_PER_ROOM) {
      throw new RoomError(ErrorCode.RoomFull);
    }
    if (this.approvedPeers(room).length >= room.maxParticipants) {
      throw new RoomError(ErrorCode.RoomFull);
    }

    let peerId = newPeerId();
    while (room.peers.has(peerId) || peerId === room.owner.peerId) peerId = newPeerId();
    const peer: Peer = {
      peerId,
      peerToken: newSecret(),
      label: label || 'Unnamed device',
      deviceHint: deviceHintFromUserAgent(userAgent),
      status: 'pending',
      socketId,
      requestedAt: this.now(),
      disconnectedAt: null,
    };
    room.peers.set(peerId, peer);
    this.bindings.set(socketId, { roomId, peerId, role: 'peer' });
    this.notifyOwner(room, ServerEvent.PeerRequest, { roomId, peer: this.summary(peer) });

    return { peerId, peerToken: peer.peerToken, status: 'pending' };
  }

  /** Re-attaches a receiver after a signaling reconnect, using its peer token. */
  rejoin(socketId: string, roomId: string, peerId: string, peerToken: string): RejoinAck {
    const room = this.rooms.get(roomId);
    const peer = room?.peers.get(peerId);
    if (!room || !peer || !safeEqual(peer.peerToken, peerToken) || !this.isLive(room)) {
      throw new RoomError(ErrorCode.RoomUnavailable);
    }
    const existing = this.bindings.get(socketId);
    if (existing && (existing.roomId !== roomId || existing.peerId !== peerId)) {
      this.detach(socketId);
    }
    if (peer.socketId && peer.socketId !== socketId) this.bindings.delete(peer.socketId);

    peer.socketId = socketId;
    peer.disconnectedAt = null;
    this.bindings.set(socketId, { roomId, peerId, role: 'peer' });

    const event = peer.status === 'approved' ? ServerEvent.PeerJoined : ServerEvent.PeerRequest;
    this.notifyOwner(room, event, { roomId, peer: this.summary(peer) });

    return {
      status: peer.status,
      ownerPeerId: room.owner.peerId,
      iceServers: peer.status === 'approved' ? this.iceServersFor(peer.peerId) : [],
    };
  }

  leave(socketId: string, roomId: string): void {
    const binding = this.bindings.get(socketId);
    if (!binding || binding.roomId !== roomId || binding.role !== 'peer') {
      throw new RoomError(ErrorCode.NotAuthorized);
    }
    const room = this.rooms.get(roomId);
    const peer = room?.peers.get(binding.peerId);
    if (room && peer) this.removePeer(room, peer, 'left');
    else this.bindings.delete(socketId);
  }

  // ------------------------------------------------------------ signaling ---

  /**
   * Authorizes and routes a WebRTC signaling message. Only owner ↔ approved
   * receiver pairs may signal; receivers can never reach each other, other
   * rooms, or pending peers. The `from` field is set here from the
   * authenticated binding, so a participant cannot impersonate another.
   */
  relay(socketId: string, roomId: string, to: string, payload: SignalPayload): void {
    const binding = this.bindings.get(socketId);
    if (!binding || binding.roomId !== roomId) throw new RoomError(ErrorCode.NotAuthorized);
    const room = this.rooms.get(roomId);
    if (!room || !this.isLive(room)) throw new RoomError(ErrorCode.RoomUnavailable);

    let targetSocket: string | null;
    if (binding.role === 'owner') {
      const target = room.peers.get(to);
      if (!target || target.status !== 'approved') throw new RoomError(ErrorCode.PeerNotFound);
      targetSocket = target.socketId;
    } else {
      const self = room.peers.get(binding.peerId);
      if (!self || self.status !== 'approved') throw new RoomError(ErrorCode.NotAuthorized);
      if (to !== room.owner.peerId) throw new RoomError(ErrorCode.NotAuthorized);
      targetSocket = room.owner.socketId;
    }
    if (!targetSocket) throw new RoomError(ErrorCode.PeerNotFound);

    this.notify(targetSocket, ServerEvent.Signal, { roomId, from: binding.peerId, payload });
  }

  // ------------------------------------------------------------ lifecycle ---

  /** Called when a socket disconnects (or binds to another room). */
  disconnect(socketId: string): void {
    const binding = this.bindings.get(socketId);
    if (!binding) return;
    this.bindings.delete(socketId);
    const room = this.rooms.get(binding.roomId);
    if (!room) return;

    if (binding.role === 'owner') {
      if (room.owner.socketId !== socketId) return;
      room.owner.socketId = null;
      room.owner.disconnectedAt = this.now();
      if (this.config.ownerGraceMs === 0) {
        this.end(room, 'closed');
        return;
      }
      if (canTransition(room.state, RoomState.Disconnected))
        this.setState(room, RoomState.Disconnected);
      for (const peer of this.approvedPeers(room)) {
        this.notifyPeer(peer, ServerEvent.OwnerPresence, { roomId: room.id, online: false });
      }
      return;
    }

    const peer = room.peers.get(binding.peerId);
    if (!peer || peer.socketId !== socketId) return;
    if (peer.status === 'pending' || this.config.peerGraceMs === 0) {
      this.removePeer(room, peer, 'left');
      return;
    }
    peer.socketId = null;
    peer.disconnectedAt = this.now();
  }

  /**
   * Explicitly removes a socket from whatever room it is bound to, without a
   * reconnection grace period: owned rooms are closed, receivers leave.
   */
  detach(socketId: string): void {
    const binding = this.bindings.get(socketId);
    if (!binding) return;
    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.bindings.delete(socketId);
      return;
    }
    if (binding.role === 'owner') {
      this.end(room, 'closed');
      return;
    }
    const peer = room.peers.get(binding.peerId);
    if (peer) this.removePeer(room, peer, 'left');
    else this.bindings.delete(socketId);
  }

  /** Expires rooms and drops participants whose reconnection grace ran out. */
  sweep(): void {
    const now = this.now();
    for (const room of [...this.rooms.values()]) {
      if (now >= room.expiresAt) {
        this.end(room, 'expired');
        continue;
      }
      if (room.owner.socketId === null && room.owner.disconnectedAt !== null) {
        if (now - room.owner.disconnectedAt >= this.config.ownerGraceMs) {
          this.end(room, 'closed');
          continue;
        }
      }
      for (const peer of [...room.peers.values()]) {
        if (peer.socketId === null && peer.disconnectedAt !== null) {
          if (now - peer.disconnectedAt >= this.config.peerGraceMs)
            this.removePeer(room, peer, 'timeout');
        }
      }
    }
  }

  /** Ends every room, e.g. during graceful shutdown. */
  closeAll(): void {
    for (const room of [...this.rooms.values()]) this.end(room, 'closed');
  }

  stats(): { rooms: number; bindings: number } {
    return { rooms: this.rooms.size, bindings: this.bindings.size };
  }

  /** Test/diagnostic helper: current state of a room, if it exists. */
  stateOf(roomId: string): RoomStateValue | undefined {
    return this.rooms.get(roomId)?.state;
  }

  // -------------------------------------------------------------- helpers ---

  private requireOwner(socketId: string, roomId: string): Room {
    const binding = this.bindings.get(socketId);
    if (!binding || binding.roomId !== roomId || binding.role !== 'owner') {
      throw new RoomError(ErrorCode.NotAuthorized);
    }
    const room = this.rooms.get(roomId);
    if (!room || !this.isLive(room)) throw new RoomError(ErrorCode.RoomUnavailable);
    return room;
  }

  private isLive(room: Room): boolean {
    return !isTerminal(room.state) && this.now() < room.expiresAt;
  }

  private approvedPeers(room: Room): Peer[] {
    return [...room.peers.values()].filter((p) => p.status === 'approved');
  }

  private removePeer(
    room: Room,
    peer: Peer,
    reason: 'left' | 'kicked' | 'timeout' | 'rejected',
  ): void {
    room.peers.delete(peer.peerId);
    if (peer.socketId) {
      if (reason === 'rejected')
        this.notifyPeer(peer, ServerEvent.JoinRejected, { roomId: room.id });
      if (reason === 'kicked')
        this.notifyPeer(peer, ServerEvent.RoomEnded, { roomId: room.id, reason: 'closed' });
      this.bindings.delete(peer.socketId);
    }
    this.notifyOwner(room, ServerEvent.PeerLeft, { roomId: room.id, peerId: peer.peerId, reason });
    if (ACTIVE_STATES.has(room.state) && this.approvedPeers(room).length === 0) {
      this.setState(room, RoomState.WaitingForPeer);
    }
  }

  private end(room: Room, reason: 'expired' | 'closed'): void {
    const target = reason === 'expired' ? RoomState.Expired : RoomState.Closed;
    if (canTransition(room.state, target)) room.state = target;

    const payload = { roomId: room.id, reason };
    if (room.owner.socketId) {
      this.notify(room.owner.socketId, ServerEvent.RoomEnded, payload);
      this.bindings.delete(room.owner.socketId);
    }
    for (const peer of room.peers.values()) {
      if (peer.socketId) {
        this.notify(peer.socketId, ServerEvent.RoomEnded, payload);
        this.bindings.delete(peer.socketId);
      }
    }
    room.peers.clear();
    this.rooms.delete(room.id);
    this.codes.delete(room.pairingCode);
    const count = (this.roomsByIp.get(room.ownerIp) ?? 1) - 1;
    if (count <= 0) this.roomsByIp.delete(room.ownerIp);
    else this.roomsByIp.set(room.ownerIp, count);
  }

  private setState(room: Room, to: RoomStateValue): void {
    if (room.state === to) return;
    if (!canTransition(room.state, to)) throw new RoomError(ErrorCode.InvalidTransition);
    room.state = to;
    const payload = { roomId: room.id, state: to };
    this.notifyOwner(room, ServerEvent.RoomState, payload);
    for (const peer of this.approvedPeers(room))
      this.notifyPeer(peer, ServerEvent.RoomState, payload);
  }

  private notifyOwner(room: Room, event: ServerEventName, payload: unknown): void {
    if (room.owner.socketId) this.notify(room.owner.socketId, event, payload);
  }

  private notifyPeer(peer: Peer, event: ServerEventName, payload: unknown): void {
    if (peer.socketId) this.notify(peer.socketId, event, payload);
  }

  private summary(peer: Peer): PeerSummary {
    return {
      peerId: peer.peerId,
      label: peer.label,
      status: peer.status,
      connected: peer.socketId !== null,
      deviceHint: peer.deviceHint,
      requestedAt: peer.requestedAt,
    };
  }

  private ownerInfo(room: Room): OwnerRoomInfo {
    return {
      roomId: room.id,
      ownerToken: room.ownerToken,
      joinToken: room.joinToken,
      pairingCode: room.pairingCode,
      ownerPeerId: room.owner.peerId,
      expiresAt: room.expiresAt,
      maxParticipants: room.maxParticipants,
      allowGroup: room.allowGroup,
      state: room.state,
    };
  }
}
