import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { AppConfig } from './config/env.js';
import { corsMiddleware, securityHeaders } from './middleware/security.js';
import type { Logger } from './utils/logger.js';

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  isShuttingDown: () => boolean;
}

/**
 * HTTP surface of the signaling server. It deliberately exposes almost
 * nothing: health probes and, optionally, the static web build. There is no
 * file upload endpoint and no endpoint that reveals room data or ICE secrets.
 */
export function createApp({ config, logger, isShuttingDown }: AppDeps): Express {
  const app = express();
  const serveWeb = Boolean(config.staticDir && existsSync(config.staticDir));

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  app.use(securityHeaders(serveWeb, config.env === 'production'));
  app.use(corsMiddleware(config.allowedOrigins));

  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (isShuttingDown()) {
      res.status(503).json({ status: 'shutting_down' });
      return;
    }
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
  });

  if (serveWeb && config.staticDir) {
    const root = path.resolve(config.staticDir);
    app.use(
      express.static(root, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          // Never cache the shell or the service worker aggressively.
          if (/\.(html|webmanifest)$|sw\.js$/.test(filePath))
            res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    // SPA fallback for client-side routes.
    app.get(/^\/(?!socket\.io\/|healthz).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(root, 'index.html'));
    });
    logger.info('serving web app from STATIC_DIR');
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err }, 'unhandled HTTP error');
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}
