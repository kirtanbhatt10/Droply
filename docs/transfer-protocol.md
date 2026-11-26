# Transfer protocol (v1)

One reliable, ordered `RTCDataChannel` labelled `droply` carries two kinds of messages:

- **Control messages** — UTF-8 JSON strings, at most 60 KiB, validated against `controlMessageSchema`
  (`packages/shared/src/schemas/transfer.ts`). Unknown types or extra keys are protocol violations.
- **Chunk frames** — binary `ArrayBuffer`s carrying file data.

## Chunk frame

```text
offset  size  field
0       1     magic    0xD7
1       1     version  1
2       2     reserved 0
4       4     fileId   uint32 big-endian
8       4     seq      uint32 big-endian (chunk index within the file)
12      n     payload  (1 ≤ n ≤ chunkSize)
```

The byte offset of a chunk is `seq × chunkSize`. Every chunk except a file's last must be exactly `chunkSize`.

`chunkSize` is chosen by the sender per batch, between 16 KiB and 256 KiB (default 64 KiB, which every
mainstream browser accepts as a single SCTP message).

## Messages

| Type                                  | Direction | Purpose                                                                             |
| ------------------------------------- | --------- | ----------------------------------------------------------------------------------- |
| `HELLO`                               | both      | Protocol version, device label, sender's active transfer id (for resume)            |
| `TRANSFER_REQUEST`                    | S→R       | Batch id, file count, total size, chunk size, label, `retryOf`                      |
| `TRANSFER_MANIFEST`                   | S→R       | Up to 100 file descriptors per message (`id, name, path, size, mime, lastModified`) |
| `TRANSFER_ACCEPT` / `TRANSFER_REJECT` | R→S       | The receiver's decision                                                             |
| `FILE_METADATA`                       | S→R       | Start (or resume) file `fileId` at byte `offset`                                    |
| `FILE_COMPLETE`                       | S→R       | File `size` and its SHA-256 (hex)                                                   |
| `FILE_VERIFIED`                       | R→S       | `ok: true/false` after comparing digests                                            |
| `TRANSFER_PROGRESS`                   | R→S       | Total bytes received (every ≤ 200 ms)                                               |
| `TRANSFER_PAUSE` / `TRANSFER_RESUME`  | both      | Pause / resume; `RESUME.from` carries a resume point after reconnect                |
| `TRANSFER_CANCEL`                     | both      | Stop and discard partial data                                                       |
| `TRANSFER_ERROR`                      | both      | Fatal error with a code (`PROTOCOL_VIOLATION`, `STORAGE_FAILED`, …)                 |
| `TRANSFER_COMPLETE`                   | S→R       | Final verified / failed counts                                                      |

## Normal flow

```text
S → HELLO                       R → HELLO
S → TRANSFER_REQUEST
S → TRANSFER_MANIFEST × ⌈n/100⌉
                                R validates the manifest, then auto-accepts if it matches what the
                                user accepted on the join screen, otherwise asks the user
                                R → TRANSFER_ACCEPT
for each file:
  S → FILE_METADATA {offset: 0}
  S → frames seq 0..k           R checks order/size, hashes, writes to sink
  S → FILE_COMPLETE {sha256}    R compares digests → FILE_VERIFIED {ok}
S → TRANSFER_COMPLETE (after every FILE_VERIFIED)
```

Files are pipelined: the sender does not wait for `FILE_VERIFIED` before starting the next file.

## Receiver validation

The receiver treats the sender as untrusted:

- Manifest: ids must be contiguous from 0, count must equal `fileCount`, sizes must add up to `totalSize`, each
  size within limits, each path accepted by `checkRelativePath` (no `..`, no absolute paths, no drive letters,
  bounded length and depth; control and bidi characters stripped). Colliding paths are de-duplicated.
- MIME types are normalized to `type/subtype` or `application/octet-stream` and are only hints.
- `FILE_METADATA` must name the next file and an offset equal to the bytes already held.
- Frames must belong to the active file, have `seq` equal to the expected value, be non-empty, and not overflow
  the declared size; only the last chunk may be short.
- `FILE_COMPLETE` must match the declared size and the received byte count.

Any violation sends `TRANSFER_ERROR {code: 'PROTOCOL_VIOLATION'}`, discards partial data and closes the channel.

## Integrity

Both sides compute SHA-256 incrementally (`@noble/hashes`) while reading or receiving, so memory use stays at one
chunk. If the digests differ, the file is discarded (never shown to the user) and reported as failed; the sender
can re-send failed files as a new batch with `retryOf`, which the receiver accepts automatically.

DataChannel transport is already reliable and DTLS-authenticated; the digest is an end-to-end check against
application bugs, storage errors and truncated writes.

## Backpressure and flow control

- **Sender:** before each frame, if `bufferedAmount` exceeds the high-water mark (4 MiB), the sender waits for the
  `bufferedamountlow` event (threshold 1 MiB). Chrome closes a DataChannel whose buffer exceeds 16 MiB; this never
  gets close.
- **Receiver:** incoming messages are processed strictly in order through one async queue. If more than 32 MiB is
  queued (slow storage), the receiver sends `TRANSFER_PAUSE` and resumes below 8 MiB.

## Reconnect and resume

If the DataChannel drops, both sides mark the batch `interrupted` and keep their state. When `PeerLink` brings up
a new channel:

1. The sender sends `HELLO {activeTransferId}`.
2. The receiver waits for queued writes to finish, then replies
   `TRANSFER_RESUME {from: {fileId, offset}}` — the first unfinished file and the bytes it already holds — or
   `from: null` if it holds everything.
3. The sender validates the point (`offset` is a multiple of `chunkSize` or equals the file size), re-hashes the
   first `offset` bytes locally (reading, not sending) so its running SHA-256 matches the receiver's, and continues
   with `FILE_METADATA {offset}`.

If the receiver does not know the announced transfer (e.g. it reloaded), it cancels it.

## Limits

| Limit                   | Value                                     |
| ----------------------- | ----------------------------------------- |
| Files per batch         | 10 000                                    |
| File name / path length | 255 / 1024 characters                     |
| Path depth              | 32                                        |
| Control message         | 60 KiB                                    |
| Chunk payload           | 16–256 KiB                                |
| File size               | 2⁵⁰ bytes (practically: receiver storage) |
