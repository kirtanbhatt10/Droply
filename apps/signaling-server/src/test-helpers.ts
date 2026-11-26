import type { AppConfig } from './config/env.js';

/** Test-only configuration factory with small, fast limits. */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    logLevel: 'silent',
    allowedOrigins: ['http://localhost:5173'],
    trustProxy: false,
    staticDir: undefined,
    maxConnectionsPerIp: 50,
    ...overrides,
    rooms: {
      defaultTtlSeconds: 900,
      maxTtlSeconds: 3600,
      maxParticipants: 5,
      maxRoomsPerIp: 10,
      maxTotalRooms: 1000,
      ownerGraceMs: 30_000,
      peerGraceMs: 30_000,
      ...overrides.rooms,
    },
    ice: {
      stunUrls: ['stun:stun.example.org:3478'],
      turnUrls: [],
      turnUsername: undefined,
      turnCredential: undefined,
      turnSecret: undefined,
      turnTtlSeconds: 3600,
      ...overrides.ice,
    },
  };
}

/** Manually advanced clock for deterministic expiry tests. */
export class FakeClock {
  constructor(public time = 1_700_000_000_000) {}
  now = (): number => this.time;
  advance(ms: number): void {
    this.time += ms;
  }
}
