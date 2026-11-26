import { describe, expect, it } from 'vitest';
import { createChannelPair } from '../testing/memory-channel.js';
import { waitFor } from '../testing/helpers.js';
import { ChannelClosedError, TransferChannel } from './channel.js';
import { encodeFrame } from './frame.js';

describe('TransferChannel', () => {
  it('delivers validated control messages and frames', async () => {
    const [a, b] = createChannelPair();
    await waitFor(() => a.readyState === 'open');
    const tx = new TransferChannel(a);
    const rx = new TransferChannel(b);
    const controls: unknown[] = [];
    const frames: number[] = [];
    rx.on('control', (m) => controls.push(m));
    rx.on('frame', (f) => frames.push(f.seq));
    tx.sendControl({ type: 'TRANSFER_ACCEPT', transferId: 'abcdefghijklmnop' });
    await tx.sendFrame(encodeFrame(0, 5, new Uint8Array(8)));
    await waitFor(() => frames.length === 1);
    expect(controls).toEqual([{ type: 'TRANSFER_ACCEPT', transferId: 'abcdefghijklmnop' }]);
    expect(frames).toEqual([5]);
  });

  it('reports protocol violations instead of acting on them', async () => {
    const [a, b] = createChannelPair();
    await waitFor(() => a.readyState === 'open');
    const rx = new TransferChannel(b);
    const violations: string[] = [];
    rx.on('violation', (v) => violations.push(v));
    a.send('not json');
    a.send(JSON.stringify({ type: 'EXECUTE', cmd: 'rm -rf /' }));
    a.send('x'.repeat(70_000));
    a.send(new Uint8Array(3));
    await waitFor(() => violations.length === 4);
    expect(violations).toEqual([
      'control message is not JSON',
      'invalid control message',
      'oversized control message',
      'frame too short',
    ]);
  });

  it('refuses to send oversized control messages', async () => {
    const [a] = createChannelPair();
    await waitFor(() => a.readyState === 'open');
    const tx = new TransferChannel(a);
    expect(() =>
      tx.sendControl({
        type: 'TRANSFER_REJECT',
        transferId: 'abcdefghijklmnop',
        reason: 'x'.repeat(70_000),
      }),
    ).toThrow(RangeError);
  });

  it('applies backpressure: bufferedAmount never runs far past the high-water mark', async () => {
    const [a, b] = createChannelPair({ bytesPerTick: 64 * 1024, tickMs: 1 });
    await waitFor(() => a.readyState === 'open');
    const tx = new TransferChannel(a, { highWaterMark: 256 * 1024, lowWaterMark: 64 * 1024 });
    new TransferChannel(b);
    const payload = new Uint8Array(16 * 1024);
    for (let i = 0; i < 400; i++) await tx.sendFrame(encodeFrame(0, i, payload));
    // At most one frame can be queued above the mark before the sender waits.
    expect(a.peakBuffered).toBeLessThanOrEqual(256 * 1024 + payload.byteLength + 12);
  });

  it('rejects pending drains when the channel closes', async () => {
    const [a] = createChannelPair({ bytesPerTick: 1, tickMs: 50 });
    await waitFor(() => a.readyState === 'open');
    const tx = new TransferChannel(a, { highWaterMark: 10, lowWaterMark: 5 });
    a.send(new Uint8Array(100));
    const drain = tx.waitForDrain();
    a.close();
    await expect(drain).rejects.toBeInstanceOf(ChannelClosedError);
    expect(() =>
      tx.sendControl({ type: 'TRANSFER_ACCEPT', transferId: 'abcdefghijklmnop' }),
    ).toThrow(ChannelClosedError);
  });
});
