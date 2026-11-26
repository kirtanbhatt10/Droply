import { RoomState, TERMINAL_ROOM_STATES, type RoomStateValue } from './types/room.js';

const S = RoomState;

/**
 * Allowed room state transitions.
 *
 * - CONNECTING / CONNECTED / TRANSFERRING / COMPLETED may fall back to
 *   WAITING_FOR_PEER when every receiver leaves.
 * - DISCONNECTED means the *owner's* signaling connection dropped; the owner
 *   may resume within a grace period, otherwise the room is CLOSED.
 * - EXPIRED and CLOSED are terminal.
 */
const TRANSITIONS: Record<RoomStateValue, readonly RoomStateValue[]> = {
  [S.Created]: [S.WaitingForPeer, S.Closed, S.Expired],
  [S.WaitingForPeer]: [S.Connecting, S.Disconnected, S.Closed, S.Expired],
  [S.Connecting]: [S.Connected, S.WaitingForPeer, S.Failed, S.Disconnected, S.Closed, S.Expired],
  [S.Connected]: [
    S.Transferring,
    S.WaitingForPeer,
    S.Connecting,
    S.Failed,
    S.Disconnected,
    S.Closed,
    S.Expired,
  ],
  [S.Transferring]: [
    S.Completed,
    S.Connected,
    S.WaitingForPeer,
    S.Connecting,
    S.Failed,
    S.Disconnected,
    S.Closed,
    S.Expired,
  ],
  [S.Completed]: [
    S.Transferring,
    S.Connected,
    S.WaitingForPeer,
    S.Connecting,
    S.Disconnected,
    S.Closed,
    S.Expired,
  ],
  [S.Disconnected]: [S.WaitingForPeer, S.Connecting, S.Connected, S.Closed, S.Expired],
  [S.Failed]: [S.WaitingForPeer, S.Connecting, S.Connected, S.Closed, S.Expired],
  [S.Expired]: [],
  [S.Closed]: [],
};

export function canTransition(from: RoomStateValue, to: RoomStateValue): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(state: RoomStateValue): boolean {
  return TERMINAL_ROOM_STATES.has(state);
}

export function allowedTransitions(from: RoomStateValue): readonly RoomStateValue[] {
  return TRANSITIONS[from];
}

/** States the room owner may report from the client (the rest are server-driven). */
export const OWNER_REPORTABLE_STATES: ReadonlySet<RoomStateValue> = new Set([
  S.Connecting,
  S.Connected,
  S.Transferring,
  S.Completed,
  S.Failed,
]);

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: RoomStateValue,
    readonly to: RoomStateValue,
  ) {
    super(`Invalid room state transition ${from} → ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

/** Throws `InvalidTransitionError` when the transition is not allowed. */
export function assertTransition(from: RoomStateValue, to: RoomStateValue): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}
