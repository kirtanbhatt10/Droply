/**
 * Socket.IO event names used between Droply clients and the signaling server.
 *
 * Client → server events always use an acknowledgement callback so the client
 * learns whether the server accepted the request.
 */
export const ClientEvent = {
  RoomCreate: 'room:create',
  RoomResume: 'room:resume',
  RoomUpdate: 'room:update',
  RoomClose: 'room:close',
  RoomStatus: 'room:status',
  RoomPreview: 'room:preview',
  RoomJoin: 'room:join',
  RoomRejoin: 'room:rejoin',
  RoomLeave: 'room:leave',
  PeerDecision: 'peer:decision',
  PeerKick: 'peer:kick',
  Signal: 'signal',
} as const;

export type ClientEventName = (typeof ClientEvent)[keyof typeof ClientEvent];

export const ServerEvent = {
  /** Owner: a receiver asked to join and awaits approval. */
  PeerRequest: 'peer:request',
  /** Owner: an approved receiver connected (or reconnected) to signaling. */
  PeerJoined: 'peer:joined',
  /** Owner: a receiver left, was kicked, or timed out. */
  PeerLeft: 'peer:left',
  /** Receiver: the owner approved the join request. */
  JoinApproved: 'join:approved',
  /** Receiver: the owner rejected the join request. */
  JoinRejected: 'join:rejected',
  /** Everyone: room lifecycle state changed. */
  RoomState: 'room:state',
  /** Everyone: the room expired or was closed. */
  RoomEnded: 'room:ended',
  /** Receivers: the owner's signaling connection dropped / came back. */
  OwnerPresence: 'owner:presence',
  /** WebRTC signaling payload relayed from another participant. */
  Signal: 'signal',
} as const;

export type ServerEventName = (typeof ServerEvent)[keyof typeof ServerEvent];
