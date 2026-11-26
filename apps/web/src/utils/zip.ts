/**
 * Minimal ZIP writer (STORE method, no compression).
 *
 * Used to hand a received folder to browsers that cannot write directories.
 * The archive Blob is assembled from *references* to the received Blobs, so
 * no file data is copied in memory; only CRC-32 needs a streaming read.
 * Limited to classic ZIP (no ZIP64): < 4 GiB total and < 65 535 entries.
 */

export const ZIP_MAX_BYTES = 0xffffffff - 1024 * 1024;
export const ZIP_MAX_ENTRIES = 0xffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32Update(crc: number, bytes: Uint8Array): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function crc32OfBlob(blob: Blob, slice = 4 * 1024 * 1024): Promise<number> {
  let crc = 0;
  for (let offset = 0; offset < blob.size; offset += slice) {
    crc = crc32Update(crc, new Uint8Array(await blob.slice(offset, offset + slice).arrayBuffer()));
  }
  return crc;
}

function dosDateTime(ms: number): { time: number; date: number } {
  const d = new Date(ms > 0 ? ms : Date.now());
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export interface ZipEntry {
  /** Validated relative path using forward slashes. */
  path: string;
  blob: Blob;
  lastModified?: number;
}

export function canZip(entries: readonly ZipEntry[]): boolean {
  const total = entries.reduce((n, e) => n + e.blob.size + 128 + e.path.length * 2, 0);
  return entries.length > 0 && entries.length < ZIP_MAX_ENTRIES && total < ZIP_MAX_BYTES;
}

export async function createZip(entries: readonly ZipEntry[]): Promise<Blob> {
  if (!canZip(entries)) throw new RangeError('too large for a ZIP archive without ZIP64');
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const crc = await crc32OfBlob(entry.blob);
    const size = entry.blob.size;
    const { time, date } = dosDateTime(entry.lastModified ?? 0);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);

    const header = new Uint8Array(46 + name.length);
    const cv = new DataView(header.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    header.set(name, 46);
    central.push(header);

    parts.push(local, entry.blob);
    offset += local.length + size;
  }

  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
