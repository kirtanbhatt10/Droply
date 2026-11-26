import { describe, expect, it } from 'vitest';
import { makeFile, sha256Hex } from '../testing/helpers.js';
import { IncrementalSha256, digestsEqual, sha256OfBlob } from './sha256.js';

describe('IncrementalSha256', () => {
  it('matches Node crypto for chunked input', async () => {
    const { file } = makeFile('x', 300_001, 3);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hasher = new IncrementalSha256();
    for (let i = 0; i < bytes.length; i += 65_536) hasher.update(bytes.subarray(i, i + 65_536));
    expect(hasher.bytesHashed).toBe(bytes.length);
    expect(hasher.digestHex()).toBe(await sha256Hex(bytes));
  });

  it('hashes the empty input', () => {
    expect(new IncrementalSha256().digestHex()).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('hashes blobs in slices', async () => {
    const { file } = makeFile('x', 1_000_000, 9);
    const expected = await sha256Hex(file);
    expect(await sha256OfBlob(file, 65_536)).toBe(expected);
  });

  it('compares digests', () => {
    expect(digestsEqual('ab', 'ab')).toBe(true);
    expect(digestsEqual('ab', 'ac')).toBe(false);
    expect(digestsEqual('ab', 'abc')).toBe(false);
  });
});
