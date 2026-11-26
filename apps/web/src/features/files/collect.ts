import { LIMITS, checkRelativePath, sanitizeFileName } from '@droply/shared';

export interface SelectedFile {
  id: string;
  file: File;
  /** Relative path including folders, e.g. `Trip/day1/beach.jpg`. */
  path: string;
}

let counter = 0;
const nextId = () => `f${Date.now().toString(36)}${(counter++).toString(36)}`;

function toSelected(file: File, rawPath?: string): SelectedFile {
  const candidate = rawPath && rawPath.length > 0 ? rawPath : file.name;
  const check = checkRelativePath(candidate);
  return { id: nextId(), file, path: check.ok ? check.path : sanitizeFileName(file.name) };
}

/** Files from an `<input type=file>` (with or without `webkitdirectory`). */
export function fromFileList(list: FileList | readonly File[]): SelectedFile[] {
  return Array.from(list).map((f) =>
    toSelected(f, (f as File & { webkitRelativePath?: string }).webkitRelativePath),
  );
}

interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?(success: (f: File) => void, failure: (e: unknown) => void): void;
  createReader?(): {
    readEntries(success: (entries: EntryLike[]) => void, failure: (e: unknown) => void): void;
  };
}

async function readDirectory(entry: EntryLike, out: SelectedFile[], depth: number): Promise<void> {
  if (depth > LIMITS.FILE_PATH_MAX_DEPTH || out.length >= LIMITS.MAX_FILES_PER_TRANSFER) return;
  const reader = entry.createReader!();
  // readEntries returns results in batches; keep reading until it returns none.
  for (;;) {
    const batch = await new Promise<EntryLike[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) break;
    for (const child of batch) await readEntry(child, out, depth + 1);
  }
}

async function readEntry(entry: EntryLike, out: SelectedFile[], depth: number): Promise<void> {
  if (out.length >= LIMITS.MAX_FILES_PER_TRANSFER) return;
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
    out.push(toSelected(file, entry.fullPath.replace(/^\/+/, '')));
  } else if (entry.isDirectory && entry.createReader) {
    await readDirectory(entry, out, depth);
  }
}

/**
 * Files from a drag-and-drop, including dropped folders where the browser
 * exposes `webkitGetAsEntry()`; otherwise just the flat file list.
 */
export async function fromDataTransfer(transfer: DataTransfer): Promise<SelectedFile[]> {
  const items = Array.from(transfer.items ?? []);
  const entries = items
    .filter((i) => i.kind === 'file')
    .map((i) => (i.webkitGetAsEntry?.() ?? null) as unknown as EntryLike | null)
    .filter((e): e is EntryLike => e !== null);

  if (entries.length === 0) return fromFileList(transfer.files);

  const out: SelectedFile[] = [];
  for (const entry of entries) await readEntry(entry, out, 0);
  return out;
}

export function totalSize(files: readonly SelectedFile[]): number {
  return files.reduce((n, f) => n + f.file.size, 0);
}
