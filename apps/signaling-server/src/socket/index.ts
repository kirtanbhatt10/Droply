import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { LIMITS } from '@droply/shared';
import type { AppConfig } from '../config/env.js';
import { isAllowedOrigin } from '../middleware/security.js';

/** Creates the Socket.IO server with strict transport-level limits. */
export function createSocketServer(httpServer: HttpServer, config: AppConfig): Server {
  return new Server(httpServer, {
    // Reject oversize frames before they are parsed.
    maxHttpBufferSize: LIMITS.SIGNALING_MAX_MESSAGE_BYTES,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    connectTimeout: 10_000,
    serveClient: false,
    cors: {
      origin: (origin, callback) => callback(null, isAllowedOrigin(origin, config.allowedOrigins)),
      methods: ['GET', 'POST'],
      credentials: false,
    },
    // CORS does not apply to WebSocket upgrades: check Origin explicitly.
    allowRequest: (req, callback) => {
      callback(null, isAllowedOrigin(req.headers.origin, config.allowedOrigins));
    },
  });
}
