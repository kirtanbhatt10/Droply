/**
 * Binary chunk frame:
 *
 *   offset  size  field
 *   0       1     magic   (0xD7)
 *   1       1     version (1)
 *   2       2     reserved (0)
 *   4       4     fileId  (uint32, big-endian)
 *   8       4     seq     (uint32, big-endian) — chunk index within the file
 *   12      n     payload
 *
 * The byte offset of a chunk is `seq * chunkSize`, so the receiver can check
 * both ordering and position without trusting any length field.
 */
export const FRAME_MAGIC = 0xd7;
export const FRAME_VERSION = 1;
export const FRAME_HEADER_BYTES = 12;

export interface ChunkFrame {
  fileId: number;
  seq: number;
  payload: Uint8Array;
}

export class FrameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrameError';
  }
}

export function encodeFrame(
  fileId: number,
  seq: number,
  payload: Uint8Array,
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(fileId) || fileId < 0 || fileId > 0xffffffff)
    throw new FrameError('bad fileId');
  if (!Number.isInteger(seq) || seq < 0 || seq > 0xffffffff) throw new FrameError('bad seq');
  const frame = new Uint8Array(FRAME_HEADER_BYTES + payload.byteLength);
  const view = new DataView(frame.buffer);
  view.setUint8(0, FRAME_MAGIC);
  view.setUint8(1, FRAME_VERSION);
  view.setUint16(2, 0);
  view.setUint32(4, fileId);
  view.setUint32(8, seq);
  frame.set(payload, FRAME_HEADER_BYTES);
  return frame;
}

export function decodeFrame(data: ArrayBuffer | ArrayBufferView, maxPayload: number): ChunkFrame {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.byteLength < FRAME_HEADER_BYTES) throw new FrameError('frame too short');
  if (bytes.byteLength > FRAME_HEADER_BYTES + maxPayload) throw new FrameError('frame too large');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== FRAME_MAGIC) throw new FrameError('bad magic');
  if (view.getUint8(1) !== FRAME_VERSION) throw new FrameError('unsupported frame version');
  return {
    fileId: view.getUint32(4),
    seq: view.getUint32(8),
    payload: bytes.subarray(FRAME_HEADER_BYTES),
  };
}
