import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

/**
 * Incremental SHA-256.
 *
 * WebCrypto's `digest()` needs the whole input at once, which would force
 * entire files into memory. This wrapper hashes chunk by chunk as they are
 * sent or received, so integrity checking stays O(chunk) in memory.
 */
export class IncrementalSha256 {
  private hash = sha256.create();
  private bytes = 0;

  update(chunk: Uint8Array): this {
    this.hash.update(chunk);
    this.bytes += chunk.byteLength;
    return this;
  }

  get bytesHashed(): number {
    return this.bytes;
  }

  /** Finalizes and returns the lower-case hex digest. The instance is then reset. */
  digestHex(): string {
    const hex = bytesToHex(this.hash.digest());
    this.hash = sha256.create();
    this.bytes = 0;
    return hex;
  }
}

/** Constant-time comparison of two hex digests. */
export function digestsEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Hashes a Blob in bounded-size slices. */
export async function sha256OfBlob(blob: Blob, sliceBytes = 4 * 1024 * 1024): Promise<string> {
  const hasher = new IncrementalSha256();
  for (let offset = 0; offset < blob.size; offset += sliceBytes) {
    const buffer = await blob.slice(offset, offset + sliceBytes).arrayBuffer();
    hasher.update(new Uint8Array(buffer));
  }
  return hasher.digestHex();
}
