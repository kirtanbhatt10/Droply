import type { ResumePoint } from '@droply/shared';
import type { IncrementalSha256 } from '../integrity/sha256.js';

/**
 * Connection recovery.
 *
 * When the DataChannel drops mid-transfer, both sides keep their state. On
 * reconnect the receiver reports the first unfinished file and how many bytes
 * of it it holds (always a whole number of chunks). The sender then re-hashes
 * that prefix locally — reading, not sending — so its running SHA-256 matches
 * the receiver's, and continues sending from the same offset.
 */

/** Feeds the first `length` bytes of `blob` into `hasher` in bounded slices. */
export async function hashPrefix(
  blob: Blob,
  length: number,
  hasher: IncrementalSha256,
  checkpoint: () => Promise<void> | void = () => undefined,
  sliceBytes = 4 * 1024 * 1024,
): Promise<void> {
  if (length < 0 || length > blob.size) throw new RangeError('prefix length out of range');
  for (let offset = 0; offset < length; offset += sliceBytes) {
    await checkpoint();
    const end = Math.min(offset + sliceBytes, length);
    hasher.update(new Uint8Array(await blob.slice(offset, end).arrayBuffer()));
  }
}

/**
 * Checks that a resume point sent by the receiver is plausible for a file of
 * `size` bytes transferred in `chunkSize` chunks.
 */
export function isValidResumePoint(
  point: ResumePoint,
  fileCount: number,
  size: number,
  chunkSize: number,
): boolean {
  if (point.fileId < 0 || point.fileId >= fileCount) return false;
  if (point.offset < 0 || point.offset > size) return false;
  return point.offset === size || point.offset % chunkSize === 0;
}
