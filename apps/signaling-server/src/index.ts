import { ConfigError, loadConfig } from './config/env.js';
import { createDroplyServer } from './server.js';
import { createLogger } from './utils/logger.js';

/** Process entry point: validate config, start listening, shut down gracefully. */
async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(
    config.logLevel,
    config.env === 'development' && process.stdout.isTTY,
  );
  if (config.ice.turnUrls.length === 0) {
    logger.warn(
      'No TURN server configured: peers behind symmetric NATs or strict firewalls may fail to connect.',
    );
  }

  const server = createDroplyServer({ config, logger });
  const address = await server.listen();
  logger.info(
    { host: address.address, port: address.port, origins: config.allowedOrigins, env: config.env },
    'Droply signaling server listening',
  );

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => {
      logger.error('forced exit after shutdown timeout');
      process.exit(1);
    }, 10_000);
    force.unref();
    await server.close();
    logger.info('shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled promise rejection');
  });
}

void main();
