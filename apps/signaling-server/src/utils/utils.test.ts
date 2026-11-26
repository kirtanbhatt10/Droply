import { describe, expect, it } from 'vitest';
import { PAIRING_CODE_ALPHABET } from '@droply/shared';
import { clientIp } from './client-ip.js';
import { logTag, newPairingCode, newPeerId, newRoomId, newSecret, safeEqual } from './crypto.js';
import { deviceHintFromUserAgent } from './device-hint.js';

describe('crypto helpers', () => {
  it('generates identifiers of the expected shape', () => {
    expect(newRoomId()).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newSecret()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newPeerId()).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const code = newPairingCode();
    expect(code).toHaveLength(8);
    for (const ch of code) expect(PAIRING_CODE_ALPHABET).toContain(ch);
  });

  it('compares secrets safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('produces stable, non-reversible log tags', () => {
    expect(logTag('room')).toBe(logTag('room'));
    expect(logTag('room')).not.toContain('room');
    expect(logTag('room')).toHaveLength(10);
  });
});

describe('clientIp', () => {
  it('ignores X-Forwarded-For unless the proxy is trusted', () => {
    const headers = { 'x-forwarded-for': '6.6.6.6, 10.0.0.2' };
    expect(clientIp('::ffff:10.0.0.9', headers, false)).toBe('10.0.0.9');
    expect(clientIp('10.0.0.9', headers, true)).toBe('10.0.0.2');
    expect(clientIp(undefined, {}, true)).toBe('unknown');
  });
});

describe('deviceHintFromUserAgent', () => {
  it.each([
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
      'Safari on iPhone',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0',
      'Edge on Windows',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0', 'Firefox on Linux'],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      'Chrome on Mac',
    ],
    [undefined, 'Unknown device'],
  ])('maps %s', (ua, hint) => {
    expect(deviceHintFromUserAgent(ua)).toBe(hint);
  });
});
