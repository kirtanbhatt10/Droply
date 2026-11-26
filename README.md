<p align="center">
  <img src="apps/web/public/icons/icon.svg" width="72" height="72" alt="Droply logo" />
</p>

<h1 align="center">Droply</h1>

<p align="center"><strong>Drop it. Scan it. Send it.</strong><br />
Private, peer-to-peer file sharing between your phone, laptop and tablet — by scanning a QR code.</p>

<p align="center">
  <a href="https://github.com/kirtanbhatt10/droply/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kirtanbhatt10/droply/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3a3df0" /></a>
  <img alt="Node.js 22+" src="https://img.shields.io/badge/node-%E2%89%A522.12-3a3df0" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3a3df0" />
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="Droply home screen with the drop well" width="820" />
</p>

Open Droply on your laptop, drop some files, and scan the code with your phone. The files travel **directly
between the two devices** over an encrypted WebRTC connection. There is no account, no upload and no cloud copy:
the Droply server only introduces the devices to each other and never sees a single byte of your files.

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Technology](#technology)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Docker](#docker)
- [Production deployment](#production-deployment)
- [Testing](#testing)
- [Security model](#security-model)
- [Privacy model](#privacy-model)
- [Browser compatibility](#browser-compatibility)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Screenshots

All screenshots are of the real application, captured during an automated end-to-end transfer.

| Sender: room with QR code                                                                      | Sender: approve a device                                                                       |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/sender-room.png" alt="Sender room with QR code and pairing code" /> | <img src="docs/screenshots/sender-approve.png" alt="Approval prompt for a receiving device" /> |

| Sender: live transfer                                                                              | Settings                                                        |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| <img src="docs/screenshots/sender-transfer.png" alt="Transfer dashboard with per-file progress" /> | <img src="docs/screenshots/settings.png" alt="Settings page" /> |

| Receiver (phone): offer                                                                                                | Receiver (phone): verified files                                                                               | Dark theme                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/receiver-preview-mobile.png" alt="Receiver sees what is offered and accepts" width="260" /> | <img src="docs/screenshots/receiver-complete-mobile.png" alt="Verified files ready to download" width="260" /> | <img src="docs/screenshots/sender-room-dark.png" alt="Sender room in dark theme" width="360" /> |

## Features

- **QR pairing** — scan with any phone camera; or type an 8-character code (`K7PX-M2QD`); or copy the link.
- **Two-sided consent** — the receiver sees what is offered and accepts; the sender then approves the device.
  Nothing is sent before both have agreed.
- **Real peer-to-peer transfer** over WebRTC DataChannels (reliable, ordered), DTLS-encrypted.
- **Many files and whole folders**, with folder structure preserved (drag-and-drop folders or the folder picker).
- **Large files** — files are read and sent in bounded chunks with DataChannel backpressure
  (`bufferedAmount` / `bufferedAmountLowThreshold`). Receivers stream big files to the Origin Private File System
  where supported, so they do not have to fit in memory. Verified with a 160 MB real-browser test.
- **SHA-256 integrity verification** of every file, computed incrementally on both sides. Corrupted files are
  discarded and can be re-sent with one click.
- **Accurate progress** from real byte counts, with speed, ETA, start time and duration.
- **Pause, resume, cancel** from either side; receiver-side flow control when storage is slower than the network.
- **Connection recovery** — ICE restarts and full renegotiation; interrupted transfers resume from the last
  verified chunk instead of starting over.
- **Group sharing** — optionally send to several approved devices at once (one encrypted connection each).
- **Honest route display** — after connecting, Droply shows whether the path is direct on your LAN, direct over
  the internet, or through a TURN relay. Optional local-network-only mode.
- **Safe previews** of images, video, audio and text; downloads are forced to save, never rendered.
- **Save everything** — to a chosen folder (Chromium), as a `.zip` (assembled without copying file data), or one by one.
- **Local history** (optional, metadata only, IndexedDB), CSV export.
- **Light, dark and system themes** with accent colours; installable **PWA** with an offline shell.
- **No accounts, no analytics, no trackers, no file storage.**

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant S as Sender browser
    participant Sig as Signaling server
    participant R as Receiver browser
    S->>Sig: room:create (file count, total size)
    Sig-->>S: room id, owner secret, join secret, pairing code
    Note over S: QR = https://app/r/<roomId>#k=<joinSecret><br/>(the secret is in the URL fragment)
    R->>Sig: room:preview (id + secret, or pairing code)
    Sig-->>R: label, file count, total size, expiry
    R->>Sig: room:join (explicit "Accept")
    Sig->>S: peer:request
    S->>Sig: peer:decision approve
    Sig-->>R: join:approved (+ ICE servers)
    S-)R: SDP offer / answer, ICE candidates (relayed by the server)
    S->>R: WebRTC DataChannel (DTLS): manifest, chunks, SHA-256
    R->>S: FILE_VERIFIED per file
```

The signaling server coordinates the connection; it is **not** a file relay. When a direct path is impossible,
an optional TURN server relays the still-encrypted WebRTC traffic.

## Architecture

```mermaid
flowchart LR
  subgraph DeviceA[Sending device]
    UIA[React app] --> SA[SenderSession]
    SA --> PLA[PeerLink<br/>RTCPeerConnection]
    SA --> TPA[TransferPeer<br/>protocol, chunking, SHA-256]
  end
  subgraph DeviceB[Receiving device]
    UIB[React app] --> RB[ReceiverSession]
    RB --> PLB[PeerLink]
    RB --> TPB[TransferPeer<br/>validation, sinks, verification]
  end
  SA <-- Socket.IO / WSS<br/>rooms, approval, SDP, ICE --> SIG[(Signaling server<br/>in-memory rooms)]
  RB <-- Socket.IO / WSS --> SIG
  PLA <== WebRTC DataChannel · DTLS ==> PLB
  PLA -. only if needed .- TURN[(TURN relay)]
  TURN -.- PLB
```

| Package                    | Responsibility                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `apps/web`                 | React UI, sessions that wire signaling to the engine, stores, PWA.                       |
| `apps/signaling-server`    | Rooms, authorization, approval, validated signaling relay, rate limits, expiry, health.  |
| `packages/transfer-engine` | `PeerLink` (WebRTC + recovery), `TransferPeer` (protocol), chunk reader, sinks, SHA-256. |
| `packages/shared`          | Zod schemas, types, limits, room state machine, path and MIME hygiene.                   |

More detail: [architecture](docs/architecture.md) · [transfer protocol](docs/transfer-protocol.md) ·
[security](docs/security.md) · [privacy](docs/privacy.md) · [deployment](docs/deployment.md).

## Technology

React 19, TypeScript (strict), Vite, Tailwind CSS 4, Motion, Lucide, React Router, Zustand ·
Node.js 22, Express 5, Socket.IO 4, Zod 4, Pino · WebRTC DataChannels, `@noble/hashes` (incremental SHA-256) ·
Vitest, React Testing Library, Playwright · Docker, Nginx, Caddy (optional HTTPS), coturn (optional TURN), GitHub Actions.

## Getting started

Requirements: **Node.js 22.12+** and npm 10+.

```bash
git clone https://github.com/kirtanbhatt10/droply.git
cd droply
npm install
cp .env.example .env      # optional for development
npm run dev               # signaling server on :3001 + web app on :5173
```

Open <http://localhost:5173>. To try it between two windows, open the share link in a private window.

Run the parts separately with `npm run dev:server` and `npm run dev:web`.

**Testing with a real phone** needs a secure context for some features (camera scanning, OPFS, clipboard). The
easiest route is an HTTPS tunnel or the Docker setup with the `https` profile. Plain `http://<lan-ip>:5173`
works for transfers if you add that origin to `WEB_ORIGIN` and start Vite with `--host`.

## Configuration

All configuration is environment-based and validated at startup — the server refuses to start with an invalid
value. See [`.env.example`](.env.example) for every variable with comments. The essentials:

| Variable                    | Default     | Purpose                                                                 |
| --------------------------- | ----------- | ----------------------------------------------------------------------- |
| `WEB_ORIGIN`                | dev origins | Comma-separated origins allowed to connect. **Required in production.** |
| `ROOM_TTL_SECONDS`          | `900`       | Default room lifetime.                                                  |
| `MAX_ROOM_PARTICIPANTS`     | `5`         | Receivers per room when group sharing is on.                            |
| `STUN_URLS`                 | _(empty)_   | STUN servers for NAT traversal.                                         |
| `TURN_URLS` + `TURN_SECRET` | _(empty)_   | TURN relay with short-lived credentials (recommended).                  |
| `TRUST_PROXY`               | `false`     | Honour `X-Forwarded-For` behind your own reverse proxy.                 |

TURN credentials are only ever sent to the room owner and to approved receivers — there is no public endpoint
that returns them. Without TURN, some network combinations cannot connect (see
[Known limitations](#known-limitations)).

## Docker

```bash
cp .env.example .env               # set WEB_ORIGIN=http://localhost:8080
docker compose up -d --build       # → http://localhost:8080
```

Profiles:

```bash
DROPLY_DOMAIN=droply.example.com docker compose --profile https up -d --build   # automatic HTTPS (Caddy)
TURN_SECRET=$(openssl rand -hex 32) docker compose --profile turn up -d          # coturn relay
```

The images run as non-root with read-only filesystems; the Nginx container serves the app with a strict
Content-Security-Policy and proxies `/socket.io` to the signaling server, so everything is same-origin.

## Production deployment

See **[docs/deployment.md](docs/deployment.md)** for VPS setup, HTTPS, TURN, scaling and hardening. Key points:

- Serve over **HTTPS** (WebRTC, camera access, OPFS and clipboard require a secure context) — signaling then runs
  over **WSS** automatically.
- Set `WEB_ORIGIN` to your public origin; the server checks it on every WebSocket upgrade.
- Room state is in memory. A single instance handles many rooms; for multiple instances you need sticky
  sessions **and** a shared room store plus the Socket.IO Redis adapter (documented, not built in).
- A single-container mode is available: set `STATIC_DIR` to the built web app and the signaling server serves it
  with the same CSP.

## Testing

| Kind                     | What                                                                                                  | Command                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Unit                     | Schemas, path/MIME hygiene, state machine, rate limiter, config, engine pieces, UI components, stores | `npm test`                             |
| Mocked integration       | Real Socket.IO server + clients; real protocol over an **in-memory** DataChannel                      | `npm test`                             |
| Real-browser integration | Two isolated Chrome contexts, real signaling, **real WebRTC**, SHA-256 of downloads compared          | `npm run test:e2e`                     |
| Manual                   | Phone ↔ laptop on real networks                                                                       | see [docs/testing.md](docs/testing.md) |

Mocked tests never count as proof of peer-to-peer functionality; that is what the Playwright suite is for. It
covers multi-file and folder transfers, a 160 MB file, the pairing-code path, group sharing to two devices,
sender decline, receiver cancel, tampered links, responsive layouts and theme persistence.

```bash
npm run check                     # typecheck + lint + format + unit/integration tests
npx playwright install chromium   # once
npm run test:e2e                  # starts both servers automatically
```

## Security model

Summary — full details in [docs/security.md](docs/security.md) and [SECURITY.md](SECURITY.md).

- Room ids are 128-bit, secrets 256-bit, from a CSPRNG; pairing codes are 8 symbols from an unambiguous
  alphabet, brute-force-limited per IP. Errors never reveal whether a room exists.
- Joining needs a valid secret **and** the sender's approval. Only owner ↔ approved-receiver pairs can signal;
  the server stamps the sender id itself, so participants cannot impersonate each other or reach other rooms.
- Every Socket.IO payload is validated with strict Zod schemas and size limits; transport frames above 64 KB
  drop the connection; per-socket, per-IP and connection-count rate limits apply.
- The receiving engine treats the other device as hostile: manifest bounds, path traversal rejection, filename
  sanitization (including bidi-override spoofing), chunk order and size checks, SHA-256 verification.
- Received content is never executed or rendered as a document: downloads are forced to `application/octet-stream`,
  previews use media elements or plain text, and SVG/HTML are never opened in a tab.
- Strict CSP, `nosniff`, `no-referrer`, COOP, frame denial; no secrets, SDP or ICE candidates in logs.

## Privacy model

Summary — full details in [docs/privacy.md](docs/privacy.md).

- **Server can see:** room ids and secrets, file count and total size, device names you choose, a coarse device
  type, IP addresses, and the WebRTC descriptions (SDP / ICE candidates, which contain network addresses).
- **Server cannot see:** file contents, file names or folder structure — those only cross the DataChannel.
- **Encryption:** WebRTC's DTLS. Droply does **not** add application-level end-to-end encryption, so it does not
  claim protection against a malicious signaling server that rewrites SDP fingerprints. Approve only devices you
  recognise and run Droply from a server you trust.
- **TURN:** traffic stays DTLS-encrypted but passes through the relay, which sees metadata (who, when, how much).
- **Retention:** rooms live in memory and vanish on expiry/close; no files are stored server-side; optional
  history is local and metadata-only. No accounts, analytics, trackers or ads.

## Browser compatibility

| Browser                           | Status                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Chrome / Chromium (desktop)       | **Verified** by the automated real-browser suite.                                     |
| Edge, Firefox, Safari (desktop)   | Uses only standard APIs with feature detection; **not yet verified** in this release. |
| Chrome for Android, Safari on iOS | Layouts verified at phone sizes in Chrome; **on-device testing not yet done**.        |

Feature fallbacks: no folder picker on iOS (pick files instead); no in-page QR scanning without the Shape
Detection API (use the camera app or type the code); no OPFS → received files are held in memory; no
`showDirectoryPicker` → `.zip` or individual downloads.

## Known limitations

- **Without a TURN server**, devices behind symmetric NATs or strict firewalls may not connect. Configure TURN
  for reliable connectivity across networks.
- Both browser tabs must stay open for the whole transfer; there is no store-and-forward.
- Resuming after a dropped connection works within the same page session; reloading the page starts over.
- Received files live in the tab until saved. Browsers without OPFS hold them in memory (batches above ~2 GB are
  refused there); `.zip` export is limited to 4 GB (no ZIP64).
- SHA-256 runs on the main thread (fast enough for typical files, but it can add CPU load on very large ones).
- Room state is per-process; horizontal scaling needs a shared store (documented, not implemented).
- No application-level E2E encryption beyond WebRTC DTLS (see the privacy model).
- The JS bundle is ~230 KB gzipped; there is room to trim it.

## Roadmap

- Verified support matrix for Firefox, Safari and mobile browsers
- Optional application-layer encryption with a short authentication string to defeat a malicious signaling server
- Hashing in a Web Worker; ZIP64 for very large folder archives
- Redis-backed room store and Socket.IO adapter for multi-instance deployments
- Resume across page reloads using OPFS-persisted partial files
- Native share-target integration for the PWA

## Contributing

Contributions are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security issues privately
as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © kirtanbhatt10
