import { useEffect, useRef, useState } from 'react';
import { parseRoomUrl } from './codes';

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}

interface QrScannerProps {
  /** Called with a Droply room URL found in a scanned code. */
  onRoom: (roomId: string, joinToken: string) => void;
  onUnavailable: (reason: string) => void;
}

/**
 * In-app QR scanner using the Shape Detection API where available (Chrome
 * on Android, some desktop browsers). Elsewhere the phone's own camera app
 * opens the link directly, and the code can always be typed.
 */
export function QrScanner({ onRoom, onUnavailable }: QrScannerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [hint, setHint] = useState('Point the camera at the QR code on the other screen.');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const Detector = (
      window as unknown as { BarcodeDetector?: new (o: object) => BarcodeDetectorLike }
    ).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      onUnavailable(
        'This browser cannot scan codes in the page. Use your camera app or type the code.',
      );
      return;
    }
    const detector = new Detector({ formats: ['qr_code'] });

    const tick = async () => {
      if (stopped || !video.current) return;
      try {
        if (video.current.readyState >= 2) {
          for (const code of await detector.detect(video.current)) {
            const room = parseRoomUrl(code.rawValue);
            if (room) {
              stopped = true;
              onRoom(room.roomId, room.joinToken);
              return;
            }
            setHint('That code is not a Droply room on this site.');
          }
        }
      } catch {
        /* transient detection errors are expected while focusing */
      }
      raf = window.setTimeout(() => void tick(), 250);
    };

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        void tick();
      })
      .catch(() =>
        onUnavailable(
          'Camera access was blocked. Allow it in your browser settings, or type the code.',
        ),
      );

    return () => {
      stopped = true;
      clearTimeout(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onRoom, onUnavailable]);

  return (
    <div className="flex flex-col gap-3">
      <div className="drop-shape relative aspect-square w-full overflow-hidden bg-ink">
        <video
          ref={video}
          muted
          playsInline
          className="size-full object-cover"
          aria-label="Camera preview"
        />
        <div className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-white/80" />
      </div>
      <p className="text-sm text-muted" aria-live="polite">
        {hint}
      </p>
    </div>
  );
}
