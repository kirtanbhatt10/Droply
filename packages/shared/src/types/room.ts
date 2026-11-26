/**
 * Room lifecycle states. The signaling server is the source of truth; every
 * change goes through `canTransition` so impossible jumps are rejected.
 */
export const RoomState = {
  Created: 'CREATED',
  WaitingForPeer: 'WAITING_FOR_PEER',
  Connecting: 'CONNECTING',
  Connected: 'CONNECTED',
  Transferring: 'TRANSFERRING',
  Completed: 'COMPLETED',
  Disconnected: 'DISCONNECTED',
  Expired: 'EXPIRED',
  Failed: 'FAILED',
  Closed: 'CLOSED',
} as const;

export type RoomStateValue = (typeof RoomState)[keyof typeof RoomState];

export const ROOM_STATES = Object.values(RoomState) as RoomStateValue[];

/** States after which a room can never be used again. */
export const TERMINAL_ROOM_STATES: ReadonlySet<RoomStateValue> = new Set([
  RoomState.Expired,
  RoomState.Closed,
]);

/** Status of a receiver inside a room. */
export type PeerStatus = 'pending' | 'approved';

/** What a receiver can learn about a room before joining (requires a valid join credential). */
export interface RoomPreview {
  roomId: string;
  label: string;
  senderLabel: string;
  fileCount: number;
  totalSize: number;
  expiresAt: number;
  participantCount: number;
  maxParticipants: number;
  allowGroup: boolean;
}

/** Room credentials returned to the room owner. Never logged, never sent to receivers. */
export interface OwnerRoomInfo {
  roomId: string;
  /** Secret proving ownership; used to resume after a signaling reconnect. */
  ownerToken: string;
  /** Secret embedded in the share link / QR code fragment. */
  joinToken: string;
  /** Short human-typable code, e.g. `K7PX-M2QD`. */
  pairingCode: string;
  ownerPeerId: string;
  expiresAt: number;
  maxParticipants: number;
  allowGroup: boolean;
  state: RoomStateValue;
}

/** Public description of a receiver, as seen by the room owner. */
export interface PeerSummary {
  peerId: string;
  label: string;
  status: PeerStatus;
  connected: boolean;
  /** Coarse, non-identifying hint derived from the User-Agent, e.g. "iPhone · Safari". */
  deviceHint: string;
  requestedAt: number;
}

/** WebRTC ICE server description passed to RTCPeerConnection. */
export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}
