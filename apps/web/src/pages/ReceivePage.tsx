import { formatBytes, formatCountdown } from '@droply/shared';
import { isTransferActive } from '@droply/transfer-engine';
import { Check, HardDrive, Laptop, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { Button } from '../components/ui/Button';
import { FileActions, SaveAll } from '../features/transfer/ReceivedActions';
import { TransferCard } from '../features/transfer/TransferCard';
import { useNow } from '../hooks/useNow';
import { receiverSession } from '../services/receiver-session';
import { useReceiver } from '../stores/receiver';
import { supportsWebRtc } from '../utils/support';

function readToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('k');
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function Centered({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md pt-10 sm:pt-16">
      <h1 className="display text-[clamp(2.6rem,10vw,4rem)]">{title}</h1>
      <div className="mt-5 flex flex-col gap-4 text-muted">{children}</div>
    </div>
  );
}

/** The receiver's journey: room preview → accept → approval → transfer → downloads. */
export function ReceivePage() {
  const { roomId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const state = useReceiver();
  const now = useNow(1000);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = readToken(location.hash);
    if (token) {
      // Drop the secret from the address bar so it doesn't linger in screenshots or shares.
      window.history.replaceState(window.history.state, '', location.pathname);
      void receiverSession.preview({ roomId, joinToken: token });
      return;
    }
    const s = useReceiver.getState();
    if (!(location.state as { previewed?: boolean } | null)?.previewed || s.roomId !== roomId) {
      useReceiver.setState({
        phase: 'error',
        error: 'This link is incomplete. Scan the QR code again or type the code.',
      });
    }
  }, [roomId, location]);

  const busy = state.transfers.some((t) => isTransferActive(t.status) && t.status !== 'offered');
  useEffect(() => {
    if (!busy) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [busy]);

  if (!supportsWebRtc()) {
    return (
      <Centered title="This browser can’t receive">
        <p>
          Direct device-to-device connections (WebRTC) aren’t available here. Open the link in a
          current browser.
        </p>
      </Centered>
    );
  }

  const { phase, preview } = state;
  const sender = state.senderLabel || preview?.senderLabel || 'The sender';

  if (phase === 'idle' || phase === 'previewing') {
    return (
      <p className="pt-16 text-center text-muted" role="status">
        Opening the room…
      </p>
    );
  }

  if (phase === 'error') {
    return (
      <Centered title="Can’t open this room">
        <p role="alert">{state.error}</p>
        <div>
          <Button variant="primary" onClick={() => navigate('/join')}>
            Enter a code
          </Button>
        </div>
      </Centered>
    );
  }

  if (phase === 'preview' && preview) {
    return (
      <div className="mx-auto max-w-lg pt-6 sm:pt-12">
        <p className="flex items-center gap-2 text-muted">
          <Laptop aria-hidden="true" className="size-5" /> {sender} wants to send you
        </p>
        <h1 className="display mt-3 text-[clamp(2.8rem,11vw,4.5rem)]">
          {preview.fileCount} {preview.fileCount === 1 ? 'file' : 'files'}
        </h1>
        <p className="num mt-3 text-xl font-medium">
          {preview.label ? `${preview.label}, ` : ''}
          {formatBytes(preview.totalSize)}
        </p>
        <p className="num mt-2 text-sm text-muted">
          Room closes in {formatCountdown(preview.expiresAt - now)}
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button
            variant="primary"
            size="lg"
            icon={<Check className="size-5" />}
            onClick={() => void receiverSession.join()}
            data-testid="accept-join"
          >
            Accept and connect
          </Button>
          <Button
            size="lg"
            icon={<X className="size-5" />}
            onClick={() => {
              receiverSession.decline();
              navigate('/');
            }}
          >
            Decline
          </Button>
        </div>
        <p className="mt-6 max-w-md text-sm text-muted">
          Accepting asks {sender} to approve this device. Files then come straight from that device
          to this one, encrypted, and are checked for integrity when they arrive.
        </p>
      </div>
    );
  }

  if (phase === 'joining' || phase === 'pending') {
    return (
      <Centered title="Waiting for approval">
        <p role="status">Check {sender}: it’s asking whether to send files to this device.</p>
        <div>
          <Button
            onClick={() => {
              receiverSession.leave();
              navigate('/');
            }}
          >
            Cancel
          </Button>
        </div>
      </Centered>
    );
  }

  if (phase === 'ended' && state.transfers.length === 0) {
    const text =
      state.endedReason === 'rejected'
        ? `${sender} declined this device.`
        : state.endedReason === 'expired'
          ? 'The room expired before anything was sent.'
          : state.endedReason === 'left'
            ? 'You declined the files.'
            : 'The sender closed the room.';
    return (
      <Centered title="No files this time">
        <p>{text}</p>
        <div>
          <Button variant="primary" onClick={() => navigate('/join')}>
            Receive with another code
          </Button>
        </div>
      </Centered>
    );
  }

  // connecting / connected / ended-with-results
  const offer = state.offer;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 pt-4 sm:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">From {sender}</h1>
          <ConnectionStatus link={state.link} route={state.route} />
        </div>
        <div className="flex gap-2">
          {state.link === 'failed' && (
            <Button
              size="sm"
              icon={<RotateCcw className="size-4" />}
              onClick={() => receiverSession.retryConnection()}
            >
              Try again
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              receiverSession.leave();
              navigate('/');
            }}
          >
            Leave
          </Button>
        </div>
      </div>

      {!state.ownerOnline && phase !== 'ended' && (
        <p role="status" className="rounded-2xl bg-surface p-3 text-sm text-wait ring-1 ring-line">
          The sender lost contact with the server. A connected transfer can still finish.
        </p>
      )}
      {state.storage === 'memory' &&
        state.transfers.some((t) => t.totalBytes > 512 * 1024 * 1024) && (
          <p className="flex items-start gap-2 text-sm text-muted">
            <HardDrive aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            This browser keeps received files in memory until you save them. Very large batches may
            not fit.
          </p>
        )}

      {offer && (
        <div
          role="alertdialog"
          aria-labelledby="offer-title"
          className="rounded-3xl border-2 border-accent bg-accent-soft/60 p-5"
        >
          <p id="offer-title" className="font-semibold">
            {sender} wants to send {offer.files.length} more{' '}
            {offer.files.length === 1 ? 'file' : 'files'} ({formatBytes(offer.totalBytes)})
          </p>
          <ul className="mt-2 max-h-40 overflow-y-auto text-sm text-muted">
            {offer.files.slice(0, 20).map((f) => (
              <li key={f.id} className="truncate">
                {f.path}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            <Button variant="primary" onClick={() => receiverSession.acceptOffer()}>
              Accept
            </Button>
            <Button onClick={() => receiverSession.rejectOffer()}>Decline</Button>
          </div>
        </div>
      )}

      {state.transfers.length === 0 && !offer && (
        <p className="text-muted" role="status">
          {state.link === 'connected'
            ? 'Connected. Waiting for the files…'
            : 'Connecting directly to the sender…'}
        </p>
      )}

      {state.transfers
        .filter((t) => t.status !== 'offered' && t.status !== 'collecting')
        .slice()
        .reverse()
        .map((t) => (
          <TransferCard
            key={t.transferId}
            transfer={t}
            peerLabel={sender}
            onPause={() => receiverSession.pause(t.transferId)}
            onResume={() => receiverSession.resume(t.transferId)}
            onCancel={() => receiverSession.cancel(t.transferId)}
            fileActions={(f) => <FileActions file={f} />}
            footer={t.status === 'completed' ? <SaveAll transfer={t} /> : null}
          />
        ))}

      {phase === 'ended' && (
        <p className="text-sm text-muted">
          The room is closed. Save your files before leaving this page — they are not stored
          anywhere else.{' '}
          <Link to="/" className="font-medium text-ink underline underline-offset-4">
            Send something yourself
          </Link>
        </p>
      )}
    </div>
  );
}
