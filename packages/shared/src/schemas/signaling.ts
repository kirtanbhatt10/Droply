import { z } from 'zod';
import { LIMITS, PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from '../constants/index.js';
import { ROOM_STATES } from '../types/room.js';

/**
 * Zod schemas for every Socket.IO payload a client may send.
 * All objects are strict: unknown keys are rejected, not ignored.
 */

const base64url = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/, 'must be base64url');

/** 128-bit room id, base64url without padding (22 chars). */
export const roomIdSchema = base64url(22, 22);
/** 256-bit secrets, base64url without padding (43 chars). */
export const secretSchema = base64url(43, 43);
/** 96-bit peer ids (16 chars). */
export const peerIdSchema = base64url(16, 16);

const codeChars = `[${PAIRING_CODE_ALPHABET}]`;
/** Accepts "K7PXM2QD", "k7px-m2qd", "K7PX M2QD"; normalized to upper-case without separators. */
export const pairingCodeSchema = z
  .string()
  .max(PAIRING_CODE_LENGTH + 4)
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(new RegExp(`^${codeChars}{${PAIRING_CODE_LENGTH}}$`), 'invalid code'));

const label = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // eslint-disable-next-line no-control-regex
    .transform((s) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ''));

export const deviceLabelSchema = label(LIMITS.DEVICE_LABEL_MAX_LENGTH);

export const roomCreateSchema = z.strictObject({
  label: label(LIMITS.ROOM_LABEL_MAX_LENGTH).default(''),
  senderLabel: deviceLabelSchema.default(''),
  fileCount: z.number().int().min(0).max(LIMITS.MAX_FILES_PER_TRANSFER),
  totalSize: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  ttlSeconds: z
    .number()
    .int()
    .min(LIMITS.MIN_ROOM_TTL_SECONDS)
    .max(LIMITS.MAX_ROOM_TTL_SECONDS)
    .optional(),
  maxParticipants: z.number().int().min(1).max(LIMITS.MAX_ROOM_PARTICIPANTS).optional(),
  allowGroup: z.boolean().default(false),
});
export type RoomCreateInput = z.input<typeof roomCreateSchema>;
export type RoomCreatePayload = z.output<typeof roomCreateSchema>;

export const roomResumeSchema = z.strictObject({
  roomId: roomIdSchema,
  ownerToken: secretSchema,
});

export const roomUpdateSchema = z.strictObject({
  roomId: roomIdSchema,
  fileCount: z.number().int().min(0).max(LIMITS.MAX_FILES_PER_TRANSFER),
  totalSize: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export const roomCloseSchema = z.strictObject({ roomId: roomIdSchema });

export const roomStatusSchema = z.strictObject({
  roomId: roomIdSchema,
  state: z.enum(ROOM_STATES as [string, ...string[]]),
});

/** A receiver identifies a room either by link (id + token) or by pairing code. */
export const roomPreviewSchema = z.union([
  z.strictObject({ roomId: roomIdSchema, joinToken: secretSchema }),
  z.strictObject({ pairingCode: pairingCodeSchema }),
]);

export const roomJoinSchema = z.strictObject({
  roomId: roomIdSchema,
  joinToken: secretSchema,
  label: deviceLabelSchema.default(''),
});

export const roomRejoinSchema = z.strictObject({
  roomId: roomIdSchema,
  peerId: peerIdSchema,
  peerToken: secretSchema,
});

export const roomLeaveSchema = z.strictObject({ roomId: roomIdSchema });

export const peerDecisionSchema = z.strictObject({
  roomId: roomIdSchema,
  peerId: peerIdSchema,
  approve: z.boolean(),
});

export const peerKickSchema = z.strictObject({
  roomId: roomIdSchema,
  peerId: peerIdSchema,
});

const sessionDescriptionSchema = z.strictObject({
  type: z.enum(['offer', 'answer']),
  sdp: z.string().min(1).max(LIMITS.SDP_MAX_LENGTH),
});

const iceCandidateSchema = z.strictObject({
  candidate: z.string().max(LIMITS.ICE_CANDIDATE_MAX_LENGTH),
  sdpMid: z.string().max(32).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});

export const signalPayloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('description'), description: sessionDescriptionSchema }),
  /** `candidate: null` signals end-of-candidates. */
  z.strictObject({ kind: z.literal('candidate'), candidate: iceCandidateSchema.nullable() }),
  /** Ask the other side to tear down and renegotiate from scratch. */
  z.strictObject({ kind: z.literal('restart') }),
]);
export type SignalPayload = z.infer<typeof signalPayloadSchema>;

export const signalSchema = z.strictObject({
  roomId: roomIdSchema,
  to: peerIdSchema,
  payload: signalPayloadSchema,
});
export type SignalInput = z.infer<typeof signalSchema>;
