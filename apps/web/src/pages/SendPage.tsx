import { formatBytes, formatPairingCode } from '@droply/shared';
import { isTransferActive } from '@droply/transfer-engine';
import { RotateCcw, Send, UserX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { Button } from '../components/ui/Button';
import { Dropzone } from '../features/files/Dropzone';
import { SelectedFileList } from '../features/files/SelectedFileList';
import { PeerRequest } from '../features/room/PeerRequest';
import { RoomPanel } from '../features/room/RoomPanel';
import { TransferCard } from '../features/transfer/TransferCard';
import { senderSession } from '../services/sender-session';
import { useSelection } from '../stores/selection';
import { useSender, type PeerView } from '../stores/sender';

function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);
}

function PeerSection({ peer }: { peer: PeerView }) {
  if (peer.status === 'pending') {
    return (
      <PeerRequest
        peer={peer}
        onDecide={(approve) => void senderSession.decide(peer.peerId, approve)}
      />
    );
  }
  return (
    <section aria-label={`Transfers with ${peer.label}`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{peer.label}</h2>
          <ConnectionStatus link={peer.link} route={peer.route} />
        </div>
        <div className="flex gap-2">
          {peer.link === 'failed' && (
            <Button
              size="sm"
              icon={<RotateCcw className="size-4" />}
              onClick={() => senderSession.retryConnection(peer.peerId)}
            >
              Try again
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={<UserX className="size-4" />}
            onClick={() => void senderSession.kick(peer.peerId)}
          >
            Disconnect
          </Button>
        </div>
      </div>
      {peer.link !== 'connected' && peer.transfers.length === 0 && (
        <p className="text-sm text-muted">
          Setting up a direct connection. On very restrictive networks this can fail without a TURN
          relay.
        </p>
      )}
      {peer.transfers
        .slice()
        .reverse()
        .map((t) => (
          <TransferCard
            key={t.transferId}
            transfer={t}
            peerLabel={peer.label}
            onPause={() => senderSession.pause(peer.peerId, t.transferId)}
            onResume={() => senderSession.resume(peer.peerId, t.transferId)}
            onCancel={() => senderSession.cancel(peer.peerId, t.transferId)}
            onRetry={() => senderSession.retry(peer.peerId, t.transferId)}
          />
        ))}
    </section>
  );
}

export function SendPage() {
  const navigate = useNavigate();
  const files = useSelection((s) => s.files);
  const clearSelection = useSelection((s) => s.clear);
  const state = useSender();
  const started = useRef(false);
  const [addingBatch, setAddingBatch] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (useSender.getState().phase === 'open') return; // returning to an open room
    if (useSelection.getState().files.length === 0) {
      navigate('/', { replace: true });
      return;
    }
    void senderSession.open(useSelection.getState().files);
  }, [navigate]);

  const peers = state.peerOrder.map((id) => state.peers[id]!).filter(Boolean);
  const approved = peers.filter((p) => p.status === 'approved');
  const busy = approved.some((p) => p.transfers.some((t) => isTransferActive(t.status)));
  const allDone = approved.length > 0 && !busy && approved.some((p) => p.transfers.length > 0);
  useLeaveWarning(busy);

  const room = state.room;
  const showQr = room && state.phase === 'open' && (room.allowGroup || approved.length === 0);

  if (state.phase === 'creating' || state.phase === 'idle') {
    return (
      <p className="pt-16 text-center text-muted" role="status">
        Creating a private room…
      </p>
    );
  }

  if (state.phase === 'error') {
    return (
      <div className="mx-auto max-w-md pt-16" role="alert">
        <h1 className="text-3xl font-bold tracking-tight">Couldn’t create a room</h1>
        <p className="mt-2 text-muted">{state.error}</p>
        <div className="mt-6 flex gap-2">
          <Button variant="primary" onClick={() => void senderSession.open(files)}>
            Try again
          </Button>
          <Button onClick={() => navigate('/')}>Back</Button>
        </div>
      </div>
    );
  }

  const endedWithResults = state.phase === 'ended' && approved.some((p) => p.transfers.length > 0);

  return (
    <div className="grid items-start gap-10 pt-4 lg:grid-cols-[minmax(0,26rem)_1fr] lg:gap-14 lg:pt-8">
      <aside className="lg:sticky lg:top-8">
        {state.phase === 'ended' ? (
          <div className="rounded-3xl border border-line bg-surface p-6">
            <h1 className="text-2xl font-bold tracking-tight">
              {state.endedReason === 'expired' ? 'This room expired' : 'This room is closed'}
            </h1>
            <p className="mt-2 text-muted">
              Nobody new can join. {endedWithResults ? 'Your transfer results are below.' : ''}
            </p>
            <Button
              className="mt-5"
              variant="primary"
              onClick={() => void senderSession.open(files)}
              disabled={files.length === 0}
            >
              Open a new room
            </Button>
          </div>
        ) : showQr && room && state.shareLink ? (
          <RoomPanel
            link={state.shareLink}
            pairingCode={room.pairingCode}
            expiresAt={room.expiresAt}
            onRegenerate={() => void senderSession.open(useSelection.getState().files)}
            onClose={() => {
              senderSession.close();
              navigate('/');
            }}
          />
        ) : (
          room && (
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="text-sm text-muted">Room code</p>
              <p className="num text-3xl font-bold tracking-[0.08em]">
                {formatPairingCode(room.pairingCode)}
              </p>
              <p className="mt-2 text-sm text-muted">
                This room accepts one device, and it is connected.
              </p>
              <Button
                className="mt-4 -ml-3"
                size="sm"
                variant="ghost"
                onClick={() => {
                  senderSession.close();
                  navigate('/');
                }}
              >
                Close room
              </Button>
            </div>
          )
        )}
        {state.signaling === 'offline' && state.phase === 'open' && (
          <p
            role="status"
            className="mt-4 rounded-2xl bg-surface p-3 text-sm text-wait ring-1 ring-line"
          >
            Lost contact with the Droply server. Transfers already connected keep going;
            reconnecting…
          </p>
        )}
      </aside>

      <div className="flex flex-col gap-8">
        {peers.length === 0 && state.phase === 'open' && (
          <div>
            <h1 className="display text-[clamp(2.6rem,6vw,4.25rem)]">Waiting for a device</h1>
            <p className="mt-4 max-w-md text-muted">
              {files.length} {files.length === 1 ? 'file' : 'files'},{' '}
              {formatBytes(files.reduce((n, f) => n + f.file.size, 0))}, ready to go. You’ll be
              asked to approve the device before anything is sent.
            </p>
            <ul className="mt-6 max-w-md space-y-1 text-sm text-muted">
              {files.slice(0, 5).map((f) => (
                <li key={f.id} className="truncate">
                  {f.path}
                </li>
              ))}
              {files.length > 5 && <li>and {files.length - 5} more</li>}
            </ul>
          </div>
        )}

        {peers.map((peer) => (
          <PeerSection key={peer.peerId} peer={peer} />
        ))}

        {allDone && state.phase === 'open' && (
          <section aria-label="Send another batch" className="flex flex-col gap-3">
            {!addingBatch ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  icon={<Send className="size-4" />}
                  onClick={() => {
                    clearSelection();
                    setAddingBatch(true);
                  }}
                >
                  Share another batch
                </Button>
                <Button
                  onClick={() => {
                    senderSession.close();
                    clearSelection();
                    navigate('/');
                  }}
                >
                  Done
                </Button>
              </div>
            ) : (
              <>
                <Dropzone compact>
                  <SelectedFileList />
                </Dropzone>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    disabled={files.length === 0}
                    onClick={() => {
                      senderSession.sendMore(useSelection.getState().files);
                      setAddingBatch(false);
                    }}
                  >
                    Send {files.length || ''} {files.length === 1 ? 'file' : 'files'}
                  </Button>
                  <Button variant="ghost" onClick={() => setAddingBatch(false)}>
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </section>
        )}

        {state.phase === 'ended' && !endedWithResults && (
          <p className="text-muted">
            <Link to="/" className="font-medium text-ink underline underline-offset-4">
              Start over
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
