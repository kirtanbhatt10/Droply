import { describe, expect, it } from 'vitest';
import { canZip, crc32Update, createZip } from './zip';

async function bytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32Update(0, new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('is incremental', () => {
    const all = crc32Update(0, new TextEncoder().encode('hello world'));
    const parts = crc32Update(
      crc32Update(0, new TextEncoder().encode('hello ')),
      new TextEncoder().encode('world'),
    );
    expect(parts).toBe(all);
  });
});

describe('createZip', () => {
  it('writes a valid STORE archive with UTF-8 paths and folders', async () => {
    const zip = await createZip([
      { path: 'Trip/day1/café.txt', blob: new Blob(['bonjour']) },
      { path: 'empty.bin', blob: new Blob([]) },
    ]);
    const data = await bytes(zip);
    const view = new DataView(data.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800); // UTF-8 flag
    const nameLength = view.getUint16(26, true);
    expect(new TextDecoder().decode(data.subarray(30, 30 + nameLength))).toBe('Trip/day1/café.txt');
    expect(new TextDecoder().decode(data.subarray(30 + nameLength, 30 + nameLength + 7))).toBe(
      'bonjour',
    );

    const eocd = data.length - 22;
    expect(view.getUint32(eocd, true)).toBe(0x06054b50);
    expect(view.getUint16(eocd + 10, true)).toBe(2);
    const centralOffset = view.getUint32(eocd + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(centralOffset + 16, true)).toBe(
      crc32Update(0, new TextEncoder().encode('bonjour')),
    );
  });

  it('refuses archives that would need ZIP64', () => {
    const huge = { size: 5 * 1024 ** 3 } as Blob;
    expect(canZip([{ path: 'a', blob: huge }])).toBe(false);
    expect(canZip([])).toBe(false);
  });
});
