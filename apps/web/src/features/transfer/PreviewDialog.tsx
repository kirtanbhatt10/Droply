import { previewKindFor, safePreviewMime } from '@droply/shared';
import type { FileProgress } from '@droply/transfer-engine';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useObjectUrl } from '../../hooks/useObjectUrl';

const TEXT_PREVIEW_BYTES = 256 * 1024;

/**
 * Safe previews of received files. Images, video and audio are rendered by
 * media elements from a blob URL with an allowlisted MIME type; text is read
 * as plain text into a <pre>. Nothing is ever rendered as HTML or executed.
 */
export function PreviewDialog({ file, onClose }: { file: FileProgress; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const kind = previewKindFor(file.name, file.mime);
  const url = useObjectUrl(
    kind === 'image' || kind === 'video' || kind === 'audio' ? file.blob : null,
    safePreviewMime(file.name, kind),
  );
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);

  useEffect(() => {
    if (kind !== 'text' || !file.blob) return;
    let cancelled = false;
    void file.blob
      .slice(0, TEXT_PREVIEW_BYTES)
      .text()
      .then((t) => !cancelled && setText(t));
    return () => {
      cancelled = true;
    };
  }, [file.blob, kind]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="preview-title"
      className="m-auto max-h-[90dvh] w-[min(56rem,94vw)] rounded-3xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/50"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 id="preview-title" className="truncate font-semibold">
          {file.path}
        </h2>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="Close preview"
          className="rounded-full p-2 hover:bg-sunken"
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="grid max-h-[calc(90dvh-4rem)] place-items-center overflow-auto bg-sunken p-4">
        {kind === 'image' && url && (
          <img src={url} alt={file.name} className="max-h-[75dvh] max-w-full object-contain" />
        )}
        {kind === 'video' && url && (
          <video src={url} controls playsInline className="max-h-[75dvh] max-w-full" />
        )}
        {kind === 'audio' && url && <audio src={url} controls className="w-full" />}
        {kind === 'text' && (
          <pre className="w-full overflow-auto rounded-xl bg-surface p-4 text-sm leading-relaxed whitespace-pre-wrap break-words">
            {text ?? 'Loading…'}
            {file.size > TEXT_PREVIEW_BYTES &&
              text !== null &&
              '\n\n[Preview shows the first 256 KB]'}
          </pre>
        )}
      </div>
    </dialog>
  );
}
