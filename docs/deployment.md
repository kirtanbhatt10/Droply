# Deployment

Droply needs two things in production: the static web app and the signaling server, served from **one HTTPS
origin**. The provided Docker setup does exactly that.

## Requirements

- A Linux host with Docker Engine 24+ and the Compose plugin (or Node.js 22.12+ for a bare-metal install).
- A DNS name pointing at the host, for HTTPS.
- Optional: UDP ports for a TURN server.

HTTPS is not optional for real use: browsers only allow camera access (QR scanning), the Origin Private File
System (large receives), the async clipboard and service workers on secure origins, and signaling then runs over
WSS.

## Docker Compose

```bash
git clone https://github.com/kirtanbhatt10/droply.git && cd droply
cp .env.example .env
# edit .env:
#   WEB_ORIGIN=https://droply.example.com
#   STUN_URLS=stun:stun.l.google.com:19302     (or your own)
#   TURN_URLS / TURN_SECRET                     (recommended, see below)
DROPLY_DOMAIN=droply.example.com docker compose --profile https up -d --build
```

Services:

| Service                   | Image                           | Role                                                               |
| ------------------------- | ------------------------------- | ------------------------------------------------------------------ |
| `signaling`               | `Dockerfile` target `signaling` | Node.js signaling server on `:3001` (internal only)                |
| `web`                     | `Dockerfile` target `web`       | Nginx: static app, strict CSP, proxies `/socket.io` and `/healthz` |
| `caddy` (profile `https`) | `caddy:2-alpine`                | Automatic Let's Encrypt certificates, HSTS, forwards to `web`      |
| `coturn` (profile `turn`) | `coturn/coturn`                 | TURN relay with short-lived credentials                            |

Without the `https` profile the app listens on `http://<host>:8080`; put your own TLS proxy in front and make sure
it forwards WebSocket upgrades and sets `X-Forwarded-For`.

### Health and shutdown

- `GET /healthz` → `200 {"status":"ok"}`; `503` while shutting down. Used by the container health checks.
- On `SIGTERM` the server stops accepting work, notifies every room (`room:ended`), closes sockets, and exits
  within 10 s. `stop_grace_period` is 15 s.

### Logs

Structured JSON on stdout (Pino). Set `LOG_LEVEL` to `warn` for quieter logs. Tokens, pairing codes, SDP, ICE
candidates and credentials are redacted; room ids and IPs are logged only as truncated hashes. Nginx access logs
are off by default.

## TURN

Without TURN, devices behind symmetric NATs, carrier-grade NAT or strict firewalls often cannot connect. With TURN,
they connect through the relay (still DTLS-encrypted).

The `turn` profile runs coturn with `use-auth-secret`:

```bash
openssl rand -hex 32        # → put in .env as TURN_SECRET
# .env
TURN_URLS=turn:droply.example.com:3478?transport=udp,turn:droply.example.com:3478?transport=tcp
TURN_SECRET=<the same secret>
docker compose --profile https --profile turn up -d
```

Open UDP/TCP 3478 and UDP 49160–49200 in your firewall. The signaling server derives a credential per participant
(`<expiry>:<peerId>` signed with HMAC-SHA1), valid for `TURN_TTL_SECONDS`, and sends it only to the room owner and
approved receivers. The coturn config denies relaying to private address ranges.

For TLS on 5349 (`turns:`), give coturn a certificate (`--cert`/`--pkey`) — see the coturn documentation.

## Bare metal (without Docker)

```bash
npm ci && npm run build
NODE_ENV=production WEB_ORIGIN=https://droply.example.com STATIC_DIR=apps/web/dist \
  PORT=3001 node apps/signaling-server/dist/index.js
```

With `STATIC_DIR` the signaling server also serves the web app (with the same CSP). Run it under systemd or a
process manager, behind an HTTPS reverse proxy that forwards WebSockets, and set `TRUST_PROXY=true` only when that
proxy is yours.

## Build-time web configuration

The web app defaults to the same origin for signaling and share links. Override at build time only if you host
them separately:

```bash
VITE_SIGNALING_URL=https://signal.example.com VITE_PUBLIC_APP_URL=https://droply.example.com npm run build
```

Then add the web origin to `WEB_ORIGIN` and extend the CSP `connect-src` in `deploy/nginx/security-headers.conf`.

## Scaling out

Room state is in process memory. One instance is enough for most deployments (the server only relays small
messages). For several instances you need sticky sessions, a shared room store, the Socket.IO Redis adapter and
shared rate-limit buckets — see [architecture.md](architecture.md#scaling). Do not run multiple replicas of the
`signaling` service without these changes; rooms created on one replica are invisible to the others.

## Production checklist

- [ ] HTTPS with HSTS; `WEB_ORIGIN` set to the exact public origin
- [ ] TURN configured with `TURN_SECRET`, firewall ports open
- [ ] STUN choice reviewed for privacy (self-hosted or public)
- [ ] `TRUST_PROXY=true` only behind your own proxy
- [ ] Log retention configured; no debug logging in production
- [ ] Container images rebuilt regularly for security updates; `npm run audit:prod` clean
