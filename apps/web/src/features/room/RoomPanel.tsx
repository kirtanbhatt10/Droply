import { formatCountdown, formatPairingCode } from '@droply/shared';
import { RefreshCw, X } from 'lucide-react';
import { motion } from 'motion/react';
import { CopyButton } from '../../components/CopyButton';
import { QrCode } from '../../components/QrCode';
import { Button } from '../../components/ui/Button';
import { useNow } from '../../hooks/useNow';

interface RoomPanelProps {
  link: string;
  pairingCode: string;
  expiresAt: number;
  onRegenerate: () => void;
  onClose: () => void;
}

/** The sender's QR "drop": scan target, typed code, link, and room lifetime. */
export function RoomPanel({ link, pairingCode, expiresAt, onRegenerate, onClose }: RoomPanelProps) {
  const now = useNow(1000);
  const remaining = expiresAt - now;
  const code = formatPairingCode(pairingCode);
  const expiringSoon = remaining < 60_000;

  return (
    <section aria-labelledby="room-title" className="flex flex-col gap-6" data-share-link={link}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
        className="drop-shape mx-auto w-full max-w-[22rem] bg-white p-4 shadow-[0_24px_60px_-28px_rgba(18,26,58,.45)] ring-1 ring-line"
      >
        <QrCode
          value={link}
          label="QR code that opens this room on another device"
          className="block aspect-square w-full"
        />
      </motion.div>

      <div className="text-center">
        <h2 id="room-title" className="text-lg font-semibold">
          Scan with your phone’s camera
        </h2>
        <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
          Or open Droply on the other device, choose Receive and type this code:
        </p>
        <p
          className="num mt-3 text-[2.4rem] leading-none font-bold tracking-[0.08em]"
          style={{ fontStretch: '80%' }}
          data-testid="pairing-code"
        >
          {code}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        <CopyButton text={code} label="Copy code" />
        <CopyButton text={link} label="Copy link" />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
        <span
          className={expiringSoon ? 'font-medium text-bad' : 'text-muted'}
          aria-live={expiringSoon ? 'polite' : 'off'}
        >
          Room closes in <span className="num font-medium">{formatCountdown(remaining)}</span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<RefreshCw className="size-4" />}
          onClick={onRegenerate}
        >
          New code
        </Button>
        <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={onClose}>
          Close room
        </Button>
      </div>
    </section>
  );
}
