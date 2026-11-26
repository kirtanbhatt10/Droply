# Contributing to Droply

Thanks for helping. Droply values reliability, privacy and a calm interface over feature count.

## Setup

```bash
npm install
npm run dev          # signaling server :3001 + web app :5173
npm run check        # typecheck, lint, format check, unit + mocked integration tests
npm run test:e2e     # real-browser WebRTC tests (npx playwright install chromium first)
```

Node.js 22.12+ is required.

## Project layout

See [docs/architecture.md](docs/architecture.md). In short: protocol and WebRTC logic live in
`packages/transfer-engine`, shared validation in `packages/shared`, the server in `apps/signaling-server`, the UI in
`apps/web`.

## Guidelines

- **Treat peers and clients as hostile.** Validate every input with the schemas in `packages/shared`; never trust
  file names, paths, sizes or MIME types from the other device.
- **Never log secrets**, SDP, ICE candidates or file names. Never add telemetry, analytics or third-party requests.
- **Do not claim more than you verified.** UI copy and docs must not promise direct, local or end-to-end encrypted
  transfers beyond what the code enforces.
- **Bounded resources.** No reading whole files into memory; respect backpressure.
- **Tests.** Add unit tests for logic, protocol tests over the in-memory channel for engine changes, and a
  Playwright test when behaviour depends on real WebRTC. Mocked tests are not evidence that WebRTC works.
- **Accessibility.** Keyboard reachable, visible focus, labelled controls, respects reduced motion.

## Commits and pull requests

- Conventional commits: `feat(scope): …`, `fix(…)`, `security(…)`, `test(…)`, `docs(…)`, `build(…)`,
  `refactor(…)`, `style(…)`, `chore(…)`.
- Keep commits focused — one logical change (ideally one file) per commit — and leave the tree buildable.
- Describe what you tested in the pull request, including browsers and devices for UI or WebRTC changes.
- CI must be green: typecheck, lint, formatting, unit tests, build, audit, Playwright and Docker builds.

## Reporting bugs

Open an issue with browser and OS versions for both devices, the network situation (same Wi-Fi, mobile data, VPN)
and the route shown after connecting. For security issues follow [SECURITY.md](SECURITY.md).
