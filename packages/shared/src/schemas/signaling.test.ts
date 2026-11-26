import { describe, expect, it } from 'vitest';
import {
  pairingCodeSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomPreviewSchema,
  signalSchema,
} from './signaling.js';

const roomId = 'A'.repeat(22);
const secret = 'b'.repeat(43);
const peerId = 'C'.repeat(16);

describe('signaling schemas', () => {
  it('normalizes pairing codes', () => {
    expect(pairingCodeSchema.parse('k7px-m2qd')).toBe('K7PXM2QD');
    expect(pairingCodeSchema.parse('K7PX M2QD')).toBe('K7PXM2QD');
  });

  it.each([['K7PX'], ['K7PX-M2Q0'], ['K7PX-M2QDX'], ['I1O0-L1UU']])(
    'rejects malformed pairing code %j',
    (code) => {
      expect(pairingCodeSchema.safeParse(code).success).toBe(false);
    },
  );

  it('rejects unknown keys (strict objects)', () => {
    const result = roomJoinSchema.safeParse({ roomId, joinToken: secret, label: 'x', admin: true });
    expect(result.success).toBe(false);
  });

  it('strips control and bidi characters from labels', () => {
    const parsed = roomJoinSchema.parse({ roomId, joinToken: secret, label: 'Pixel\u202e 8\n' });
    expect(parsed.label).toBe('Pixel 8');
  });

  it('enforces id shapes', () => {
    expect(roomJoinSchema.safeParse({ roomId: 'short', joinToken: secret }).success).toBe(false);
    expect(
      roomJoinSchema.safeParse({ roomId: `${'A'.repeat(21)}=`, joinToken: secret }).success,
    ).toBe(false);
  });

  it('accepts preview by link or by code', () => {
    expect(roomPreviewSchema.safeParse({ roomId, joinToken: secret }).success).toBe(true);
    expect(roomPreviewSchema.safeParse({ pairingCode: 'K7PXM2QD' }).success).toBe(true);
    expect(roomPreviewSchema.safeParse({ roomId }).success).toBe(false);
  });

  it('bounds room creation inputs', () => {
    expect(roomCreateSchema.safeParse({ fileCount: 1, totalSize: 10 }).success).toBe(true);
    expect(roomCreateSchema.safeParse({ fileCount: -1, totalSize: 10 }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ fileCount: 1, totalSize: 1, ttlSeconds: 10 }).success).toBe(
      false,
    );
    expect(
      roomCreateSchema.safeParse({ fileCount: 1, totalSize: 1, maxParticipants: 1000 }).success,
    ).toBe(false);
  });

  it('validates signal payloads and their sizes', () => {
    const ok = signalSchema.safeParse({
      roomId,
      to: peerId,
      payload: { kind: 'description', description: { type: 'offer', sdp: 'v=0' } },
    });
    expect(ok.success).toBe(true);

    const huge = signalSchema.safeParse({
      roomId,
      to: peerId,
      payload: { kind: 'description', description: { type: 'offer', sdp: 'x'.repeat(100_000) } },
    });
    expect(huge.success).toBe(false);

    const badType = signalSchema.safeParse({
      roomId,
      to: peerId,
      payload: { kind: 'description', description: { type: 'pranswer', sdp: 'v=0' } },
    });
    expect(badType.success).toBe(false);

    const endOfCandidates = signalSchema.safeParse({
      roomId,
      to: peerId,
      payload: { kind: 'candidate', candidate: null },
    });
    expect(endOfCandidates.success).toBe(true);

    const spoofedFrom = signalSchema.safeParse({
      roomId,
      to: peerId,
      from: peerId,
      payload: { kind: 'restart' },
    });
    expect(spoofedFrom.success).toBe(false);
  });
});
