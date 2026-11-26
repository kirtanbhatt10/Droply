import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildIceServers } from './ice-servers.js';

const base = {
  stunUrls: ['stun:stun.example:3478'],
  turnUrls: [] as string[],
  turnUsername: undefined,
  turnCredential: undefined,
  turnSecret: undefined,
  turnTtlSeconds: 600,
};

describe('buildIceServers', () => {
  it('returns STUN only when TURN is not configured', () => {
    expect(buildIceServers(base, 'peer')).toEqual([{ urls: ['stun:stun.example:3478'] }]);
  });

  it('passes static TURN credentials through', () => {
    const servers = buildIceServers(
      { ...base, turnUrls: ['turn:t.example:3478'], turnUsername: 'u', turnCredential: 'p' },
      'peer',
    );
    expect(servers[1]).toEqual({ urls: ['turn:t.example:3478'], username: 'u', credential: 'p' });
  });

  it('derives short-lived coturn REST credentials from TURN_SECRET', () => {
    const now = 1_700_000_000_000;
    const servers = buildIceServers(
      { ...base, turnUrls: ['turns:t.example:5349'], turnSecret: 'super-secret-value' },
      'abc',
      now,
    );
    const turn = servers[1]!;
    expect(turn.username).toBe(`${now / 1000 + 600}:abc`);
    expect(turn.credential).toBe(
      createHmac('sha1', 'super-secret-value').update(turn.username!).digest('base64'),
    );
    expect(JSON.stringify(servers)).not.toContain('super-secret-value');
  });
});
