import { formatBytes } from '@droply/shared';
import { TERMINAL_TRANSFER_STATUSES, type TransferSnapshot } from '@droply/transfer-engine';
import { useSettings } from '../stores/settings';
import { addHistory, type HistoryEntry } from './history';
import { notify } from './notifications';

/**
 * Side effects that run once per transfer when it starts or reaches a final
 * state: toasts, optional system notifications and optional local history.
 */
export class TransferEvents {
  private started = new Set<string>();
  private finished = new Set<string>();

  handle(snapshot: TransferSnapshot, peerLabel: string): void {
    const id = snapshot.transferId;
    if (snapshot.status === 'transferring' && !this.started.has(id)) {
      this.started.add(id);
      const verb = snapshot.direction === 'send' ? 'Sending to' : 'Receiving from';
      // The transfer card already shows this on screen; only notify a backgrounded tab.
      notify(
        'info',
        `${verb} ${peerLabel}`,
        `${snapshot.files.length} file(s), ${formatBytes(snapshot.totalBytes)}`,
        {
          toast: false,
        },
      );
    }
    if (!TERMINAL_TRANSFER_STATUSES.has(snapshot.status) || this.finished.has(id)) return;
    this.finished.add(id);

    if (snapshot.status === 'completed' && snapshot.failedFiles === 0) {
      notify(
        'success',
        snapshot.direction === 'send' ? `Sent to ${peerLabel}` : `Received from ${peerLabel}`,
        `${snapshot.verifiedFiles} file(s) verified with SHA-256`,
      );
    } else if (snapshot.status === 'completed') {
      notify(
        'error',
        'Some files failed verification',
        `${snapshot.failedFiles} file(s) can be sent again.`,
      );
    } else if (snapshot.status === 'failed') {
      notify('error', 'Transfer failed', snapshot.error ?? undefined);
    } else if (snapshot.status === 'cancelled') {
      notify('info', 'Transfer cancelled');
    } else if (snapshot.status === 'rejected') {
      notify(
        'info',
        snapshot.direction === 'send' ? `${peerLabel} declined the files` : 'Files declined',
      );
    }

    if (!useSettings.getState().historyEnabled) return;
    const entries: HistoryEntry[] = snapshot.files.map((f) => ({
      id: `${id}:${f.id}`,
      name: f.path,
      size: f.size,
      date: snapshot.completedAt ?? Date.now(),
      direction: snapshot.direction === 'send' ? 'sent' : 'received',
      status:
        f.status === 'verified'
          ? 'completed'
          : snapshot.status === 'rejected'
            ? 'rejected'
            : snapshot.status === 'cancelled'
              ? 'cancelled'
              : 'failed',
      peerLabel,
    }));
    void addHistory(entries);
  }
}
