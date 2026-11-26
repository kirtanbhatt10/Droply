import { ArrowDown, FolderUp, Plus } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useSelection } from '../../stores/selection';
import { toast } from '../../stores/toasts';
import { cn } from '../../utils/cn';
import { supportsFolderPicker } from '../../utils/support';
import { Button } from '../../components/ui/Button';
import { fromDataTransfer, fromFileList, type SelectedFile } from './collect';

interface DropzoneProps {
  /** Rendered inside the well under the pickers (the selected-file list). */
  children?: ReactNode;
  compact?: boolean;
  /** Fill more space while nothing is selected. */
  tall?: boolean;
  onAdded?: (files: SelectedFile[]) => void;
}

/**
 * The drop well: drag files or folders onto it, or use the pickers. Works
 * with keyboard and touch (the buttons are real buttons; dropping is an
 * enhancement, never the only way in).
 */
export function Dropzone({ children, compact = false, tall = false, onAdded }: DropzoneProps) {
  const add = useSelection((s) => s.add);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const folders = supportsFolderPicker();

  const accept = (files: SelectedFile[]) => {
    if (files.length === 0) return;
    const { added, skipped } = add(files);
    if (skipped > 0)
      toast.info(`${skipped} file(s) skipped`, 'They were already selected or the batch is full.');
    if (added > 0) onAdded?.(files);
  };

  const onDrop = async (event: DragEvent) => {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    try {
      accept(await fromDataTransfer(event.dataTransfer));
    } catch {
      toast.error(
        'Could not read the dropped items',
        'Try choosing them with the file picker instead.',
      );
    }
  };

  return (
    <section
      aria-label="Choose files to send"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
      data-dragging={dragging || undefined}
      className={cn(
        'drop-shape relative border-2 border-dashed bg-surface transition-[border-color,background-color,transform] duration-200',
        dragging ? 'scale-[1.01] border-accent bg-accent-soft' : 'border-line',
        compact ? 'p-5' : 'p-6 sm:p-8',
      )}
    >
      <div
        className={cn(
          'flex flex-col gap-5',
          tall && !compact && 'min-h-56 justify-between sm:min-h-[26rem]',
        )}
      >
        {tall && !compact && (
          <span
            aria-hidden="true"
            className={cn(
              'drop-shape grid size-20 place-items-center bg-accent-soft text-accent transition-transform duration-300 sm:size-28',
              dragging && 'translate-y-2',
            )}
          >
            <ArrowDown className="size-9 sm:size-12" strokeWidth={2.25} />
          </span>
        )}
        <div className={tall && !compact ? 'mt-auto' : undefined}>
          <p
            className={cn(
              'font-semibold tracking-tight',
              compact ? 'text-lg' : tall ? 'text-3xl sm:text-4xl' : 'text-2xl',
            )}
          >
            {dragging ? 'Let go to add them' : 'Drop files or a folder here'}
          </p>
          <p className="mt-1 text-muted">Any type, any size your device can handle.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="primary"
            size={compact ? 'md' : 'lg'}
            icon={<Plus className="size-5" />}
            onClick={() => fileInput.current?.click()}
          >
            Choose files
          </Button>
          {folders && (
            <Button
              size={compact ? 'md' : 'lg'}
              icon={<FolderUp className="size-5" />}
              onClick={() => folderInput.current?.click()}
            >
              Choose a folder
            </Button>
          )}
        </div>
        {!folders && (
          <p className="text-sm text-muted">
            This browser can’t pick whole folders. Select the files inside instead.
          </p>
        )}
        {children}
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files) accept(fromFileList(e.target.files));
          e.target.value = '';
        }}
      />
      {folders && (
        <input
          ref={(el) => {
            folderInput.current = el;
            el?.setAttribute('webkitdirectory', '');
          }}
          type="file"
          multiple
          hidden
          data-testid="folder-input"
          onChange={(e) => {
            if (e.target.files) accept(fromFileList(e.target.files));
            e.target.value = '';
          }}
        />
      )}
    </section>
  );
}
