import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server as IoServer } from 'socket.io';
import type { AppConfig } from './config/env.js';
import { createApp } from './app.js';
import { RoomManager } from './rooms/room-manager.js';
import { buildIceServers } from './services/ice-servers.js';
import { createLimiters, type Limiters } from './services/rate-limiter.js';
import { createSocketServer } from './socket/index.js';
import { registerSocketHandlers } from './socket/handlers.js';
import type { Logger } from './utils/logger.js';

export interface DroplyServer {
  httpServer: HttpServer;
  io: IoServer;
  manager: RoomManager;
  limiters: Limiters;
  listen(): Promise<AddressInfo>;
  /** Stops accepting work, notifies rooms, and closes all connections. */
  close(): Promise<void>;
}

export interface ServerOptions {
  config: AppConfig;
  logger: Logger;
  now?: () => number;
  /** Sweep interval for expiry and grace timers. */
  sweepIntervalMs?: number;
}

export function createDroplyServer({
  config,
  logger,
  now = Date.now,
  sweepIntervalMs = 2_000,
}: ServerOptions): DroplyServer {
  let shuttingDown = false;
  const app = createApp({ config, logger, isShuttingDown: () => shuttingDown });
  const httpServer = createServer(app);
  // Bound slow-loris style requests.
  httpServer.headersTimeout = 15_000;
  httpServer.requestTimeout = 30_000;

  const io = createSocketServer(httpServer, config);
  const limiters = createLimiters(now);
  const manager = new RoomManager({
    config: config.rooms,
    now,
    iceServersFor: (label) => buildIceServers(config.ice, label, now()),
    notify: (socketId, event, payload) => {
      io.to(socketId).emit(event, payload);
    },
  });
  registerSocketHandlers(io, { manager, limiters, config, logger });

  const sweeper = setInterval(() => {
    manager.sweep();
    for (const limiter of Object.values(limiters)) limiter.prune();
  }, sweepIntervalMs);
  sweeper.unref();

  return {
    httpServer,
    io,
    manager,
    limiters,
    listen: () =>
      new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(config.port, config.host, () => {
          httpServer.off('error', reject);
          resolve(httpServer.address() as AddressInfo);
        });
      }),
    close: async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      clearInterval(sweeper);
      manager.closeAll();
      // Give the room-ended notifications a moment to flush.
      await new Promise((r) => setTimeout(r, 50));
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    },
  };
}
