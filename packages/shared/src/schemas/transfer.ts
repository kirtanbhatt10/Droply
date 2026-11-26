import { z } from 'zod';
import { LIMITS, PROTOCOL_VERSION } from '../constants/index.js';

/**
 * DataChannel control-message schemas.
 *
 * Control messages are JSON strings; file data travels as binary frames (see
 * the transfer engine's `frame.ts`). Every message received from a peer is
 * parsed with `controlMessageSchema` before it is acted on.
 */

export const TransferMessageType = {
  Hello: 'HELLO',
  TransferRequest: 'TRANSFER_REQUEST',
  TransferManifest: 'TRANSFER_MANIFEST',
  TransferAccept: 'TRANSFER_ACCEPT',
  TransferReject: 'TRANSFER_REJECT',
  FileMetadata: 'FILE_METADATA',
  FileComplete: 'FILE_COMPLETE',
  FileVerified: 'FILE_VERIFIED',
  TransferProgress: 'TRANSFER_PROGRESS',
  TransferPause: 'TRANSFER_PAUSE',
  TransferResume: 'TRANSFER_RESUME',
  TransferCancel: 'TRANSFER_CANCEL',
  TransferError: 'TRANSFER_ERROR',
  TransferComplete: 'TRANSFER_COMPLETE',
} as const;
export type TransferMessageTypeValue =
  (typeof TransferMessageType)[keyof typeof TransferMessageType];

const T = TransferMessageType;

/** Transfer ids are 96-bit random values, base64url (16 chars). */
export const transferIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16}$/);
const fileIdSchema = z
  .number()
  .int()
  .min(0)
  .max(LIMITS.MAX_FILES_PER_TRANSFER - 1);
const byteCount = z.number().int().min(0).max(LIMITS.MAX_FILE_SIZE_BYTES);
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * File description as sent by the peer. The receiver re-validates `path`
 * with `checkRelativePath` and normalizes `mime` before using either.
 */
export const fileDescriptorSchema = z.strictObject({
  id: fileIdSchema,
  name: z.string().min(1).max(LIMITS.FILE_NAME_MAX_LENGTH),
  path: z.string().min(1).max(LIMITS.FILE_PATH_MAX_LENGTH),
  size: byteCount,
  mime: z.string().max(LIMITS.MIME_MAX_LENGTH),
  lastModified: z.number().int().min(0).max(8.64e15),
});
export type FileDescriptor = z.infer<typeof fileDescriptorSchema>;

const resumePointSchema = z.strictObject({ fileId: fileIdSchema, offset: byteCount });
export type ResumePoint = z.infer<typeof resumePointSchema>;

export const controlMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal(T.Hello),
    v: z.literal(PROTOCOL_VERSION),
    label: z.string().max(LIMITS.DEVICE_LABEL_MAX_LENGTH),
    /** Transfers the sender still has open with this receiver (for resumption). */
    activeTransferId: transferIdSchema.nullable(),
  }),
  z.strictObject({
    type: z.literal(T.TransferRequest),
    transferId: transferIdSchema,
    fileCount: z.number().int().min(1).max(LIMITS.MAX_FILES_PER_TRANSFER),
    totalSize: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    chunkSize: z.number().int().min(LIMITS.MIN_CHUNK_BYTES).max(LIMITS.MAX_CHUNK_BYTES),
    label: z.string().max(LIMITS.ROOM_LABEL_MAX_LENGTH),
    /** Set when this request re-sends files that failed in an earlier transfer. */
    retryOf: transferIdSchema.nullable(),
  }),
  z.strictObject({
    type: z.literal(T.TransferManifest),
    transferId: transferIdSchema,
    files: z.array(fileDescriptorSchema).min(1).max(LIMITS.MANIFEST_PAGE_SIZE),
  }),
  z.strictObject({
    type: z.literal(T.TransferAccept),
    transferId: transferIdSchema,
  }),
  z.strictObject({
    type: z.literal(T.TransferReject),
    transferId: transferIdSchema,
    reason: z.string().max(200),
  }),
  z.strictObject({
    type: z.literal(T.FileMetadata),
    transferId: transferIdSchema,
    fileId: fileIdSchema,
    /** Byte offset the following chunks start at (non-zero when resuming). */
    offset: byteCount,
  }),
  z.strictObject({
    type: z.literal(T.FileComplete),
    transferId: transferIdSchema,
    fileId: fileIdSchema,
    size: byteCount,
    sha256: sha256Hex,
  }),
  z.strictObject({
    type: z.literal(T.FileVerified),
    transferId: transferIdSchema,
    fileId: fileIdSchema,
    ok: z.boolean(),
  }),
  z.strictObject({
    type: z.literal(T.TransferProgress),
    transferId: transferIdSchema,
    bytesReceived: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  }),
  z.strictObject({ type: z.literal(T.TransferPause), transferId: transferIdSchema }),
  z.strictObject({
    type: z.literal(T.TransferResume),
    transferId: transferIdSchema,
    /** Sent by the receiver after a reconnect: where to continue from. */
    from: resumePointSchema.nullable(),
  }),
  z.strictObject({
    type: z.literal(T.TransferCancel),
    transferId: transferIdSchema,
    reason: z.string().max(200),
  }),
  z.strictObject({
    type: z.literal(T.TransferError),
    transferId: transferIdSchema.nullable(),
    code: z.string().max(64),
    message: z.string().max(300),
  }),
  z.strictObject({
    type: z.literal(T.TransferComplete),
    transferId: transferIdSchema,
    verifiedFiles: z.number().int().min(0).max(LIMITS.MAX_FILES_PER_TRANSFER),
    failedFiles: z.number().int().min(0).max(LIMITS.MAX_FILES_PER_TRANSFER),
  }),
]);

export type ControlMessage = z.infer<typeof controlMessageSchema>;
export type ControlMessageOf<K extends TransferMessageTypeValue> = Extract<
  ControlMessage,
  { type: K }
>;
