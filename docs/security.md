# Security

This document describes Droply's threat model and the controls that implement it. To report a vulnerability see
[SECURITY.md](../SECURITY.md).

## Assets and adversaries

| Asset                 | Adversary we defend against                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------- |
| Files being shared    | A stranger guessing or enumerating rooms; a malicious receiver or sender; network observers |
| The sender's device   | Malicious files, names or metadata from a peer                                              |
| The receiver's device | Path traversal, spoofed extensions, script execution from received content                  |
| The service           | Floods, oversized payloads, connection exhaustion                                           |

Out of scope: a compromised browser or OS; a malicious operator of the signaling server (see
[Limits](#limits-of-the-model)).

## Room security

- **Identifiers:** room ids are 128-bit, owner/join/peer secrets 256-bit, peer ids 96-bit, all from
  `crypto.randomBytes`. Nothing is sequential.
- **Two credentials:** the _join token_ (in the QR/link fragment, never sent in HTTP requests) and the _owner
  token_ (kept by the sender, used to resume after a reconnect). Comparisons use `timingSafeEqual`.
- **Pairing codes:** 8 symbols from a 30-symbol alphabet (~39 bits), valid only while the room lives (default
  15 min). Each IP gets 10 failed credential checks, refilling at 2 per minute, plus 30 lookups per minute.
- **Anti-enumeration:** "no such room", "wrong secret" and "expired" all return `ROOM_UNAVAILABLE`.
- **Consent:** the receiver accepts on a preview screen; the sender approves each device and sees its chosen name
  and a coarse device type. Pending receivers cannot signal; at most 8 may wait at once.
- **Limits:** participants per room (1 unless group sharing), rooms per IP (10), total rooms (10 000),
  connections per IP (20).
- **Expiry:** rooms expire on schedule; owners and receivers have a short reconnection grace period, after which
  they are removed. Closing a room ends it for everyone and frees its pairing code.

## Signaling security

- Every client event must carry an acknowledgement and is processed as: per-socket rate limit → (per-IP limits
  for credential and creation events) → serialized size check → strict Zod schema (unknown keys rejected) →
  `RoomManager`. Validation errors are not echoed back.
- Socket.IO `maxHttpBufferSize` is 64 KiB; larger frames drop the connection before parsing.
- **Origin:** browsers do not apply CORS to WebSocket upgrades, so `allowRequest` checks the `Origin` header
  against `WEB_ORIGIN` on every handshake.
- **Authorization for relay:** only owner ↔ approved receiver pairs may exchange signaling messages, within one
  room. The server sets the `from` field from the authenticated binding; a client-supplied `from` fails validation.
- **State machine:** owner status reports are restricted to a subset of states and must follow valid transitions.
- **Logging:** Pino with redaction of tokens, pairing codes, SDP, ICE candidates and credentials; room ids and IPs
  appear only as truncated SHA-256 tags.

## File security

- Filenames, paths and MIME types from peers are untrusted (see
  [transfer-protocol.md](transfer-protocol.md#receiver-validation)). Traversal is rejected, not repaired.
- Bidirectional-override and zero-width characters are stripped to stop `invoice<U+202E>fdp.exe`-style spoofing;
  Windows reserved names and trailing dots are neutralized.
- Chunk order, sizes and totals are enforced; integrity is verified with SHA-256; failed files are discarded.
- Resource consumption is bounded: chunk and control message caps, manifest caps, receiver flow control,
  per-batch size limits based on available storage (2 GiB when only memory is available).
- **Never executed or rendered:** downloads are re-typed `application/octet-stream`; previews are limited to
  `<img>`, `<video>`, `<audio>` and plain text, with the preview MIME derived from an extension allowlist and only
  when the peer's hint agrees. HTML is shown as text; SVG is shown only through `<img>` and never opened as a
  document (blob URLs inherit Droply's origin).
- Folder saving re-validates every path before creating directories.

## Web security

- HTTPS in production (required for WSS, camera, OPFS and clipboard); HSTS at the TLS terminator.
- CSP: `default-src 'self'`, no inline script or style, `connect-src 'self'`, `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri 'none'`; fonts are self-hosted.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, COOP `same-origin`, `X-Frame-Options: DENY`,
  restrictive `Permissions-Policy` (camera only for self, for QR scanning).
- CORS allowlist on HTTP; no endpoints other than `/healthz` (and static files in single-container mode).
- The QR link keeps the join secret in the URL fragment and the app strips it from the address bar after reading.
- Room links are disallowed in `robots.txt`.
- Exported history CSV neutralizes spreadsheet formula injection.

## Dependency and supply-chain hygiene

- Lockfile committed; CI runs `npm audit --omit=dev --audit-level=high`.
- Small dependency set; hashing uses the audited `@noble/hashes`.
- Containers run as non-root with read-only root filesystems and `no-new-privileges`.

## Limits of the model

- **Malicious signaling server.** WebRTC's DTLS keys are authenticated by fingerprints carried in the SDP, which
  the signaling server relays. A server operator who rewrites SDP could interpose a man-in-the-middle. Droply does
  not currently add an application-layer key exchange with a short authentication string. Mitigation: run Droply
  yourself or use an instance you trust; approve only devices you recognise.
- **Approval is a human decision.** Device names are chosen by the receiver and can be misleading; the coarse
  device type and the timing of the request help, but cannot prove identity.
- **TURN relays** see traffic metadata (addresses, timing, volume), not content.
- **Pairing codes** trade entropy for typability; their safety depends on the short room lifetime and the
  per-IP rate limits. Use the QR code or link when possible — they carry a 256-bit secret.

## Security tests

See `apps/signaling-server/src/**/*.test.ts` (enumeration, invalid credentials, cross-room and receiver-to-receiver
signaling, malformed/oversized payloads, spoofed sender ids, rate limits, origin enforcement),
`packages/shared/src/*.test.ts` (path traversal, filename and MIME hygiene),
`packages/transfer-engine/src/transfer/transfer.test.ts` (malicious sender: traversal, size mismatch, overflowing
chunks, out-of-order chunks, corrupted chunks, unexpected messages) and `apps/web/src/utils/download.test.ts`
(safe downloads and previews).
