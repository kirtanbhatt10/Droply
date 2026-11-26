import { describe, expect, it } from 'vitest';
import { makeFile } from '../testing/helpers.js';
import { ChunkReader } from './chunk-reader.js';

async function readAll(reader: ChunkReader): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  for (let c = await reader.next(); c; c = await reader.next()) chunks.push(new Uint8Array(c));
  return chunks;
}

describe('ChunkReader', () => {
  it('splits a file into fixed-size chunks with a short tail', async () => {
    const { file } = makeFile('a', 10_000);
    const chunks = await readAll(new ChunkReader(file, 4096, 0, 2));
    expect(chunks.map((c) => c.byteLength)).toEqual([4096, 4096, 1808]);
    const joined = new Uint8Array(
      await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer(),
    );
    expect(joined).toEqual(new Uint8Array(await file.arrayBuffer()));
  });

  it('starts from an offset', async () => {
    const { file } = makeFile('a', 10_000);
    const reader = new ChunkReader(file, 4096, 8192);
    const chunks = await readAll(reader);
    expect(chunks.map((c) => c.byteLength)).toEqual([1808]);
    expect(reader.done).toBe(true);
  });

  it('handles empty files', async () => {
    const reader = new ChunkReader(new Blob([]), 4096);
    expect(await reader.next()).toBeNull();
  });

  it('reads blobs lazily in bounded blocks', async () => {
    const { file } = makeFile('a', 1_000_000);
    const slices: number[] = [];
    const spy = new Proxy(file, {
      get(target, prop, receiver) {
        if (prop === 'slice') {
          return (start: number, end: number) => {
            slices.push(end - start);
            return target.slice(start, end);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    await readAll(new ChunkReader(spy, 16_384, 0, 4));
    expect(Math.max(...slices)).toBe(65_536);
  });

  it('rejects invalid arguments', () => {
    expect(() => new ChunkReader(new Blob(['ab']), 0)).toThrow(RangeError);
    expect(() => new ChunkReader(new Blob(['ab']), 1, 3)).toThrow(RangeError);
  });
});
