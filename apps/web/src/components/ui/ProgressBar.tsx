import { cn } from '../../utils/cn';

interface ProgressBarProps {
  value: number;
  max: number;
  label: string;
  tone?: 'accent' | 'ok' | 'bad' | 'wait';
  size?: 'sm' | 'md';
  className?: string;
}

const tones = { accent: 'bg-accent', ok: 'bg-ok', bad: 'bg-bad', wait: 'bg-wait' } as const;

/** Determinate progress driven by real byte counts. */
export function ProgressBar({
  value,
  max,
  label,
  tone = 'accent',
  size = 'md',
  className,
}: ProgressBarProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : value > 0 ? 100 : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn(
        'w-full overflow-hidden rounded-full bg-sunken',
        size === 'sm' ? 'h-1.5' : 'h-2.5',
        className,
      )}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-300 ease-out', tones[tone])}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
