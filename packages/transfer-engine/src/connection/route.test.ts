import { describe, expect, it } from 'vitest';
import { classifyRoute } from './route.js';

function stats(reports: Array<Record<string, unknown>>) {
  const map = new Map(reports.map((r) => [String(r.id), r]));
  return {
    forEach: (cb: (r: Record<string, unknown>) => void) => map.forEach(cb),
    get: (id: string) => map.get(id),
  };
}

function pair(localType: string, remoteType: string, extra: Record<string, unknown> = {}) {
  return stats([
    { id: 't', type: 'transport', selectedCandidatePairId: 'p' },
    {
      id: 'p',
      type: 'candidate-pair',
      localCandidateId: 'l',
      remoteCandidateId: 'r',
      state: 'succeeded',
    },
    {
      id: 'l',
      type: 'local-candidate',
      candidateType: localType,
      address: '203.0.113.5',
      ...extra,
    },
    {
      id: 'r',
      type: 'remote-candidate',
      candidateType: remoteType,
      address: '198.51.100.7',
      ...extra,
    },
  ]);
}

describe('classifyRoute', () => {
  it('detects TURN relays', () => {
    expect(classifyRoute(pair('relay', 'srflx'))).toBe('relay');
    expect(classifyRoute(pair('host', 'relay'))).toBe('relay');
  });

  it('detects host-to-host LAN connections', () => {
    expect(classifyRoute(pair('host', 'host'))).toBe('direct-lan');
  });

  it('detects NAT-traversed direct connections', () => {
    expect(classifyRoute(pair('srflx', 'prflx'))).toBe('direct');
  });

  it('treats private addresses on both ends as LAN', () => {
    expect(classifyRoute(pair('prflx', 'srflx', { address: '192.168.1.20' }))).toBe('direct-lan');
  });

  it('falls back to nominated pairs (Firefox) and to unknown', () => {
    const firefox = stats([
      {
        id: 'p',
        type: 'candidate-pair',
        localCandidateId: 'l',
        remoteCandidateId: 'r',
        state: 'succeeded',
        nominated: true,
      },
      { id: 'l', type: 'local-candidate', candidateType: 'srflx' },
      { id: 'r', type: 'remote-candidate', candidateType: 'srflx' },
    ]);
    expect(classifyRoute(firefox)).toBe('direct');
    expect(classifyRoute(stats([]))).toBe('unknown');
  });
});
