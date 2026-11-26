# Architecture

Droply has five parts with deliberately narrow responsibilities.

```text
apps/web                     React UI + sessions (glue between signaling and engine)
apps/signaling-server        Rooms, authorization, approval, signaling relay
packages/transfer-engine     WebRTC connection layer + transfer protocol
packages/shared              Schemas, types, limits, state machine, path/MIME hygiene
tests/{integration,e2e}      Mocked integration and real-browser tests
```

## Signaling vs. data transfer

The **signaling server** only does three things:

1. Creates temporary rooms and hands out credentials.
2. Decides who may join (credential + owner approval).
3. Relays WebRTC session descriptions (SDP) and ICE candidates between the owner and approved receivers.

It never receives file data, file names or folder structure. Files travel over an `RTCDataChannel` between the
browsers. When the browsers cannot reach each other directly, a TURN server (if configured) relays the
DTLS-encrypted packets; it cannot read them.

## Signaling server

```text
src/
  config/env.ts            Zod-validated environment → AppConfig (fails fast)
  rooms/room-manager.ts    Authoritative in-memory room registry (transport-agnostic)
  socket/index.ts          Socket.IO server: size limit, Origin allowlist on upgrade
  socket/handlers.ts       Per-event: rate limit → size check → Zod validation → RoomManager
  services/rate-limiter.ts Token buckets (per socket, per IP, auth failures)
  services/ice-servers.ts  STUN/TURN list, coturn REST credentials
  middleware/security.ts   Helmet, CORS, CSP for single-container mode
  app.ts / server.ts       Express (health, optional static hosting), sweeper, graceful close
```

`RoomManager` knows sockets only by id and reports outgoing messages through a `notify` callback, so every
security decision is unit-testable without a network. A sweeper runs every 2 s to expire rooms and drop
participants whose reconnection grace period has passed.

### Room states

```text
CREATED → WAITING_FOR_PEER → CONNECTING → CONNECTED → TRANSFERRING → COMPLETED
                ↑                 │             │            │            │
                └─────────────────┴─────────────┴────────────┴────────────┘  (last receiver left)
any non-terminal → DISCONNECTED (owner's signaling dropped; may resume) → …
any non-terminal → FAILED | EXPIRED | CLOSED          EXPIRED and CLOSED are terminal
```

Every transition goes through `canTransition` (`packages/shared/src/room-state.ts`). The server drives
`WAITING_FOR_PEER`, `CONNECTING` (on approval), `DISCONNECTED`, `EXPIRED` and `CLOSED`; the owner may report only
`CONNECTING`, `CONNECTED`, `TRANSFERRING`, `COMPLETED` and `FAILED`, and only along valid edges.

## Transfer engine

```text
connection/peer-link.ts   RTCPeerConnection + one reliable, ordered DataChannel; recovery
connection/route.ts       Classifies the selected ICE pair: direct-lan | direct | relay
protocol/frame.ts         Binary chunk frames: magic, version, fileId, seq, payload
protocol/channel.ts       JSON control messages (Zod-validated) + frames + backpressure
transfer/outgoing.ts      Sender state machine for one batch
transfer/incoming.ts      Receiver state machine for one batch (validation, sinks, SHA-256)
transfer/peer.ts          One remote device: HELLO, routing, queueing, reconnect handshake
transfer/sink.ts          MemorySink, OpfsSink, adaptive selection
recovery/resume.ts        Resume-point validation and prefix re-hashing
```

The engine is framework-free and coded against a `DataChannelLike` interface, so the same protocol code runs on a
real `RTCDataChannel` in the browser and on an in-memory channel in tests.

### Connection recovery (`PeerLink`)

| Situation                                            | Action                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| ICE `disconnected` for > 4 s                         | ICE restart (`createOffer({ iceRestart: true })`)                  |
| ICE `failed`, DataChannel closed, or connect timeout | Full rebuild: `{kind:'restart'}` + fresh offer on a new connection |
| More than 4 recoveries without success               | Report `failed`; the user can press _Try again_                    |

When a new DataChannel opens, the `TransferPeer` HELLO handshake resumes the interrupted batch (see
[transfer-protocol.md](transfer-protocol.md#reconnect-and-resume)).

## Group transfer

Group sharing uses a **star topology**: the sender opens a separate `RTCPeerConnection` (and so a separate DTLS
session and DataChannel) to each approved receiver, and runs an independent `TransferPeer` per receiver. Receivers
never talk to each other and the server refuses receiver-to-receiver signaling. Each receiver has its own
progress, pause, cancel and verification. The trade-off is upload bandwidth: the sender uploads the batch once per
receiver.

## Web app

```text
services/signaling.ts         Socket.IO client with ack timeouts and reconnect hooks
services/sender-session.ts    Room lifecycle + one PeerLink/TransferPeer per approved receiver
services/receiver-session.ts  Preview → consent → approval → answerer connection → receive
services/transfer-events.ts   Toasts, optional system notifications, optional history
stores/*                      Zustand stores (UI reads snapshots; sessions write them)
features/*, pages/*           UI
```

Progress snapshots are throttled at the source (receiver progress reports every 200 ms), so React re-renders stay
bounded regardless of chunk rate.

## Scaling

All room state lives in one process. A single small VPS instance comfortably handles thousands of concurrent
rooms because it only relays small JSON messages. To run several instances you would need:

1. Sticky sessions at the load balancer (Socket.IO requirement for the polling transport).
2. A shared room store (e.g. Redis) replacing the `Map`s in `RoomManager`.
3. The Socket.IO Redis adapter so `notify(socketId, …)` reaches sockets on other instances.
4. Shared rate-limiter buckets.

These are documented extension points; the initial version intentionally has no database.
