import { Smartphone } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { PeerView } from '../../stores/sender';

interface PeerRequestProps {
  peer: PeerView;
  onDecide: (approve: boolean) => void;
}

/** A receiver asking to join. Nothing is sent until the sender approves. */
export function PeerRequest({ peer, onDecide }: PeerRequestProps) {
  return (
    <div
      role="alertdialog"
      aria-labelledby={`req-${peer.peerId}`}
      className="rounded-3xl border-2 border-accent bg-accent-soft/60 p-5"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface">
          <Smartphone aria-hidden="true" className="size-5 text-accent" />
        </span>
        <div className="min-w-0">
          <p id={`req-${peer.peerId}`} className="font-semibold">
            {peer.label} wants to receive your files
          </p>
          <p className="text-sm text-muted">
            {peer.deviceHint}. Only approve a device you recognise.
          </p>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Button variant="primary" onClick={() => onDecide(true)}>
          Approve and send
        </Button>
        <Button onClick={() => onDecide(false)}>Decline</Button>
      </div>
    </div>
  );
}
