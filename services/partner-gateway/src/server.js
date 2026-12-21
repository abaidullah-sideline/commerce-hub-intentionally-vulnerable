import { createApp } from './app.js';
import { config } from './config.js';
import { connect } from './db/mongo.js';

const db = await connect(config.databaseUrl);
const app = createApp({ db });

const server = app.listen(config.port, config.host, () => {
  console.log(`partner-gateway listening on ${config.host}:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => db.client.close().finally(() => process.exit(0)));
  });
}
