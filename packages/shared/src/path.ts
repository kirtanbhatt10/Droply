import { LIMITS } from './constants/limits.js';

/**
 * Filename and relative-path hygiene.
 *
 * Everything here treats input as hostile: file names and folder paths come
 * from the other peer and must never be able to escape the destination
 * directory, spoof an extension, or produce names the OS will refuse.
 */

// C0/C1 control characters and DEL.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
// Bidirectional overrides/isolates and zero-width characters, used for
// extension spoofing such as "invoice\u202efdp.exe".
const BIDI_AND_INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
// Characters Windows refuses in file names (also unsafe in many shells).
const RESERVED_CHARS = /[<>:"|?*\\/]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

export type PathCheck =
  { ok: true; path: string; segments: string[] } | { ok: false; reason: PathRejection };

export type PathRejection =
  'empty' | 'too_long' | 'too_deep' | 'absolute' | 'traversal' | 'invalid_segment';

/**
 * Makes a single path segment safe for every mainstream filesystem.
 * Never returns an empty string, `.` or `..`.
 */
export function sanitizeFileName(input: string, fallback = 'file'): string {
  let name = String(input)
    .normalize('NFC')
    .replace(CONTROL_CHARS, '')
    .replace(BIDI_AND_INVISIBLE, '')
    .replace(RESERVED_CHARS, '_')
    .trim()
    // Windows strips trailing dots and spaces, which can collide names.
    .replace(/[. ]+$/, '');

  if (name === '' || name === '.' || name === '..') name = fallback;
  if (WINDOWS_RESERVED_NAMES.test(name)) name = `_${name}`;
  if (name.length > LIMITS.FILE_NAME_MAX_LENGTH) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : '';
    name = name.slice(0, LIMITS.FILE_NAME_MAX_LENGTH - ext.length) + ext;
  }
  return name;
}

/**
 * Validates a relative path received from a peer (e.g. `photos/2024/a.jpg`).
 *
 * Traversal attempts (`..`), absolute paths, drive letters and UNC prefixes
 * are rejected outright rather than "fixed", because a peer that sends them
 * is either broken or malicious. Merely awkward characters are sanitized.
 */
export function checkRelativePath(input: string): PathCheck {
  if (typeof input !== 'string' || input.length === 0) return { ok: false, reason: 'empty' };
  if (input.length > LIMITS.FILE_PATH_MAX_LENGTH) return { ok: false, reason: 'too_long' };

  const unified = input.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified) || unified.startsWith('//')) {
    return { ok: false, reason: 'absolute' };
  }

  const rawSegments = unified.split('/');
  if (rawSegments.length > LIMITS.FILE_PATH_MAX_DEPTH) return { ok: false, reason: 'too_deep' };

  const segments: string[] = [];
  for (const raw of rawSegments) {
    // Strip invisible characters *before* checking for traversal so that
    // "\u200b.." cannot sneak past as a "normal" name.
    const visible = raw.replace(BIDI_AND_INVISIBLE, '').replace(CONTROL_CHARS, '').trim();
    if (visible === '..') return { ok: false, reason: 'traversal' };
    if (visible === '' || visible === '.') {
      // Tolerate "a//b" and "./a" style redundancy, but not a path that is only separators.
      continue;
    }
    segments.push(sanitizeFileName(visible));
  }

  if (segments.length === 0) return { ok: false, reason: 'invalid_segment' };
  return { ok: true, path: segments.join('/'), segments };
}

/** Returns the final segment of a validated relative path. */
export function baseName(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

/** Returns the extension in lower case without the dot, or '' when absent. */
export function extensionOf(name: string): string {
  const base = baseName(name);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/**
 * Ensures every path in a batch is unique, appending " (2)", " (3)", …
 * before the extension when two entries collide (case-insensitively, since
 * macOS and Windows filesystems are usually case-insensitive).
 */
export function dedupePaths(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  return paths.map((path) => {
    let candidate = path;
    let n = 2;
    while (seen.has(candidate.toLowerCase())) {
      const slash = path.lastIndexOf('/');
      const dir = slash === -1 ? '' : path.slice(0, slash + 1);
      const base = slash === -1 ? path : path.slice(slash + 1);
      const dot = base.lastIndexOf('.');
      const stem = dot > 0 ? base.slice(0, dot) : base;
      const ext = dot > 0 ? base.slice(dot) : '';
      candidate = `${dir}${stem} (${n})${ext}`;
      n += 1;
    }
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}
