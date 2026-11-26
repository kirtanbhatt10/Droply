# Privacy

Droply is designed so that the server learns as little as possible and keeps it as briefly as possible.

## What the signaling server can see

While a room exists, the server holds in memory:

- the room id, its owner, join and peer secrets, and its pairing code;
- the number of files and their total size (shown to the receiver on the preview screen);
- an optional room label (the file name, when exactly one file is shared);
- the device names that sender and receivers choose, and a coarse device type derived from the User-Agent
  (e.g. "Safari on iPhone");
- client IP addresses (for rate limiting);
- WebRTC session descriptions and ICE candidates while relaying them. These contain network addresses (local
  addresses may appear as mDNS `.local` names, depending on the browser).

## What the server cannot see

- **File contents.** They are sent only over the DataChannel.
- **File names and folder structure** (beyond the optional single-file label above). The full manifest is sent
  only over the DataChannel.
- **Transfer progress or outcomes**, except the coarse room state the sender reports (connected, transferring,
  completed).

## How transfers are encrypted

All DataChannel traffic is encrypted and integrity-protected by DTLS, negotiated between the two browsers.
Droply does **not** add a second, application-level encryption layer, and does not claim end-to-end encryption
beyond what WebRTC provides. See [security.md](security.md#limits-of-the-model) for what that means if the
signaling server itself is malicious.

## Direct, LAN and relayed connections

- **Direct LAN:** both devices on the same network, using local (host) candidates.
- **Direct:** peer-to-peer across the internet after NAT traversal (STUN).
- **Relayed:** via a TURN server when no direct path exists. The data stays DTLS-encrypted, but the relay sees
  both parties' addresses, timing and traffic volume.

Droply shows which route was used **after** the connection is established, from WebRTC statistics; it never
promises one in advance. **Local-network mode** (Settings) disables STUN and TURN entirely, so no third-party
server learns your addresses and connections only succeed when both devices share a network.

Using a public STUN server (such as the example in `.env.example`) reveals client IP addresses to that STUN
operator. Self-host STUN/TURN if this matters to you.

## Data retention

| Data                        | Where                                  | How long                                                                                                            |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Rooms and credentials       | Server memory                          | Until expiry (default 15 min), closure, or process restart                                                          |
| Files                       | Never on the server                    | —                                                                                                                   |
| Received files              | Receiving browser tab (memory or OPFS) | Until saved / the tab is left; OPFS leftovers are cleared on the next receive                                       |
| Transfer history (optional) | Browser IndexedDB                      | Until cleared; max 2 000 entries; names, sizes, dates, outcomes only                                                |
| Settings                    | Browser localStorage                   | Until reset                                                                                                         |
| Server logs                 | Container stdout                       | Your log retention; contains no secrets, SDP, ICE candidates, file names; room ids and IPs only as truncated hashes |

## What Droply does not do

No accounts. No analytics, telemetry, trackers or advertising. No third-party scripts, fonts or CDNs. No cloud
storage. The service worker caches only the app's own static files.
