import { describe, expect, it } from 'vitest';
import {
  InvalidTransitionError,
  allowedTransitions,
  assertTransition,
  canTransition,
  isTerminal,
} from './room-state.js';
import { ROOM_STATES, RoomState } from './types/room.js';

describe('room state machine', () => {
  it('follows the happy path', () => {
    const path = [
      RoomState.Created,
      RoomState.WaitingForPeer,
      RoomState.Connecting,
      RoomState.Connected,
      RoomState.Transferring,
      RoomState.Completed,
      RoomState.Closed,
    ];
    for (let i = 1; i < path.length; i++) {
      expect(canTransition(path[i - 1]!, path[i]!)).toBe(true);
    }
  });

  it('treats EXPIRED and CLOSED as terminal', () => {
    for (const terminal of [RoomState.Expired, RoomState.Closed]) {
      expect(isTerminal(terminal)).toBe(true);
      expect(allowedTransitions(terminal)).toHaveLength(0);
      for (const to of ROOM_STATES) expect(canTransition(terminal, to)).toBe(false);
    }
  });

  it('lets every non-terminal state close or expire', () => {
    for (const from of ROOM_STATES.filter((s) => !isTerminal(s))) {
      expect(canTransition(from, RoomState.Closed)).toBe(true);
      expect(canTransition(from, RoomState.Expired)).toBe(true);
    }
  });

  it('rejects impossible jumps', () => {
    expect(canTransition(RoomState.Created, RoomState.Transferring)).toBe(false);
    expect(canTransition(RoomState.WaitingForPeer, RoomState.Completed)).toBe(false);
    expect(() => assertTransition(RoomState.Created, RoomState.Completed)).toThrow(
      InvalidTransitionError,
    );
  });

  it('never allows a self-transition', () => {
    for (const s of ROOM_STATES) expect(canTransition(s, s)).toBe(false);
  });
});
