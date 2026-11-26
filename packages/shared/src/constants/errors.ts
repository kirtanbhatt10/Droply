/**
 * Stable error codes returned by the signaling server.
 *
 * `ROOM_UNAVAILABLE` is intentionally used for "does not exist", "wrong token"
 * and "expired" alike when the caller is not yet authorized, so that responses
 * cannot be used to enumerate rooms.
 */
export const ErrorCode = {
  InvalidPayload: 'INVALID_PAYLOAD',
  RateLimited: 'RATE_LIMITED',
  RoomUnavailable: 'ROOM_UNAVAILABLE',
  RoomFull: 'ROOM_FULL',
  RoomClosed: 'ROOM_CLOSED',
  NotAuthorized: 'NOT_AUTHORIZED',
  InvalidTransition: 'INVALID_TRANSITION',
  PeerNotFound: 'PEER_NOT_FOUND',
  TooManyRooms: 'TOO_MANY_ROOMS',
  Internal: 'INTERNAL_ERROR',
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

/** User-facing copy for each error code. Never includes internal detail. */
export const ERROR_MESSAGES: Record<ErrorCodeValue, string> = {
  INVALID_PAYLOAD: 'The request was malformed.',
  RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
  ROOM_UNAVAILABLE: 'This room does not exist, has expired, or the code is incorrect.',
  ROOM_FULL: 'This room is full.',
  ROOM_CLOSED: 'This room has been closed by the sender.',
  NOT_AUTHORIZED: 'You are not allowed to do that in this room.',
  INVALID_TRANSITION: 'That action is not possible right now.',
  PEER_NOT_FOUND: 'That device is no longer connected.',
  TOO_MANY_ROOMS: 'You have too many open rooms. Close one and try again.',
  INTERNAL_ERROR: 'Something went wrong on the server.',
};
