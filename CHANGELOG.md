# Changelog

All notable changes to Droply are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-11-26

First release.

### Added

- QR-code, pairing-code and link-based pairing with two-sided consent (receiver accepts, sender approves).
- Signaling server: in-memory rooms with validated state machine, expiry, reconnection grace, rate limits,
  connection limits, anti-enumeration, Origin enforcement, strict Zod validation, health endpoint, graceful
  shutdown and redacted structured logs.
- Transfer engine: WebRTC peer link with ICE restart and full renegotiation; chunked transfer with DataChannel
  backpressure; incremental SHA-256 verification; pause, resume, cancel; receiver flow control; resume after
  reconnect from the last verified chunk; retry of failed files; memory and OPFS receive sinks.
- Multiple files and folders with preserved structure; hardened filename and path handling.
- Group sharing with one encrypted connection per approved receiver.
- Web app: home with drop well, sender room, receiver preview, live transfer dashboard, completion with safe
  previews, save-to-folder, `.zip` and individual downloads; settings; local history with CSV export; about and
  privacy page; light, dark and system themes with accents; PWA with offline shell.
- Docker images (signaling, Nginx web), Compose with optional Caddy HTTPS and coturn TURN profiles, GitHub Actions
  CI with Playwright and Docker builds.
- Documentation: architecture, transfer protocol, security, privacy, deployment, testing.
