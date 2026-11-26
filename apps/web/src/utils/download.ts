import {
  checkRelativePath,
  extensionOf,
  previewKindFor,
  safePreviewMime,
  sanitizeFileName,
} from '@droply/shared';

/**
 * Saving and opening received files.
 *
 * Received bytes are untrusted. Downloads are always typed
 * `application/octet-stream` so the browser saves them instead of rendering
 * them, and "open" is only offered for allowlisted preview types whose MIME
 * is derived from the extension — never HTML or SVG documents, which would
 * execute in Droply's origin.
 */

const REVOKE_AFTER_MS = 60_000;

export function downloadBlob(blob: Blob, fileName: string): void {
  const safe = sanitizeFileName(fileName);
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
  const a = document.createElement('a');
  a.href = url;
  a.download = safe;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/**
 * True when the file may be opened in a new tab (images, video, audio, PDF).
 * SVG is excluded: opened as a document from a blob URL it could run script
 * in Droply's origin. It is still previewed safely through <img>.
 */
export function canOpenInTab(name: string, mimeHint: string): boolean {
  if (extensionOf(name) === 'svg') return false;
  const kind = previewKindFor(name, mimeHint);
  return kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'pdf';
}

export function openInTab(blob: Blob, name: string, mimeHint: string): boolean {
  if (!canOpenInTab(name, mimeHint)) return false;
  const kind = previewKindFor(name, mimeHint);
  const url = URL.createObjectURL(blob.slice(0, blob.size, safePreviewMime(name, kind)));
  // `noopener` makes window.open return null, so success cannot be detected here.
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  return true;
}

interface DirectoryHandleLike {
  getDirectoryHandle(name: string, options: { create: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(
    name: string,
    options: { create: boolean },
  ): Promise<{
    createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  }>;
}

/**
 * Writes received files into a user-chosen folder, recreating the original
 * structure (Chromium desktop only). Paths are re-validated here even though
 * the engine already validated them — defence in depth.
 */
export async function saveToDirectory(
  files: ReadonlyArray<{ path: string; blob: Blob }>,
): Promise<number> {
  const picker = (
    window as unknown as { showDirectoryPicker(o: object): Promise<DirectoryHandleLike> }
  ).showDirectoryPicker;
  const root = await picker.call(window, { mode: 'readwrite', id: 'droply-save' });
  let written = 0;
  for (const file of files) {
    const check = checkRelativePath(file.path);
    if (!check.ok) continue;
    let dir = root;
    for (const segment of check.segments.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(segment, { create: true });
    }
    const handle = await dir.getFileHandle(check.segments.at(-1)!, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file.blob);
    await writable.close();
    written += 1;
  }
  return written;
}
