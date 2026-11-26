# Testing

Droply separates tests by what they can actually prove.

| Kind                         | Location                                                                                                                         | Proves                                                                                                                                                                                | Does not prove                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Unit**                     | `packages/*/src/**/*.test.ts`, `apps/*/src/**/*.test.ts(x)`                                                                      | Pure logic: schemas, path/MIME hygiene, state machine, rate limiting, config, frames, hashing, UI components and stores                                                               | Anything about networks                   |
| **Mocked integration**       | `apps/signaling-server/src/socket/socket.test.ts`, `packages/transfer-engine/src/transfer/transfer.test.ts`, `tests/integration` | The signaling server over real Socket.IO; the full transfer protocol between two real `TransferPeer`s over an **in-memory DataChannel** that simulates buffering, drops and tampering | That WebRTC connects between browsers     |
| **Real-browser integration** | `tests/e2e/*.spec.ts` (Playwright)                                                                                               | Two isolated Chrome contexts pair through the real server and move bytes over **real WebRTC DataChannels**; downloaded files are hashed and compared with the originals               | Cross-browser and cross-network behaviour |
| **Manual**                   | this document                                                                                                                    | Real phones and real networks                                                                                                                                                         | —                                         |

## Running

```bash
npm test                          # unit + mocked integration (Vitest projects)
npm run test:e2e                  # Playwright; starts the dev servers automatically
PLAYWRIGHT_CHROME_PATH=/usr/bin/google-chrome npm run test:e2e   # use an installed Chrome
E2E_BASE_URL=http://localhost:4180 npm run test:e2e              # against an already running build
```

To exercise the production build with its CSP:

```bash
npm run build
NODE_ENV=production STATIC_DIR=apps/web/dist PORT=4180 WEB_ORIGIN=http://localhost:4180 \
  node apps/signaling-server/dist/index.js &
E2E_BASE_URL=http://localhost:4180 npm run test:e2e
```

Playwright launches Chrome with `--disable-features=WebRtcHideLocalIpsWithMdns` so two contexts on one machine
can connect without mDNS name resolution (unavailable in most CI containers). This changes only how local host
candidates are advertised, not the transport or encryption.

## Real-browser scenarios

- Multiple files (6 MB random, small text, empty) via the QR link; secret removed from the address bar; route
  indicator shown; downloads hashed and compared.
- Folder transfer via the typed pairing code; relative paths preserved.
- 160 MB file with distinct 1 MiB blocks (catches reordering); downloaded and hashed.
- Group sharing: two receivers, both approved, both verified.
- Sender declines a device; nothing is transferred.
- Receiver cancels a transfer in progress; both sides end as cancelled.
- Tampered and incomplete room links.
- No horizontal overflow at 360 px, 768 px and 1440 px on every page; theme persists across reloads; keyboard
  access to primary actions.

## Manual test checklist

Use two physical devices over HTTPS.

1. Laptop: drop a folder with nested subfolders. Phone: scan the QR with the system camera.
2. Phone: confirm the preview shows the right count and size; accept. Laptop: approve.
3. Confirm the route indicator (same Wi-Fi should show "Direct, on your local network").
4. Pause and resume from the phone; cancel a second batch from the laptop.
5. Turn Wi-Fi off on the phone mid-transfer for 5–10 s, then on again: the transfer should resume, not restart.
6. Repeat with the phone on mobile data (needs STUN; behind CGNAT usually needs TURN).
7. Receive a 2 GB+ file on Chrome desktop (OPFS) and save with "Save to a folder".
8. Try a wrong pairing code 11 times: the 11th attempt is rate limited.
9. Check dark mode, large text (browser zoom 200 %) and a screen reader on the approval prompt.
