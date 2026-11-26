import type { IncomingHttpHeaders } from 'node:http';

/**
 * Resolves the client IP used for rate limiting.
 *
 * `X-Forwarded-For` is only honoured when `trustProxy` is enabled, because
 * any client can set the header. With a trusted reverse proxy (Nginx in
 * docker-compose) the right-most entry is the address the proxy itself saw.
 */
export function clientIp(
  remoteAddress: string | undefined,
  headers: IncomingHttpHeaders,
  trustProxy: boolean,
): string {
  if (trustProxy) {
    const forwarded = headers['x-forwarded-for'];
    const value = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
    if (value) {
      const hops = value
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
      const last = hops[hops.length - 1];
      if (last) return normalize(last);
    }
  }
  return normalize(remoteAddress ?? 'unknown');
}

function normalize(ip: string): string {
  // Collapse IPv4-mapped IPv6 so the same client always maps to one bucket.
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}
