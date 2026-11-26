import { LIMITS } from './constants/limits.js';
import { extensionOf } from './path.js';

/**
 * MIME handling. A peer-supplied MIME type is only ever a *hint*: it is
 * normalized, length-limited, and never used on its own to decide how to
 * render content. Rendering decisions come from `previewKindFor`, which
 * requires the extension and the MIME hint to agree on a safe category.
 */

export const OCTET_STREAM = 'application/octet-stream';

const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,62}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,62}$/;

/** Returns a normalized `type/subtype` or `application/octet-stream`. */
export function normalizeMime(input: unknown): string {
  if (typeof input !== 'string' || input.length === 0 || input.length > LIMITS.MIME_MAX_LENGTH) {
    return OCTET_STREAM;
  }
  const essence = input.split(';', 1)[0]!.trim().toLowerCase();
  return MIME_PATTERN.test(essence) ? essence : OCTET_STREAM;
}

export type PreviewKind = 'image' | 'video' | 'audio' | 'text' | 'pdf' | 'none';

const IMAGE_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  // SVG is rendered only through <img>, which never executes embedded script.
  svg: 'image/svg+xml',
};

const VIDEO_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
};

const AUDIO_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
};

const TEXT_EXT = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'log',
  'json',
  'yaml',
  'yml',
  'toml',
  'ini',
  'xml',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'css',
  'scss',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'swift',
  'php',
  'sh',
  'bash',
  'zsh',
  'sql',
  'env',
  'gitignore',
  'html',
  'htm',
  'vue',
  'svelte',
  'dart',
  'lua',
  'r',
  'pl',
]);

/**
 * Decides whether — and how — a received file may be previewed.
 * HTML, SVG documents and anything script-capable are only ever shown as
 * plain text or as an <img>, never as a document in our origin.
 */
export function previewKindFor(name: string, mimeHint: string): PreviewKind {
  const ext = extensionOf(name);
  const mime = normalizeMime(mimeHint);
  const family = mime.split('/')[0];

  if (ext in IMAGE_EXT) return family === 'image' || mime === OCTET_STREAM ? 'image' : 'none';
  if (ext in VIDEO_EXT) return family === 'video' || mime === OCTET_STREAM ? 'video' : 'none';
  if (ext in AUDIO_EXT) return family === 'audio' || mime === OCTET_STREAM ? 'audio' : 'none';
  if (ext === 'pdf') return mime === 'application/pdf' || mime === OCTET_STREAM ? 'pdf' : 'none';
  if (TEXT_EXT.has(ext)) return 'text';
  return 'none';
}

/**
 * The MIME type used when wrapping received bytes in a Blob for *preview*.
 * Derived from the extension allowlist only — never from the peer's hint.
 */
export function safePreviewMime(name: string, kind: PreviewKind): string {
  const ext = extensionOf(name);
  switch (kind) {
    case 'image':
      return IMAGE_EXT[ext] ?? OCTET_STREAM;
    case 'video':
      return VIDEO_EXT[ext] ?? OCTET_STREAM;
    case 'audio':
      return AUDIO_EXT[ext] ?? OCTET_STREAM;
    case 'pdf':
      return 'application/pdf';
    case 'text':
      return 'text/plain;charset=utf-8';
    default:
      return OCTET_STREAM;
  }
}

/** Coarse category used for icons and labels in the UI. */
export type FileCategory = 'image' | 'video' | 'audio' | 'document' | 'archive' | 'code' | 'other';

const ARCHIVE_EXT = new Set([
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'zst',
  'dmg',
  'iso',
]);
const DOCUMENT_EXT = new Set([
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'txt',
  'md',
  'pages',
  'xls',
  'xlsx',
  'ods',
  'csv',
  'numbers',
  'ppt',
  'pptx',
  'odp',
  'key',
  'epub',
]);

export function categoryFor(name: string, mimeHint = ''): FileCategory {
  const ext = extensionOf(name);
  if (ext in IMAGE_EXT || ['heic', 'heif', 'tiff', 'raw', 'cr2', 'nef'].includes(ext))
    return 'image';
  if (ext in VIDEO_EXT || ['mkv', 'avi', 'wmv'].includes(ext)) return 'video';
  if (ext in AUDIO_EXT) return 'audio';
  if (ARCHIVE_EXT.has(ext)) return 'archive';
  if (DOCUMENT_EXT.has(ext)) return 'document';
  if (TEXT_EXT.has(ext)) return 'code';
  const family = normalizeMime(mimeHint).split('/')[0];
  if (family === 'image' || family === 'video' || family === 'audio') return family;
  return 'other';
}
