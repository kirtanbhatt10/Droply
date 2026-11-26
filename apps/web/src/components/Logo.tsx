import { cn } from '../utils/cn';

/**
 * The Droply mark: the drop shape (one pointed corner) holding a QR finder
 * square — "drop it, scan it" in one glyph.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8', className)}>
      <path
        d="M10 2h20v20c0 4.4-3.6 8-8 8H10c-4.4 0-8-3.6-8-8V10c0-4.4 3.6-8 8-8z"
        className="fill-accent"
      />
      <rect
        x="9"
        y="9"
        width="12"
        height="12"
        rx="3"
        className="fill-none stroke-accent-ink"
        strokeWidth="2.6"
      />
      <rect x="13.2" y="13.2" width="3.6" height="3.6" rx="0.8" className="fill-accent-ink" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className="text-[1.35rem] font-bold tracking-[-0.03em]" style={{ fontStretch: '85%' }}>
        Droply
      </span>
    </span>
  );
}
