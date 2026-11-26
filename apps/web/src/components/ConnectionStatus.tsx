import type { ConnectionRoute, LinkState } from '@droply/transfer-engine';
import { cn } from '../utils/cn';

const LINK_TEXT: Record<LinkState, string> = {
  idle: 'Not connected',
  connecting: 'Connecting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
  failed: 'Connection failed',
  closed: 'Disconnected',
};

/** Only describes a route after it has been observed in WebRTC stats. */
const ROUTE_TEXT: Record<ConnectionRoute, string | null> = {
  'direct-lan': 'Direct, on your local network',
  direct: 'Direct, peer-to-peer',
  relay: 'Through a relay server (still encrypted)',
  unknown: null,
};

export function ConnectionStatus({ link, route }: { link: LinkState; route?: ConnectionRoute }) {
  const tone =
    link === 'connected'
      ? 'bg-ok'
      : link === 'failed'
        ? 'bg-bad'
        : link === 'idle' || link === 'closed'
          ? 'bg-muted'
          : 'bg-wait';
  const routeText = link === 'connected' && route ? ROUTE_TEXT[route] : null;
  return (
    <span className="inline-flex items-center gap-2 text-sm" aria-live="polite">
      <span
        className={cn(
          'size-2 rounded-full',
          tone,
          (link === 'connecting' || link === 'reconnecting') && 'animate-pulse',
        )}
      />
      <span className="font-medium">{LINK_TEXT[link]}</span>
      {routeText && <span className="text-muted">{routeText}</span>}
    </span>
  );
}
