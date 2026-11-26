import { describe, expect, it } from 'vitest';
import { LIMITS } from '@droply/shared';
import { connectPeers, makeFile, sha256Hex, waitFor } from '../testing/helpers.js';
import { createChannelPair } from '../testing/memory-channel.js';
import { decodeFrame, encodeFrame } from '../protocol/frame.js';
import { IncomingTransfer } from './incoming.js';
import { TransferPeer } from './peer.js';
import type { TransferSnapshot } from './types.js';

/**
 * Mocked-integration tests: two real TransferPeers talking the real protocol
 * over an in-memory DataChannel pair. They prove the protocol logic, not
 * WebRTC connectivity (see tests/e2e for real browser-to-browser transfers).
 */

function incomingOf(peer: TransferPeer): IncomingTransfer {
  const t = peer.all().find((x): x is IncomingTransfer => x instanceof IncomingTransfer);
  if (!t) throw new Error('no incoming transfer');
  return t;
}

function latest(peer: TransferPeer): TransferSnapshot | undefined {
  return peer.all().at(-1)?.snapshot();
}

function statusOf(peer: TransferPeer): string | undefined {
  return latest(peer)?.status;
}

describe('file transfer over the Droply protocol', () => {
  it('transfers a single file and verifies its SHA-256', async () => {
    const { sender, receiver } = connectPeers();
    const source = makeFile('photo.jpg', 200_000);
    const out = sender.send([source]);

    await waitFor(() => out.snapshot().status === 'completed');
    const rx = incomingOf(receiver).snapshot();
    expect(rx.status).toBe('completed');
    expect(rx.verifiedFiles).toBe(1);
    expect(rx.transferredBytes).toBe(200_000);
    const file = rx.files[0]!;
    expect(file.status).toBe('verified');
    expect(await sha256Hex(file.blob!)).toBe(await sha256Hex(source.file));
    expect(file.sha256).toBe(await sha256Hex(source.file));
    expect(out.snapshot().verifiedFiles).toBe(1);
    expect(out.snapshot().transferredBytes).toBe(200_000);
  });

  it('transfers many files in order, including empty and odd-sized ones', async () => {
    const { sender, receiver } = connectPeers();
    const sources = [
      makeFile('a.txt', 0, 1),
      makeFile('b.bin', 1, 2),
      makeFile('c.bin', LIMITS.DEFAULT_CHUNK_BYTES, 3),
      makeFile('d.bin', LIMITS.DEFAULT_CHUNK_BYTES + 1, 4),
      makeFile('e.bin', 333_333, 5),
    ];
    const out = sender.send(sources);
    await waitFor(() => out.snapshot().status === 'completed');
    const rx = incomingOf(receiver).snapshot();
    expect(rx.files.map((f) => f.status)).toEqual(Array(5).fill('verified'));
    for (const [i, src] of sources.entries()) {
      expect(rx.files[i]!.blob!.size).toBe(src.file.size);
      expect(await sha256Hex(rx.files[i]!.blob!)).toBe(await sha256Hex(src.file));
    }
  });

  it('preserves folder structure and de-duplicates colliding paths', async () => {
    const { sender, receiver } = connectPeers();
    const out = sender.send([
      makeFile('a.txt', 10, 1, 'trip/day1/a.txt'),
      makeFile('a.txt', 10, 2, 'trip/day1/A.txt'),
      makeFile('b.txt', 10, 3, 'trip\\day2\\b.txt'),
    ]);
    await waitFor(() => out.snapshot().status === 'completed');
    expect(
      incomingOf(receiver)
        .snapshot()
        .files.map((f) => f.path),
    ).toEqual(['trip/day1/a.txt', 'trip/day1/A (2).txt', 'trip/day2/b.txt']);
  });

  it('simulates a large file with bounded buffering', async () => {
    const size = 48 * 1024 * 1024 + 123;
    const { sender, receiver, channels } = connectPeers({
      link: { bytesPerTick: 4 * 1024 * 1024, tickMs: 1 },
      sender: { channel: { highWaterMark: 2 * 1024 * 1024, lowWaterMark: 512 * 1024 } },
    });
    const source = makeFile('movie.mp4', size, 7);
    const out = sender.send([source], { chunkSize: 256 * 1024 });
    await waitFor(() => out.snapshot().status === 'completed', 60_000, 'large transfer');
    const file = incomingOf(receiver).snapshot().files[0]!;
    expect(file.blob!.size).toBe(size);
    expect(await sha256Hex(file.blob!)).toBe(await sha256Hex(source.file));
    expect(channels[0].peakBuffered).toBeLessThanOrEqual(2 * 1024 * 1024 + 256 * 1024 + 64 * 1024);
  });

  it('asks the user before accepting unless auto-accept says otherwise', async () => {
    const offers: IncomingTransfer[] = [];
    const { sender, receiver } = connectPeers({ receiver: { autoAccept: () => false } });
    receiver.on('offer', (t) => offers.push(t));
    const out = sender.send([makeFile('x', 10)], { label: 'Holiday' });
    await waitFor(() => offers.length === 1);
    expect(offers[0]!.snapshot()).toMatchObject({
      status: 'offered',
      label: 'Holiday',
      totalBytes: 10,
    });
    expect(out.snapshot().status).toBe('awaiting-accept');
    offers[0]!.accept();
    await waitFor(() => out.snapshot().status === 'completed');
  });

  it('lets the receiver reject a transfer', async () => {
    const { sender, receiver } = connectPeers({ receiver: { autoAccept: () => false } });
    receiver.on('offer', (t) => t.reject('No thanks'));
    const out = sender.send([makeFile('x', 10)]);
    await waitFor(() => out.snapshot().status === 'rejected');
    expect(out.snapshot().error).toBe('No thanks');
  });

  it('cancels from the sender side and discards partial data', async () => {
    const { sender, receiver } = connectPeers({
      link: { bytesPerTick: 16 * 1024, tickMs: 5 },
      sender: { channel: { highWaterMark: 256 * 1024, lowWaterMark: 64 * 1024 } },
    });
    const out = sender.send([makeFile('big', 4 * 1024 * 1024)], { chunkSize: 16 * 1024 });
    await waitFor(() => (latest(receiver)?.transferredBytes ?? 0) > 100_000);
    out.cancel();
    await waitFor(() => incomingOf(receiver).snapshot().status === 'cancelled');
    expect(out.snapshot().status).toBe('cancelled');
    expect(incomingOf(receiver).snapshot().files[0]!.blob).toBeUndefined();
  });

  it('cancels from the receiver side', async () => {
    const { sender, receiver } = connectPeers({
      link: { bytesPerTick: 16 * 1024, tickMs: 5 },
      sender: { channel: { highWaterMark: 256 * 1024, lowWaterMark: 64 * 1024 } },
    });
    const out = sender.send([makeFile('big', 4 * 1024 * 1024)], { chunkSize: 16 * 1024 });
    await waitFor(() => (latest(receiver)?.transferredBytes ?? 0) > 100_000);
    incomingOf(receiver).cancel();
    await waitFor(() => out.snapshot().status === 'cancelled');
  });

  it('pauses and resumes from either side', async () => {
    const { sender, receiver } = connectPeers({
      link: { bytesPerTick: 16 * 1024, tickMs: 5 },
      sender: { channel: { highWaterMark: 256 * 1024, lowWaterMark: 64 * 1024 } },
    });
    const out = sender.send([makeFile('big', 2 * 1024 * 1024)], { chunkSize: 16 * 1024 });
    await waitFor(() => (latest(receiver)?.transferredBytes ?? 0) > 64 * 1024);

    incomingOf(receiver).pause();
    await waitFor(() => out.snapshot().status === 'paused');
    expect(out.snapshot().pausedBy).toBe('remote');
    await new Promise((r) => setTimeout(r, 60));
    const frozen = incomingOf(receiver).snapshot().transferredBytes;
    await new Promise((r) => setTimeout(r, 80));
    expect(incomingOf(receiver).snapshot().transferredBytes).toBe(frozen);

    incomingOf(receiver).resume();
    await waitFor(() => out.snapshot().status === 'transferring');
    out.pause();
    expect(out.snapshot().pausedBy).toBe('local');
    await waitFor(() => incomingOf(receiver).snapshot().status === 'paused');
    out.resume();
    await waitFor(() => out.snapshot().status === 'completed', 20_000);
  });

  it('resumes after the DataChannel drops mid-transfer', async () => {
    const pair = connectPeers({ link: { bytesPerTick: 128 * 1024, tickMs: 1 } });
    const source = makeFile('video.mov', 3 * 1024 * 1024 + 7, 11);
    const out = pair.sender.send([makeFile('first.txt', 1000, 2), source]);
    await waitFor(() => (latest(pair.receiver)?.transferredBytes ?? 0) > 1024 * 1024);

    pair.channels[0].drop();
    await waitFor(() => out.snapshot().status === 'interrupted');
    await waitFor(() => incomingOf(pair.receiver).snapshot().status === 'interrupted');
    const before = incomingOf(pair.receiver).snapshot().transferredBytes;

    pair.reconnect();
    await waitFor(() => out.snapshot().status === 'completed', 20_000, 'resumed transfer');
    const rx = incomingOf(pair.receiver).snapshot();
    expect(rx.status).toBe('completed');
    expect(rx.files[1]!.status).toBe('verified');
    expect(await sha256Hex(rx.files[1]!.blob!)).toBe(await sha256Hex(source.file));
    // Data received before the drop was not sent again.
    expect(rx.transferredBytes).toBe(1000 + source.file.size);
    expect(before).toBeGreaterThan(1024 * 1024);
  });

  it('fails integrity verification for corrupted chunks and supports retry', async () => {
    const pair = connectPeers();
    let corrupted = false;
    pair.channels[0].intercept = (data) => {
      if (typeof data === 'string' || corrupted) return data;
      const frame = decodeFrame(data, LIMITS.MAX_CHUNK_BYTES);
      if (frame.fileId !== 1) return data;
      corrupted = true;
      const tampered = new Uint8Array(frame.payload);
      tampered[0] = tampered[0]! ^ 0xff;
      return encodeFrame(frame.fileId, frame.seq, tampered).buffer;
    };
    const out = pair.sender.send([makeFile('ok', 5000, 1), makeFile('bad', 5000, 2)]);
    await waitFor(() => out.snapshot().status === 'completed');
    const rx = incomingOf(pair.receiver).snapshot();
    expect(rx.files.map((f) => f.status)).toEqual(['verified', 'failed']);
    expect(rx.files[1]!.blob).toBeUndefined();
    expect(out.snapshot()).toMatchObject({ verifiedFiles: 1, failedFiles: 1 });

    const retry = pair.sender.retry(out.transferId)!;
    expect(retry).not.toBeNull();
    await waitFor(() => retry.snapshot().status === 'completed');
    expect(retry.snapshot().verifiedFiles).toBe(1);
  });

  it('stops on out-of-order chunks', async () => {
    const pair = connectPeers();
    let held: ArrayBuffer | null = null;
    pair.channels[0].intercept = (data) => {
      if (typeof data === 'string') return data;
      const frame = decodeFrame(data, LIMITS.MAX_CHUNK_BYTES);
      if (frame.seq === 1 && !held) {
        held = data;
        return null; // drop chunk 1 → chunk 2 arrives out of sequence
      }
      return data;
    };
    const out = pair.sender.send([makeFile('x', LIMITS.DEFAULT_CHUNK_BYTES * 4)]);
    await waitFor(() => statusOf(pair.receiver) === 'failed');
    expect(incomingOf(pair.receiver).snapshot().error).toMatch(/invalid data/);
    await waitFor(() => out.snapshot().status !== 'transferring');
  });

  it('rejects batches above the receiver limit', async () => {
    const { sender } = connectPeers({ receiver: { limits: { maxTotalBytes: 1000 } } });
    const out = sender.send([makeFile('x', 5000)]);
    await waitFor(() => out.snapshot().status === 'rejected');
    expect(out.snapshot().error).toMatch(/larger/);
  });

  it('rejects a second batch while one is active and queues on the sender', async () => {
    const { sender } = connectPeers({ link: { bytesPerTick: 64 * 1024, tickMs: 1 } });
    const first = sender.send([makeFile('a', 512 * 1024)]);
    const second = sender.send([makeFile('b', 1000)]);
    expect(second.snapshot().status).toBe('awaiting-accept');
    await waitFor(() => second.snapshot().status === 'completed', 20_000);
    expect(first.snapshot().status).toBe('completed');
  });
});

describe('protocol hardening against a malicious sender', () => {
  async function evilSender(messages: unknown[], frames: Uint8Array<ArrayBuffer>[] = []) {
    const [evil, good] = createChannelPair();
    const receiver = new TransferPeer({ role: 'receiver', label: 'Phone', autoAccept: () => true });
    receiver.attach(good);
    const violations: string[] = [];
    receiver.on('violation', (v) => violations.push(v));
    await waitFor(() => evil.readyState === 'open');
    for (const m of messages) evil.send(JSON.stringify(m));
    for (const f of frames) evil.send(f);
    await new Promise((r) => setTimeout(r, 50));
    return { receiver, violations };
  }

  const transferId = 'abcdefghijklmnop';
  const request = {
    type: 'TRANSFER_REQUEST',
    transferId,
    fileCount: 1,
    totalSize: 4,
    chunkSize: 16384,
    label: '',
    retryOf: null,
  };
  const descriptor = (path: string, size = 4) => ({
    id: 0,
    name: 'x',
    path,
    size,
    mime: 'text/plain',
    lastModified: 0,
  });

  it.each([['../../etc/passwd'], ['/etc/passwd'], ['C:\\Windows\\evil.dll'], ['a/../../b']])(
    'refuses path traversal in %j',
    async (path) => {
      const { receiver } = await evilSender([
        request,
        { type: 'TRANSFER_MANIFEST', transferId, files: [descriptor(path)] },
      ]);
      const t = incomingOf(receiver).snapshot();
      expect(t.status).toBe('failed');
      expect(t.files).toHaveLength(0);
    },
  );

  it('refuses a manifest whose sizes do not add up', async () => {
    const { receiver } = await evilSender([
      request,
      { type: 'TRANSFER_MANIFEST', transferId, files: [descriptor('a.txt', 5)] },
    ]);
    expect(incomingOf(receiver).snapshot().status).toBe('failed');
  });

  it('normalizes hostile MIME hints and names', async () => {
    const { receiver } = await evilSender([
      request,
      {
        type: 'TRANSFER_MANIFEST',
        transferId,
        files: [{ ...descriptor('report\u202Etxt.exe'), mime: 'text/html;<script>' }],
      },
    ]);
    const file = incomingOf(receiver).snapshot().files[0]!;
    expect(file.name).toBe('reporttxt.exe');
    expect(file.mime).toBe('text/html');
  });

  it('refuses file data before the transfer is accepted', async () => {
    const { violations } = await evilSender([], [encodeFrame(0, 0, new Uint8Array(4))]);
    expect(violations).toContain('file data without an accepted transfer');
  });

  it('refuses chunks that overflow the declared size', async () => {
    const { receiver } = await evilSender(
      [
        request,
        { type: 'TRANSFER_MANIFEST', transferId, files: [descriptor('a.txt')] },
        { type: 'FILE_METADATA', transferId, fileId: 0, offset: 0 },
      ],
      [encodeFrame(0, 0, new Uint8Array(10))],
    );
    expect(incomingOf(receiver).snapshot().status).toBe('failed');
  });

  it('refuses unexpected message types', async () => {
    const { violations } = await evilSender([{ type: 'RUN', code: 'alert(1)' }]);
    expect(violations).toContain('invalid control message');
  });
});
