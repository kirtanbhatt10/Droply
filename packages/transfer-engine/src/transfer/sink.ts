/**
 * Where received bytes go.
 *
 * - `MemorySink` keeps chunks as `Uint8Array`s and turns them into a Blob at
 *   the end. Works everywhere; bounded only by device memory.
 * - `OpfsSink` streams chunks to the Origin Private File System, so very
 *   large files do not have to fit in RAM. Used when the browser supports
 *   `FileSystemFileHandle.createWritable()`.
 *
 * Received data is never interpreted: sinks store bytes and return a Blob
 * typed `application/octet-stream`.
 */
export interface FileSink {
  readonly kind: 'memory' | 'opfs';
  write(chunk: Uint8Array): Promise<void>;
  /** Flushes and returns the stored bytes. */
  close(): Promise<Blob>;
  /** Discards everything written so far. */
  abort(): Promise<void>;
}

export type SinkFactory = (info: {
  name: string;
  size: number;
  transferId: string;
  fileId: number;
}) => Promise<FileSink>;

const BINARY = 'application/octet-stream';

export class MemorySink implements FileSink {
  readonly kind = 'memory' as const;
  private parts: Uint8Array<ArrayBuffer>[] = [];

  async write(chunk: Uint8Array): Promise<void> {
    // Copy: the incoming chunk may be a view into a reused receive buffer.
    this.parts.push(new Uint8Array(chunk));
  }

  async close(): Promise<Blob> {
    const blob = new Blob(this.parts, { type: BINARY });
    this.parts = [];
    return blob;
  }

  async abort(): Promise<void> {
    this.parts = [];
  }
}

export const memorySinkFactory: SinkFactory = async () => new MemorySink();

const OPFS_DIR = 'droply-incoming';

interface WritableLike {
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export class OpfsSink implements FileSink {
  readonly kind = 'opfs' as const;

  private constructor(
    private readonly dir: FileSystemDirectoryHandle,
    private readonly handle: FileSystemFileHandle,
    private readonly writable: WritableLike,
  ) {}

  static async create(entryName: string): Promise<OpfsSink> {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIR, { create: true });
    const handle = await dir.getFileHandle(entryName, { create: true });
    const writable = (await (
      handle as FileSystemFileHandle & { createWritable(): Promise<WritableLike> }
    ).createWritable()) as WritableLike;
    return new OpfsSink(dir, handle, writable);
  }

  async write(chunk: Uint8Array): Promise<void> {
    await this.writable.write(new Uint8Array(chunk));
  }

  async close(): Promise<Blob> {
    await this.writable.close();
    const file = await this.handle.getFile();
    return file.slice(0, file.size, BINARY);
  }

  async abort(): Promise<void> {
    try {
      await this.writable.abort();
    } finally {
      await this.dir.removeEntry(this.handle.name).catch(() => undefined);
    }
  }
}

/** True when the Origin Private File System supports streaming writes here. */
export async function opfsAvailable(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return false;
    const handle = globalThis.FileSystemFileHandle as unknown as {
      prototype?: Record<string, unknown>;
    };
    return typeof handle?.prototype?.createWritable === 'function';
  } catch {
    return false;
  }
}

/** Removes leftovers from earlier sessions. Call once at startup, never mid-transfer. */
export async function clearOpfsIncoming(): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(OPFS_DIR, { recursive: true });
  } catch {
    /* nothing to clear or OPFS unavailable */
  }
}

/**
 * Picks OPFS for files above `opfsThresholdBytes` when available, memory
 * otherwise. Falls back to memory if OPFS creation fails (e.g. private mode).
 */
export function adaptiveSinkFactory(
  useOpfs: boolean,
  opfsThresholdBytes = 64 * 1024 * 1024,
): SinkFactory {
  return async ({ size, transferId, fileId }) => {
    if (useOpfs && size >= opfsThresholdBytes) {
      try {
        return await OpfsSink.create(`${transferId}-${fileId}`);
      } catch {
        /* fall through */
      }
    }
    return new MemorySink();
  };
}
