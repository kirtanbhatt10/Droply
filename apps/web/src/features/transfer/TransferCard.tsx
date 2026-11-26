import { formatBytes, formatDuration, formatRate } from '@droply/shared';
import { isTransferActive, type TransferSnapshot } from '@droply/transfer-engine';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { FileRow } from './FileRow';

interface TransferCardProps {
  transfer: TransferSnapshot;
  peerLabel: string;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
  /** Per-file actions (download / preview) for received files. */
  fileActions?: (file: TransferSnapshot['files'][number]) => ReactNode;
  footer?: ReactNode;
}

function headline(t: TransferSnapshot, peer: string): string {
  const to = t.direction === 'send' ? `to ${peer}` : `from ${peer}`;
  switch (t.status) {
    case 'collecting':
    case 'offered':
      return `Files offered ${to}`;
    case 'awaiting-accept':
      return `Waiting for ${peer} to accept`;
    case 'transferring':
      return t.direction === 'send' ? `Sending ${to}` : `Receiving ${to}`;
    case 'paused':
      return t.pausedBy === 'remote' ? `Paused by ${peer}` : 'Paused';
    case 'interrupted':
      return 'Connection lost, reconnecting';
    case 'completed':
      return t.failedFiles > 0
        ? `Finished with ${t.failedFiles} failed file(s)`
        : t.direction === 'send'
          ? `Sent ${to}`
          : `Received ${to}`;
    case 'cancelled':
      return 'Transfer cancelled';
    case 'rejected':
      return t.direction === 'send' ? `${peer} declined` : 'You declined these files';
    case 'failed':
      return 'Transfer failed';
  }
}

function details(t: TransferSnapshot): string[] {
  const parts = [`${formatBytes(t.transferredBytes)} of ${formatBytes(t.totalBytes)}`];
  if (t.status === 'transferring' && t.bytesPerSecond > 0) parts.push(formatRate(t.bytesPerSecond));
  if (t.status === 'transferring' && t.etaSeconds !== null)
    parts.push(`about ${formatDuration(t.etaSeconds)} left`);
  if (t.startedAt) {
    parts.push(
      `started ${new Date(t.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    );
  }
  if (t.status === 'completed' && t.startedAt && t.completedAt) {
    parts.push(`took ${formatDuration((t.completedAt - t.startedAt) / 1000)}`);
  }
  return parts;
}

/** Live view of one batch: real byte-based progress, speed, ETA and controls. */
export function TransferCard({
  transfer: t,
  peerLabel,
  onPause,
  onResume,
  onCancel,
  onRetry,
  fileActions,
  footer,
}: TransferCardProps) {
  const active = isTransferActive(t.status);
  const tone =
    t.status === 'failed' || t.failedFiles > 0
      ? 'bad'
      : t.status === 'completed'
        ? 'ok'
        : t.status === 'paused' || t.status === 'interrupted'
          ? 'wait'
          : 'accent';
  const canPause = t.status === 'transferring';
  const canResume = t.status === 'paused' && t.pausedBy === 'local';

  return (
    <article
      className="rounded-3xl border border-line bg-surface p-5 sm:p-6"
      data-testid="transfer-card"
      data-status={t.status}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold">{headline(t, peerLabel)}</h3>
          <p className="num text-sm text-muted">{details(t).join(', ')}</p>
        </div>
        <div className="flex gap-2">
          {canPause && onPause && (
            <Button size="sm" icon={<Pause className="size-4" />} onClick={onPause}>
              Pause
            </Button>
          )}
          {canResume && onResume && (
            <Button size="sm" icon={<Play className="size-4" />} onClick={onResume}>
              Resume
            </Button>
          )}
          {active && t.status !== 'offered' && onCancel && (
            <Button size="sm" variant="danger" icon={<X className="size-4" />} onClick={onCancel}>
              Cancel
            </Button>
          )}
          {t.status === 'completed' && t.failedFiles > 0 && onRetry && (
            <Button size="sm" icon={<RotateCcw className="size-4" />} onClick={onRetry}>
              Send failed files again
            </Button>
          )}
        </div>
      </header>

      <ProgressBar
        value={t.transferredBytes}
        max={t.totalBytes}
        label="Overall progress"
        tone={tone}
        className="mt-4"
      />
      {t.error && <p className="mt-3 text-sm text-bad">{t.error}</p>}

      <ul className="mt-3 divide-y divide-line" aria-label="Files">
        {t.files.map((f) => (
          <FileRow key={f.id} file={f} actions={fileActions?.(f)} />
        ))}
      </ul>
      {footer}
    </article>
  );
}
