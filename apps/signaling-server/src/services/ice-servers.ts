import { createHmac } from 'node:crypto';
import type { IceServerConfig } from '@droply/shared';
import type { AppConfig } from '../config/env.js';

/**
 * Builds the ICE server list handed to *authorized* participants only (the
 * room owner on creation and receivers once approved). There is no public
 * endpoint that exposes TURN credentials.
 *
 * With `TURN_SECRET` set, credentials follow coturn's REST API scheme
 * (`use-auth-secret`): username = `<expiry>:<label>`, credential =
 * base64(HMAC-SHA1(secret, username)). They expire after `TURN_TTL_SECONDS`.
 */
export function buildIceServers(
  ice: AppConfig['ice'],
  label: string,
  now: number = Date.now(),
): IceServerConfig[] {
  const servers: IceServerConfig[] = [];
  if (ice.stunUrls.length > 0) servers.push({ urls: ice.stunUrls });

  if (ice.turnUrls.length > 0) {
    if (ice.turnSecret) {
      const expiry = Math.floor(now / 1000) + ice.turnTtlSeconds;
      const username = `${expiry}:${label}`;
      const credential = createHmac('sha1', ice.turnSecret).update(username).digest('base64');
      servers.push({ urls: ice.turnUrls, username, credential });
    } else if (ice.turnUsername && ice.turnCredential) {
      servers.push({
        urls: ice.turnUrls,
        username: ice.turnUsername,
        credential: ice.turnCredential,
      });
    }
  }
  return servers;
}
