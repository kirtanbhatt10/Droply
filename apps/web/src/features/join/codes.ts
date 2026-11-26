import { PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from '@droply/shared';

const allowed = new Set(PAIRING_CODE_ALPHABET);

/**
 * Normalizes typing: upper-case, separators and characters outside the
 * code alphabet (which has no 0/O, 1/I/L or U) are dropped.
 */
export function normalizeCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .split('')
    .filter((ch) => allowed.has(ch))
    .join('')
    .slice(0, PAIRING_CODE_LENGTH);
}

/** Extracts room id and join token from a scanned Droply link (any origin is rejected but our own). */
export function parseRoomUrl(
  text: string,
  origin: string = window.location.origin,
): { roomId: string; joinToken: string } | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const match = /^\/r\/([A-Za-z0-9_-]{22})$/.exec(url.pathname);
  const token = new URLSearchParams(url.hash.slice(1)).get('k');
  if (!match || !token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return { roomId: match[1]!, joinToken: token };
}
