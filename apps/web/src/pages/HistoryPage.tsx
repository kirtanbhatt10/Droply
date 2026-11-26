import { formatBytes } from '@droply/shared';
import { ArrowDownLeft, ArrowUpRight, Download, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/ui/Button';
import { clearHistory, historyToCsv, listHistory, type HistoryEntry } from '../services/history';
import { useSettings } from '../stores/settings';
import { downloadBlob } from '../utils/download';

const STATUS: Record<HistoryEntry['status'], string> = {
  completed: 'Verified',
  failed: 'Failed',
  cancelled: 'Cancelled',
  rejected: 'Declined',
};

export function HistoryPage() {
  const enabled = useSettings((s) => s.historyEnabled);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    void listHistory().then(setEntries);
  }, []);

  return (
    <div className="mx-auto max-w-3xl pt-6 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="display text-[clamp(2.8rem,9vw,4.25rem)]">History</h1>
        {entries && entries.length > 0 && (
          <div className="flex gap-2">
            <Button
              size="sm"
              icon={<Download className="size-4" />}
              onClick={() => downloadBlob(new Blob([historyToCsv(entries)]), 'droply-history.csv')}
            >
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="danger"
              icon={<Trash2 className="size-4" />}
              onClick={async () => {
                await clearHistory();
                setEntries([]);
              }}
            >
              Clear
            </Button>
          </div>
        )}
      </div>
      <p className="mt-3 text-muted">
        {enabled
          ? 'Kept in this browser only. Contents of files are never stored.'
          : 'History is turned off.'}{' '}
        <Link to="/settings" className="font-medium text-ink underline underline-offset-4">
          Change in Settings
        </Link>
      </p>

      {entries === null ? (
        <p className="mt-10 text-muted" role="status">
          Loading…
        </p>
      ) : entries.length === 0 ? (
        <p className="mt-10 text-muted">
          Nothing yet. Files you send or receive will be listed here.
        </p>
      ) : (
        <ul className="mt-8 divide-y divide-line border-y border-line">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-3">
              {e.direction === 'sent' ? (
                <ArrowUpRight aria-label="Sent" className="size-5 shrink-0 text-muted" />
              ) : (
                <ArrowDownLeft aria-label="Received" className="size-5 shrink-0 text-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{e.name}</p>
                <p className="num text-sm text-muted">
                  {formatBytes(e.size)}, {e.direction === 'sent' ? 'to' : 'from'} {e.peerLabel},{' '}
                  {new Date(e.date).toLocaleString()}
                </p>
              </div>
              <span
                className={`text-sm font-medium ${e.status === 'completed' ? 'text-ok' : e.status === 'failed' ? 'text-bad' : 'text-muted'}`}
              >
                {STATUS[e.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
