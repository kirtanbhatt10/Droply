import { Camera, Keyboard } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { CodeEntry } from '../features/join/CodeEntry';
import { QrScanner } from '../features/join/QrScanner';
import { receiverSession } from '../services/receiver-session';
import { useReceiver } from '../stores/receiver';
import { supportsBarcodeDetector } from '../utils/support';

/** Receive: type the pairing code or scan the sender's QR code. */
export function JoinPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'code' | 'scan'>('code');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const canScan = supportsBarcodeDetector();

  const lookup = async (code: string) => {
    setBusy(true);
    setError(null);
    const found = await receiverSession.preview({ pairingCode: code });
    setBusy(false);
    if (found) navigate(`/r/${found.roomId}`, { state: { previewed: true } });
    else setError(useReceiver.getState().error ?? 'That code did not match an open room.');
  };

  const onRoom = useCallback(
    (roomId: string, joinToken: string) => navigate(`/r/${roomId}#k=${joinToken}`),
    [navigate],
  );
  const onUnavailable = useCallback((reason: string) => {
    setScanError(reason);
    setMode('code');
  }, []);

  return (
    <div className="mx-auto max-w-md pt-6 sm:pt-12">
      <h1 className="display text-[clamp(3rem,12vw,4.5rem)]">Receive files</h1>
      <p className="mt-4 text-muted">
        On the sending device, open Droply and drop the files. Then scan its QR code with your
        camera app, or enter the code shown under it.
      </p>

      {canScan && (
        <div className="mt-6 flex gap-2" role="group" aria-label="How to connect">
          <Button
            variant={mode === 'code' ? 'primary' : 'secondary'}
            icon={<Keyboard className="size-4" />}
            onClick={() => setMode('code')}
          >
            Type code
          </Button>
          <Button
            variant={mode === 'scan' ? 'primary' : 'secondary'}
            icon={<Camera className="size-4" />}
            onClick={() => setMode('scan')}
          >
            Scan QR
          </Button>
        </div>
      )}

      <div className="mt-6">
        {mode === 'scan' ? (
          <QrScanner onRoom={onRoom} onUnavailable={onUnavailable} />
        ) : (
          <CodeEntry onSubmit={(code) => void lookup(code)} busy={busy} error={error} />
        )}
        {scanError && <p className="mt-3 text-sm text-muted">{scanError}</p>}
      </div>

      <p className="mt-10 text-sm text-muted">
        Tip: most phone cameras open the link straight from the QR code, which skips typing
        entirely.
      </p>
    </div>
  );
}
