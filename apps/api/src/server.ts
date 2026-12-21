import { DEFAULT_DATABASE_PATH, migrate, openDatabase } from '@commerce-hub/db';
import { createApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { SimulatedPaymentGateway } from './adapters/payment-gateway.ts';
import { systemClock } from './platform/clock.ts';
import { createLogger } from './platform/logger.ts';

function main() {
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
  const logger = createLogger(config.logLevel);
  const db = openDatabase(config.databasePath ?? DEFAULT_DATABASE_PATH);
  const applied = migrate(db);
  if (applied.length) logger.info({ applied }, 'applied database migrations');

  const { app, services } = createApp({ db, config, logger, clock: systemClock, payments: new SimulatedPaymentGateway() });
  const server = app.listen(config.port, config.host, () => {
    logger.info({ host: config.host, port: config.port, env: config.env }, 'CommerceHub API listening');
  });

  const purge = setInterval(() => services.sessions.purgeExpired(), 15 * 60 * 1000);
  purge.unref();

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
