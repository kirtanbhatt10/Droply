import cors from 'cors';
import helmet from 'helmet';
import type { RequestHandler } from 'express';

/**
 * Origin check shared by Express CORS and the Socket.IO handshake.
 *
 * WebSocket upgrades are not subject to browser CORS, so the Socket.IO
 * server must enforce this itself. Requests without an Origin header come
 * from non-browser clients, which cannot be driven by a malicious web page.
 */
export function isAllowedOrigin(origin: string | undefined, allowed: readonly string[]): boolean {
  if (!origin) return true;
  return allowed.includes(origin);
}

export function corsMiddleware(allowed: readonly string[]): RequestHandler {
  return cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin, allowed)),
    methods: ['GET', 'HEAD', 'OPTIONS'],
    credentials: false,
    maxAge: 600,
  });
}

/**
 * Content Security Policy for the web app when this server hosts it
 * (single-container mode). The Nginx config in deploy/ mirrors this policy.
 */
export function webContentSecurityPolicy(): Record<string, string[]> {
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'blob:', 'data:'],
    'media-src': ["'self'", 'blob:'],
    'font-src': ["'self'"],
    // Same-origin WebSocket signaling; no third-party endpoints.
    'connect-src': ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    // PDF previews open in a new tab from a blob URL; nothing is framed.
    'frame-src': ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': [],
  };
}

export function securityHeaders(serveWeb: boolean, production: boolean): RequestHandler {
  const directives = webContentSecurityPolicy();
  if (!production) delete directives['upgrade-insecure-requests'];
  return helmet({
    contentSecurityPolicy: serveWeb ? { useDefaults: false, directives } : undefined,
    crossOriginEmbedderPolicy: false,
    // The receiver opens downloaded previews in new tabs; keep the opener isolated.
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: production ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
}
