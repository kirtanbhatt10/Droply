import { formatBytes } from '@droply/shared';
import { Lock, QrCode as QrIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { Dropzone } from '../features/files/Dropzone';
import { SelectedFileList } from '../features/files/SelectedFileList';
import { totalSize } from '../features/files/collect';
import { useSelection } from '../stores/selection';
import { supportsWebRtc } from '../utils/support';

export function HomePage() {
  const navigate = useNavigate();
  const files = useSelection((s) => s.files);
  const webrtc = supportsWebRtc();

  return (
    <div className="grid items-start gap-x-16 gap-y-8 pt-6 lg:grid-cols-[1fr_minmax(0,34rem)] lg:pt-14">
      <div className="lg:col-start-1 lg:row-start-1">
        <h1 className="display text-[clamp(3.6rem,11vw,7.5rem)]">
          <span className="block">Drop it.</span>
          <span className="block">Scan it.</span>
          <span className="block">Send it.</span>
        </h1>
        <p className="mt-6 max-w-md text-lg text-muted">
          Pick files here, scan the code with your phone, and they travel straight to it. No
          account, no upload, no cloud copy left behind.
        </p>
      </div>

      <div className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {!webrtc && (
          <p role="alert" className="rounded-2xl border border-bad/40 bg-surface p-4 text-sm">
            This browser can’t make direct connections (WebRTC is unavailable). Try a current
            version of Chrome, Safari, Firefox or Edge.
          </p>
        )}
        <Dropzone tall={files.length === 0}>
          <SelectedFileList />
        </Dropzone>
        {files.length > 0 && (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={!webrtc}
            onClick={() => navigate('/send')}
            data-testid="create-room"
          >
            Create sharing room for {files.length} {files.length === 1 ? 'file' : 'files'} (
            {formatBytes(totalSize(files))})
          </Button>
        )}
      </div>

      <div className="lg:col-start-1 lg:row-start-2">
        <Button size="lg" icon={<QrIcon className="size-5" />} onClick={() => navigate('/join')}>
          Receive files on this device
        </Button>
        <p className="mt-8 flex max-w-md items-start gap-2.5 text-sm text-muted">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Every transfer is encrypted in transit (WebRTC DTLS) and checked with SHA-256 on
            arrival.{' '}
            <Link to="/about" className="font-medium text-ink underline underline-offset-4">
              What the server can see
            </Link>
          </span>
        </p>
      </div>
    </div>
  );
}
