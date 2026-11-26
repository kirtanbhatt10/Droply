import { formatBytes, previewKindFor } from '@droply/shared';
import { X } from 'lucide-react';
import { useSelection } from '../../stores/selection';
import { useObjectUrl } from '../../hooks/useObjectUrl';
import { FileGlyph } from '../../components/FileGlyph';
import { totalSize, type SelectedFile } from './collect';

const MAX_VISIBLE = 60;

function Thumb({ entry }: { entry: SelectedFile }) {
  // Local files only: thumbnails for small images the user picked themselves.
  const isImage =
    previewKindFor(entry.file.name, entry.file.type) === 'image' &&
    entry.file.size < 15 * 1024 * 1024;
  const url = useObjectUrl(isImage ? entry.file : null);
  if (url)
    return (
      <img
        src={url}
        alt=""
        className="size-10 rounded-lg object-cover"
        loading="lazy"
        decoding="async"
      />
    );
  return (
    <span className="grid size-10 place-items-center rounded-lg bg-sunken">
      <FileGlyph name={entry.file.name} mime={entry.file.type} />
    </span>
  );
}

export function SelectedFileList() {
  const { files, remove, clear } = useSelection();
  if (files.length === 0) return null;
  const visible = files.slice(0, MAX_VISIBLE);

  return (
    <div className="border-t border-line pt-4">
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <p className="num font-medium" data-testid="selection-summary">
          {files.length} {files.length === 1 ? 'file' : 'files'}, {formatBytes(totalSize(files))}
        </p>
        <button
          type="button"
          onClick={clear}
          className="text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
        >
          Clear all
        </button>
      </div>
      <ul className="-mx-2 max-h-72 overflow-y-auto overscroll-contain">
        {visible.map((entry) => (
          <li
            key={entry.id}
            className="group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-sunken/60"
          >
            <Thumb entry={entry} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium" title={entry.path}>
                {entry.file.name}
              </p>
              <p className="num truncate text-sm text-muted">
                {formatBytes(entry.file.size)}
                {entry.path !== entry.file.name && (
                  <span> in {entry.path.slice(0, entry.path.lastIndexOf('/'))}</span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => remove(entry.id)}
              aria-label={`Remove ${entry.file.name}`}
              className="rounded-full p-2 text-muted hover:bg-surface hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      {files.length > MAX_VISIBLE && (
        <p className="mt-2 text-sm text-muted">and {files.length - MAX_VISIBLE} more</p>
      )}
    </div>
  );
}
