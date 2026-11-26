import { pino, type Logger, type LoggerOptions } from 'pino';

/**
 * Structured JSON logger. Secrets are redacted defensively even though the
 * code never intentionally logs them: room tokens, pairing codes, SDP and ICE
 * candidates (which contain IP addresses) must never reach log storage.
 */
const REDACT_PATHS = [
  'ownerToken',
  'joinToken',
  'peerToken',
  'pairingCode',
  'sdp',
  'candidate',
  'credential',
  '*.ownerToken',
  '*.joinToken',
  '*.peerToken',
  '*.pairingCode',
  '*.sdp',
  '*.candidate',
  '*.credential',
  'req.headers.cookie',
  'req.headers.authorization',
];

export function createLogger(level: LoggerOptions['level'], pretty = false): Logger {
  return pino({
    level,
    base: { service: 'droply-signaling' },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty
      ? { transport: { target: 'pino-pretty', options: { colorize: true, singleLine: true } } }
      : {}),
  });
}

export type { Logger };
