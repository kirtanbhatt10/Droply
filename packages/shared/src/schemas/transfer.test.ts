import { describe, expect, it } from 'vitest';
import { controlMessageSchema } from './transfer.js';

const transferId = 'abcdefghijklmnop';

describe('transfer control messages', () => {
  it('parses a manifest page', () => {
    const result = controlMessageSchema.safeParse({
      type: 'TRANSFER_MANIFEST',
      transferId,
      files: [
        { id: 0, name: 'a.txt', path: 'a.txt', size: 3, mime: 'text/plain', lastModified: 0 },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rejects unknown message types and extra keys', () => {
    expect(controlMessageSchema.safeParse({ type: 'RUN_CODE', transferId }).success).toBe(false);
    expect(
      controlMessageSchema.safeParse({ type: 'TRANSFER_ACCEPT', transferId, extra: 1 }).success,
    ).toBe(false);
  });

  it('rejects out-of-range metadata', () => {
    const base = { id: 0, name: 'a', path: 'a', mime: '', lastModified: 0 };
    for (const size of [-1, 1.5, 2 ** 60]) {
      expect(
        controlMessageSchema.safeParse({
          type: 'TRANSFER_MANIFEST',
          transferId,
          files: [{ ...base, size }],
        }).success,
      ).toBe(false);
    }
  });

  it('bounds chunk sizes and hashes', () => {
    const request = {
      type: 'TRANSFER_REQUEST',
      transferId,
      fileCount: 1,
      totalSize: 1,
      label: '',
      retryOf: null,
    };
    expect(controlMessageSchema.safeParse({ ...request, chunkSize: 65536 }).success).toBe(true);
    expect(controlMessageSchema.safeParse({ ...request, chunkSize: 1 }).success).toBe(false);
    expect(controlMessageSchema.safeParse({ ...request, chunkSize: 16 * 1024 ** 2 }).success).toBe(
      false,
    );
    expect(
      controlMessageSchema.safeParse({
        type: 'FILE_COMPLETE',
        transferId,
        fileId: 0,
        size: 0,
        sha256: 'NOT-A-HASH',
      }).success,
    ).toBe(false);
  });
});
