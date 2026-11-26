import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeProps {
  value: string;
  /** Accessible description of what the code does. */
  label: string;
  className?: string;
}

/**
 * Renders a QR code as a single SVG path generated in React — no canvas,
 * no data URLs, no innerHTML — so it works under a strict CSP. Dark modules
 * stay dark on a light quiet zone in both themes for reliable scanning.
 */
export function QrCode({ value, label, className }: QrCodeProps) {
  const { path, size } = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (qr.modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
      }
    }
    return { path: d, size: n };
  }, [value]);

  const quiet = 3;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-quiet} ${-quiet} ${size + quiet * 2} ${size + quiet * 2}`}
      shapeRendering="crispEdges"
      className={className}
      data-testid="qr-code"
      data-modules={size}
    >
      <rect
        x={-quiet}
        y={-quiet}
        width={size + quiet * 2}
        height={size + quiet * 2}
        fill="#ffffff"
      />
      <path d={path} fill="#121a3a" />
    </svg>
  );
}
