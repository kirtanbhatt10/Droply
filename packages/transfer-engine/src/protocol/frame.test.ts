import { describe, expect, it } from 'vitest';
import { FRAME_HEADER_BYTES, FrameError, decodeFrame, encodeFrame } from './frame.js';

describe('chunk frames', () => {
  it('round-trips file id, sequence and payload', () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const frame = encodeFrame(7, 123_456, payload);
    expect(frame.byteLength).toBe(FRAME_HEADER_BYTES + 5);
    const decoded = decodeFrame(frame.buffer, 1024);
    expect(decoded.fileId).toBe(7);
    expect(decoded.seq).toBe(123_456);
    expect([...decoded.payload]).toEqual([1, 2, 3, 4, 5]);
  });

  it('supports the full uint32 range', () => {
    const decoded = decodeFrame(encodeFrame(0xffffffff, 0xffffffff, new Uint8Array(1)), 16);
    expect(decoded.fileId).toBe(0xffffffff);
    expect(decoded.seq).toBe(0xffffffff);
  });

  it('rejects malformed frames', () => {
    expect(() => decodeFrame(new Uint8Array(4), 16)).toThrow(FrameError);
    const bad = encodeFrame(0, 0, new Uint8Array(4));
    bad[0] = 0x00;
    expect(() => decodeFrame(bad, 16)).toThrow(/magic/);
    const future = encodeFrame(0, 0, new Uint8Array(4));
    future[1] = 99;
    expect(() => decodeFrame(future, 16)).toThrow(/version/);
  });

  it('enforces the payload limit', () => {
    expect(() => decodeFrame(encodeFrame(0, 0, new Uint8Array(17)), 16)).toThrow(/too large/);
  });

  it('rejects invalid header values on encode', () => {
    expect(() => encodeFrame(-1, 0, new Uint8Array())).toThrow(FrameError);
    expect(() => encodeFrame(0, 2 ** 32, new Uint8Array())).toThrow(FrameError);
  });
});
