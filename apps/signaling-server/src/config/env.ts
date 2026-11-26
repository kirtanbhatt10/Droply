import { z } from 'zod';
import { LIMITS } from '@droply/shared';

/**
 * Environment configuration, validated once at startup. The process refuses
 * to start with an invalid configuration rather than running half-configured.
 */

const list = z
  .string()
  .default('')
  .transform((s) =>
    s
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  );

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const int = (def: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(def);

const iceUrl = /^(stun|stuns|turn|turns):[^\s]+$/;

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: int(3001, 1, 65535),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

    /** Comma-separated list of origins allowed to talk to the signaling server. */
    WEB_ORIGIN: list,
    /** Trust the first X-Forwarded-For hop (set when running behind Nginx / a load balancer). */
    TRUST_PROXY: bool,
    /** Optional directory with the built web app, served by this process (single-container mode). */
    STATIC_DIR: z.string().optional(),

    ROOM_TTL_SECONDS: int(
      LIMITS.DEFAULT_ROOM_TTL_SECONDS,
      LIMITS.MIN_ROOM_TTL_SECONDS,
      LIMITS.MAX_ROOM_TTL_SECONDS,
    ),
    MAX_ROOM_TTL_SECONDS: int(60 * 60, LIMITS.MIN_ROOM_TTL_SECONDS, LIMITS.MAX_ROOM_TTL_SECONDS),
    MAX_ROOM_PARTICIPANTS: int(5, 1, LIMITS.MAX_ROOM_PARTICIPANTS),
    MAX_ROOMS_PER_IP: int(10, 1, 1000),
    MAX_CONNECTIONS_PER_IP: int(20, 1, 10_000),
    MAX_TOTAL_ROOMS: int(10_000, 1, 1_000_000),
    OWNER_GRACE_SECONDS: int(45, 0, 600),
    PEER_GRACE_SECONDS: int(30, 0, 600),

    STUN_URLS: list,
    TURN_URLS: list,
    TURN_USERNAME: z.string().optional(),
    TURN_CREDENTIAL: z.string().optional(),
    /** Shared secret for coturn's REST API (`use-auth-secret`); enables short-lived credentials. */
    TURN_SECRET: z.string().min(16).optional(),
    TURN_TTL_SECONDS: int(3600, 60, 86_400),
  })
  .superRefine((env, ctx) => {
    for (const url of [...env.STUN_URLS, ...env.TURN_URLS]) {
      if (!iceUrl.test(url)) {
        ctx.addIssue({ code: 'custom', message: `invalid ICE server URL: ${url}` });
      }
    }
    if (
      env.TURN_URLS.length > 0 &&
      !env.TURN_SECRET &&
      !(env.TURN_USERNAME && env.TURN_CREDENTIAL)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'TURN_URLS requires TURN_SECRET or both TURN_USERNAME and TURN_CREDENTIAL',
      });
    }
    if (env.NODE_ENV === 'production' && env.WEB_ORIGIN.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'WEB_ORIGIN must be set in production' });
    }
    if (env.ROOM_TTL_SECONDS > env.MAX_ROOM_TTL_SECONDS) {
      ctx.addIssue({ code: 'custom', message: 'ROOM_TTL_SECONDS exceeds MAX_ROOM_TTL_SECONDS' });
    }
  });

export type Env = z.output<typeof envSchema>;

export interface AppConfig {
  env: Env['NODE_ENV'];
  host: string;
  port: number;
  logLevel: NonNullable<Env['LOG_LEVEL']>;
  allowedOrigins: string[];
  trustProxy: boolean;
  staticDir: string | undefined;
  rooms: {
    defaultTtlSeconds: number;
    maxTtlSeconds: number;
    maxParticipants: number;
    maxRoomsPerIp: number;
    maxTotalRooms: number;
    ownerGraceMs: number;
    peerGraceMs: number;
  };
  maxConnectionsPerIp: number;
  ice: {
    stunUrls: string[];
    turnUrls: string[];
    turnUsername: string | undefined;
    turnCredential: string | undefined;
    turnSecret: string | undefined;
    turnTtlSeconds: number;
  };
}

const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];

export class ConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((i) =>
        i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message,
      ),
    );
  }
  const e = parsed.data;
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL ?? (e.NODE_ENV === 'test' ? 'silent' : 'info'),
    allowedOrigins:
      e.WEB_ORIGIN.length > 0 ? e.WEB_ORIGIN : e.NODE_ENV === 'production' ? [] : DEV_ORIGINS,
    trustProxy: e.TRUST_PROXY,
    staticDir: e.STATIC_DIR,
    rooms: {
      defaultTtlSeconds: e.ROOM_TTL_SECONDS,
      maxTtlSeconds: e.MAX_ROOM_TTL_SECONDS,
      maxParticipants: e.MAX_ROOM_PARTICIPANTS,
      maxRoomsPerIp: e.MAX_ROOMS_PER_IP,
      maxTotalRooms: e.MAX_TOTAL_ROOMS,
      ownerGraceMs: e.OWNER_GRACE_SECONDS * 1000,
      peerGraceMs: e.PEER_GRACE_SECONDS * 1000,
    },
    maxConnectionsPerIp: e.MAX_CONNECTIONS_PER_IP,
    ice: {
      stunUrls: e.STUN_URLS,
      turnUrls: e.TURN_URLS,
      turnUsername: e.TURN_USERNAME,
      turnCredential: e.TURN_CREDENTIAL,
      turnSecret: e.TURN_SECRET,
      turnTtlSeconds: e.TURN_TTL_SECONDS,
    },
  };
}
