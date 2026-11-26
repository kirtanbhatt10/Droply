import type { ConnectionRoute } from './types.js';

interface StatsLike {
  forEach(cb: (report: Record<string, unknown>) => void): void;
  get(id: string): Record<string, unknown> | undefined;
}

const PRIVATE_V4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|127\.)/;

/**
 * Classifies the active ICE candidate pair:
 *
 * - `relay`      — at least one side uses a TURN relay candidate.
 * - `direct-lan` — both sides use host candidates (same local network). With
 *                  mDNS-obfuscated host candidates the address is hidden, so
 *                  host↔host is the signal used here.
 * - `direct`     — peer-to-peer through NAT traversal (srflx / prflx).
 *
 * This is reported *after* the connection is up, so the UI only ever claims
 * a route it has observed.
 */
export function classifyRoute(stats: StatsLike): ConnectionRoute {
  let pair: Record<string, unknown> | undefined;

  stats.forEach((report) => {
    if (report.type === 'transport' && typeof report.selectedCandidatePairId === 'string') {
      pair = stats.get(report.selectedCandidatePairId) ?? pair;
    }
  });
  if (!pair) {
    stats.forEach((report) => {
      if (
        report.type === 'candidate-pair' &&
        report.state === 'succeeded' &&
        (report.nominated || report.selected)
      ) {
        pair ??= report;
      }
    });
  }
  if (!pair) return 'unknown';

  const local = stats.get(String(pair.localCandidateId));
  const remote = stats.get(String(pair.remoteCandidateId));
  if (!local || !remote) return 'unknown';

  const types = [local.candidateType, remote.candidateType];
  if (types.includes('relay')) return 'relay';
  if (types.every((t) => t === 'host')) return 'direct-lan';
  const addresses = [local.address ?? local.ip, remote.address ?? remote.ip].map(String);
  if (addresses.every((a) => PRIVATE_V4.test(a))) return 'direct-lan';
  return 'direct';
}
