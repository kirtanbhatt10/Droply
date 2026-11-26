import type { ReactNode } from 'react';

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-7">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 flex max-w-prose flex-col gap-3 text-muted [&_strong]:font-semibold [&_strong]:text-ink">
        {children}
      </div>
    </section>
  );
}

/** How Droply works and the honest limits of its privacy model. */
export function AboutPage() {
  return (
    <article className="mx-auto max-w-3xl pt-6 sm:pt-10">
      <h1 className="display text-[clamp(2.8rem,9vw,4.25rem)]">How Droply works</h1>
      <p className="mt-4 max-w-prose text-lg text-muted">
        Droply connects two browsers directly with WebRTC. A small signaling server introduces them;
        the files themselves travel over the connection between your devices.
      </p>

      <ol className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          [
            'You drop files',
            'The sending device opens a temporary room and shows a QR code and an 8-character code.',
          ],
          [
            'The other device asks to join',
            'It sees what is on offer and accepts. You then approve it on the sending device.',
          ],
          [
            'Files flow device to device',
            'Over an encrypted WebRTC data channel, in chunks, each file checked with SHA-256.',
          ],
        ].map(([title, text], i) => (
          <li key={title} className="rounded-3xl border border-line bg-surface p-5">
            <span className="num text-sm font-semibold text-accent">Step {i + 1}</span>
            <p className="mt-1 font-semibold">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      <div className="mt-6">
        <Block title="What the server can see">
          <p>
            To introduce your devices, the signaling server handles: a random room ID, the room’s
            access secrets, the number of files and their total size, the device names you choose, a
            coarse device type (for example “Safari on iPhone”), your IP address, and the WebRTC
            connection descriptions (SDP and ICE candidates), which contain network addresses.
          </p>
          <p>
            Rooms live in memory only and are deleted when they expire or close. Secrets and
            connection descriptions are never written to logs.
          </p>
        </Block>

        <Block title="What the server cannot see">
          <p>
            <strong>
              File contents, file names and folder structure never pass through the signaling
              server.
            </strong>{' '}
            They are sent only over the WebRTC data channel. There is no upload endpoint and no file
            storage.
          </p>
        </Block>

        <Block title="How transfers are encrypted">
          <p>
            WebRTC encrypts every data channel with DTLS, negotiated directly between the two
            browsers. Droply does not add a second, application-level encryption layer, so it does
            not claim end-to-end encryption beyond what WebRTC provides.
          </p>
          <p>
            The connection keys are fingerprinted in the descriptions that the signaling server
            relays. A malicious or compromised signaling server could therefore try to place itself
            in the middle. Approving only devices you recognise, and serving Droply over HTTPS from
            a server you trust, limits this risk.
          </p>
        </Block>

        <Block title="Direct, local or relayed">
          <p>
            Most of the time the devices connect directly. On the same Wi-Fi they usually connect
            over the local network. Some networks (strict corporate firewalls, carrier-grade NAT)
            block direct connections; then a TURN relay server can forward the encrypted traffic.
            The relay cannot read it, but it does see that the transfer happens and how much data is
            sent.
          </p>
          <p>
            After connecting, Droply shows the route it actually observed. It never promises a
            direct or local connection in advance. Local-network mode (in Settings) turns off STUN
            and TURN entirely.
          </p>
        </Block>

        <Block title="Integrity">
          <p>
            Each file is hashed with SHA-256 while it is sent and again while it is received. If the
            hashes differ the file is discarded and marked as failed, and the sender can send it
            again. Chunks must arrive in order and with the declared sizes; anything else stops the
            transfer.
          </p>
        </Block>

        <Block title="Data retention">
          <p>
            Received files stay in this browser tab (in memory, or in the browser’s private storage
            for large files) until you save them or leave. History, if enabled, keeps only names,
            sizes, dates and outcomes in this browser. Droply has no accounts, analytics, trackers
            or advertising.
          </p>
        </Block>

        <Block title="Known limits">
          <p>
            Both devices must stay on the page during the transfer. Very large files depend on the
            receiving browser’s storage; browsers without the Origin Private File System keep files
            in memory. Without a TURN server some network combinations cannot connect at all.
          </p>
        </Block>
      </div>
    </article>
  );
}
