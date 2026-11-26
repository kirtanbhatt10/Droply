/**
 * Hard limits shared by the client and the signaling server.
 *
 * These bound every attacker-controllable input: signaling payload sizes,
 * file metadata, manifest sizes and transfer chunk sizes. Server-side
 * configuration may tighten — but never loosen — the values here.
 */

const KiB = 1024;
const MiB = 1024 * KiB;

export const LIMITS = {
  /** Maximum serialized size of a single Socket.IO message accepted by the server. */
  SIGNALING_MAX_MESSAGE_BYTES: 64 * KiB,
  /** Upper bound for an SDP blob relayed through signaling. */
  SDP_MAX_LENGTH: 48 * KiB,
  /** Upper bound for a single ICE candidate string. */
  ICE_CANDIDATE_MAX_LENGTH: 2 * KiB,
  /** Human-readable device label shown to the other side. */
  DEVICE_LABEL_MAX_LENGTH: 48,
  /** Room label chosen by the sender. */
  ROOM_LABEL_MAX_LENGTH: 64,

  /** Receivers waiting for approval at the same time. */
  MAX_PENDING_PEERS_PER_ROOM: 8,
  /** Absolute cap for participants (sender excluded). Server config can lower it. */
  MAX_ROOM_PARTICIPANTS: 10,

  MIN_ROOM_TTL_SECONDS: 60,
  MAX_ROOM_TTL_SECONDS: 24 * 60 * 60,
  DEFAULT_ROOM_TTL_SECONDS: 15 * 60,

  /** Files per transfer batch. */
  MAX_FILES_PER_TRANSFER: 10_000,
  /** File name (single path segment) length, in UTF-16 code units. */
  FILE_NAME_MAX_LENGTH: 255,
  /** Full relative path length. */
  FILE_PATH_MAX_LENGTH: 1024,
  /** Folder nesting depth accepted when reconstructing directory trees. */
  FILE_PATH_MAX_DEPTH: 32,
  /** MIME type string length. */
  MIME_MAX_LENGTH: 127,
  /** Largest single file we will even describe (≈ 1 PiB, effectively "safe integer"). */
  MAX_FILE_SIZE_BYTES: 2 ** 50,

  /** Chunk payload sizes for DataChannel transfer. */
  MIN_CHUNK_BYTES: 16 * KiB,
  DEFAULT_CHUNK_BYTES: 64 * KiB,
  MAX_CHUNK_BYTES: 256 * KiB,

  /** Largest JSON control message sent over the DataChannel. */
  CONTROL_MESSAGE_MAX_BYTES: 60 * KiB,
  /** Files described per TRANSFER_MANIFEST message. */
  MANIFEST_PAGE_SIZE: 100,

  /** Backpressure watermarks for RTCDataChannel.bufferedAmount. */
  BUFFER_HIGH_WATER_BYTES: 4 * MiB,
  BUFFER_LOW_WATER_BYTES: 1 * MiB,
} as const;

export const SIZE = { KiB, MiB, GiB: 1024 * MiB } as const;
