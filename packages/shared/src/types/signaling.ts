import type { ErrorCodeValue } from '../constants/errors.js';
import type {
  IceServerConfig,
  OwnerRoomInfo,
  PeerSummary,
  RoomPreview,
  RoomStateValue,
} from './room.js';
import type { SignalPayload } from '../schemas/signaling.js';

/** Acknowledgement envelope for every client → server event. */
export type Ack<T = Record<string, never>> =
  ({ ok: true } & T) | { ok: false; error: ErrorCodeValue; retryAfterMs?: number };

export type AckCallback<T = Record<string, never>> = (response: Ack<T>) => void;

export interface RoomCreatedAck {
  room: OwnerRoomInfo;
  iceServers: IceServerConfig[];
  peers: PeerSummary[];
}

export interface PreviewAck {
  preview: RoomPreview;
  /** Present when the receiver used a pairing code, so it can join like a link would. */
  joinToken?: string;
}

export interface JoinAck {
  peerId: string;
  peerToken: string;
  status: 'pending' | 'approved';
}

export interface RejoinAck {
  status: 'pending' | 'approved';
  ownerPeerId: string;
  iceServers: IceServerConfig[];
}

// ---- Server → client payloads -------------------------------------------------

export interface PeerRequestEvent {
  roomId: string;
  peer: PeerSummary;
}

export interface PeerJoinedEvent {
  roomId: string;
  peer: PeerSummary;
}

export interface PeerLeftEvent {
  roomId: string;
  peerId: string;
  reason: 'left' | 'kicked' | 'timeout' | 'rejected';
}

export interface JoinApprovedEvent {
  roomId: string;
  ownerPeerId: string;
  iceServers: IceServerConfig[];
}

export interface JoinRejectedEvent {
  roomId: string;
}

export interface RoomStateEvent {
  roomId: string;
  state: RoomStateValue;
}

export interface RoomEndedEvent {
  roomId: string;
  reason: 'expired' | 'closed';
}

export interface OwnerPresenceEvent {
  roomId: string;
  online: boolean;
}

export interface SignalEvent {
  roomId: string;
  /** Set by the server from the authenticated socket — never trusted from the sender. */
  from: string;
  payload: SignalPayload;
}
