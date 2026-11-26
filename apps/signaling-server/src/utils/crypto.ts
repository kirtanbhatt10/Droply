import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from '@droply/shared';

/** 128-bit room identifier (22 base64url chars). Unpredictable and non-sequential. */
export function newRoomId(): string {
  return randomBytes(16).toString('base64url');
}

/** 256-bit bearer secret (43 base64url chars). */
export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** 96-bit participant identifier (16 base64url chars). */
export function newPeerId(): string {
  return randomBytes(12).toString('base64url');
}

/** Uniformly random pairing code drawn from the unambiguous alphabet. */
export function newPairingCode(): string {
  let code = '';
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    code += PAIRING_CODE_ALPHABET[randomInt(PAIRING_CODE_ALPHABET.length)];
  }
  return code;
}

/** Constant-time string comparison for secrets. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    // Still burn a comparison so timing does not reveal the length mismatch early.
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

/**
 * Short, non-reversible tag for correlating log lines about the same room or
 * IP without writing the identifier itself to the logs.
 */
export function logTag(value: string): string {
  return createHash('sha256').update(value).digest('base64url').slice(0, 10);
}
