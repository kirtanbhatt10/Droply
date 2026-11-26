import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.js';

describe('loadConfig', () => {
  it('applies development defaults', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3001);
    expect(config.allowedOrigins).toContain('http://localhost:5173');
    expect(config.rooms.defaultTtlSeconds).toBe(900);
    expect(config.ice.stunUrls).toEqual([]);
  });

  it('parses lists and numbers', () => {
    const config = loadConfig({
      PORT: '8080',
      WEB_ORIGIN: 'https://droply.app, https://www.droply.app',
      STUN_URLS: 'stun:a.example:3478,stun:b.example:3478',
      MAX_ROOM_PARTICIPANTS: '3',
      TRUST_PROXY: 'true',
    });
    expect(config.port).toBe(8080);
    expect(config.allowedOrigins).toEqual(['https://droply.app', 'https://www.droply.app']);
    expect(config.ice.stunUrls).toHaveLength(2);
    expect(config.rooms.maxParticipants).toBe(3);
    expect(config.trustProxy).toBe(true);
  });

  it('requires WEB_ORIGIN in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(ConfigError);
  });

  it('rejects malformed ICE URLs and incomplete TURN credentials', () => {
    expect(() => loadConfig({ STUN_URLS: 'http://evil' })).toThrow(/invalid ICE server URL/);
    expect(() => loadConfig({ TURN_URLS: 'turn:turn.example:3478' })).toThrow(/TURN_SECRET/);
    expect(() =>
      loadConfig({ TURN_URLS: 'turn:turn.example:3478', TURN_SECRET: 'a-long-enough-secret' }),
    ).not.toThrow();
  });

  it('rejects out-of-range values', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(ConfigError);
    expect(() => loadConfig({ ROOM_TTL_SECONDS: '5' })).toThrow(ConfigError);
    expect(() => loadConfig({ ROOM_TTL_SECONDS: '7200', MAX_ROOM_TTL_SECONDS: '3600' })).toThrow(
      /exceeds/,
    );
  });
});
