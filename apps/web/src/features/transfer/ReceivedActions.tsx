import { previewKindFor } from '@droply/shared';
import type { FileProgress, TransferSnapshot } from '@droply/transfer-engine';
import { Download, Eye, FolderDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { toast } from '../../stores/toasts';
import { canOpenInTab, downloadBlob, openInTab, saveToDirectory } from '../../utils/download';
import { supportsDirectorySave } from '../../utils/support';
import { canZip, createZip } from '../../utils/zip';
import { PreviewDialog } from './PreviewDialog';

/** Per-file actions for a verified received file. */
export function FileActions({ file }: { file: FileProgress }) {
  const [previewing, setPreviewing] = useState(false);
  if (file.status !== 'verified' || !file.blob) return null;
  const kind = previewKindFor(file.name, file.mime);
  const inline = kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text';
  const canOpen = inline || (kind === 'pdf' && canOpenInTab(file.name, file.mime));

  return (
    <div className="flex shrink-0 gap-1">
      {canOpen && (
        <button
          type="button"
          className="rounded-full p-2 text-muted hover:bg-sunken hover:text-ink"
          aria-label={`Preview ${file.name}`}
          onClick={() =>
            inline ? setPreviewing(true) : openInTab(file.blob!, file.name, file.mime)
          }
        >
          <Eye className="size-4.5" />
        </button>
      )}
      <button
        type="button"
        className="rounded-full p-2 text-muted hover:bg-sunken hover:text-ink"
        aria-label={`Download ${file.name}`}
        onClick={() => downloadBlob(file.blob!, file.name)}
      >
        <Download className="size-4.5" />
      </button>
      {previewing && <PreviewDialog file={file} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

/** "Save everything" for a completed batch, preserving folders where possible. */
export function SaveAll({ transfer }: { transfer: TransferSnapshot }) {
  const [busy, setBusy] = useState(false);
  const files = transfer.files.filter((f) => f.status === 'verified' && f.blob);
  if (files.length === 0) return null;
  const hasFolders = files.some((f) => f.path.includes('/'));
  const entries = files.map((f) => ({ path: f.path, blob: f.blob!, lastModified: f.lastModified }));

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      if ((error as DOMException)?.name !== 'AbortError')
        toast.error('Saving failed', 'Try downloading the files one at a time.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
      {files.length === 1 ? (
        <Button
          variant="primary"
          icon={<Download className="size-4" />}
          onClick={() => downloadBlob(files[0]!.blob!, files[0]!.name)}
        >
          Download
        </Button>
      ) : (
        <>
          {supportsDirectorySave() && (
            <Button
              variant="primary"
              disabled={busy}
              icon={<FolderDown className="size-4" />}
              onClick={() =>
                run(async () => {
                  const n = await saveToDirectory(entries);
                  toast.success(
                    `Saved ${n} file(s)`,
                    hasFolders ? 'Folder structure was kept.' : undefined,
                  );
                })
              }
            >
              Save to a folder
            </Button>
          )}
          {canZip(entries) && (
            <Button
              variant={supportsDirectorySave() ? 'secondary' : 'primary'}
              disabled={busy}
              icon={<Download className="size-4" />}
              onClick={() =>
                run(async () =>
                  downloadBlob(await createZip(entries), `${transfer.label || 'droply-files'}.zip`),
                )
              }
            >
              {busy ? 'Preparing…' : 'Download all as .zip'}
            </Button>
          )}
          <Button
            disabled={busy}
            onClick={() =>
              run(async () => {
                for (const f of files) {
                  downloadBlob(f.blob!, f.name);
                  // Browsers throttle rapid multi-downloads; space them out.
                  await new Promise((r) => setTimeout(r, 350));
                }
              })
            }
          >
            Download one by one
          </Button>
        </>
      )}
    </div>
  );
}
