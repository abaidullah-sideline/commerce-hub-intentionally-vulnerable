import express from 'express';
import cors from 'cors';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import { config } from './config.js';
import { authenticatePartner, requireRole } from './middleware/authenticate.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { rateLimit } from './middleware/rate-limit.js';
import { CarrierClient } from './clients/carrier-client.js';
import { BillingService } from './services/billing-service.js';
import { LabelService } from './services/label-service.js';
import { OrderService } from './services/order-service.js';
import { PartnerAccountService } from './services/partner-account-service.js';
import { PreferenceService } from './services/preference-service.js';
import { SsoService } from './services/sso-service.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { billingRoutes } from './routes/billing.js';
import { callbackRoutes } from './routes/callbacks.js';
import { catalogRoutes } from './routes/catalog.js';
import { documentRoutes } from './routes/documents.js';
import { exportRoutes } from './routes/exports.js';
import { labelRoutes } from './routes/labels.js';
import { orderRoutes } from './routes/orders.js';
import { preferenceRoutes } from './routes/preferences.js';
import { ssoRoutes } from './routes/sso.js';

export function createApp({ db }) {
  const carrier = new CarrierClient({ baseUrl: config.carrierBaseUrl });
  const accounts = new PartnerAccountService({ db, config });
  const orders = new OrderService({ db });
  const billing = new BillingService({ db });
  const labels = new LabelService({ labelsDir: config.labelsDir, carrier });
  const preferences = new PreferenceService({ db });
  const sso = new SsoService({ config, db });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(
    session({
      name: 'pg.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      store: MongoStore.create({ client: db.client, collectionName: 'portal_sessions' }),
      cookie: { secure: false, httpOnly: false, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 },
    }),
  );

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use(authRoutes({ accounts, rateLimit }));
  app.use(ssoRoutes({ sso }));
  app.use(callbackRoutes({ orders }));
  app.use(billingRoutes({ billing }));

  app.use(authenticatePartner);
  app.use('/billing', requireRole('finance'));

  app.use(orderRoutes({ orders }));
  app.use(catalogRoutes({ db }));
  app.use(labelRoutes({ labels, orders }));
  app.use(exportRoutes({ config }));
  app.use(documentRoutes({ config }));
  app.use(preferenceRoutes({ preferences }));
  app.use(adminRoutes({ db, accounts }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
