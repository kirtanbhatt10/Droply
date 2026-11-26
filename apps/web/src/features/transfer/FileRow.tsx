import { formatBytes } from '@droply/shared';
import type { FileProgress } from '@droply/transfer-engine';
import { CircleCheck, CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import { FileGlyph } from '../../components/FileGlyph';
import { ProgressBar } from '../../components/ui/ProgressBar';

const STATUS_TEXT: Record<FileProgress['status'], string> = {
  queued: 'Waiting',
  transferring: '',
  verifying: 'Checking integrity',
  verified: 'Verified',
  failed: 'Failed verification',
  cancelled: 'Not transferred',
};

export function FileRow({ file, actions }: { file: FileProgress; actions?: ReactNode }) {
  const done = file.status === 'verified';
  const failed = file.status === 'failed';
  return (
    <li className="flex items-center gap-3 py-2.5" data-testid="file-row" data-status={file.status}>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sunken">
        {done ? (
          <CircleCheck aria-hidden="true" className="size-5 text-ok" />
        ) : failed ? (
          <CircleX aria-hidden="true" className="size-5 text-bad" />
        ) : (
          <FileGlyph name={file.name} mime={file.mime} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate font-medium" title={file.path}>
            {file.path}
          </p>
          <p className="num shrink-0 text-sm text-muted">
            {file.status === 'transferring'
              ? `${formatBytes(file.bytes)} of ${formatBytes(file.size)}`
              : formatBytes(file.size)}
          </p>
        </div>
        {file.status === 'transferring' || file.status === 'verifying' ? (
          <ProgressBar
            value={file.bytes}
            max={file.size}
            label={`${file.name} progress`}
            size="sm"
            className="mt-1.5"
          />
        ) : (
          <p className={`text-sm ${failed ? 'text-bad' : done ? 'text-ok' : 'text-muted'}`}>
            {STATUS_TEXT[file.status]}
          </p>
        )}
      </div>
      {actions}
    </li>
  );
}
