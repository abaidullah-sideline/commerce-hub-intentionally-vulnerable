import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { requestContext } from './platform/request-context.ts';
import { csrfProtection } from './platform/csrf.ts';
import { errorHandler, notFoundHandler } from './platform/errors.ts';
import { RateLimiter } from './platform/rate-limit.ts';
import { createServices, type AppDeps, type Services } from './services.ts';
import { accountRoutes } from './modules/account/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { cartRoutes } from './modules/cart/routes.ts';
import { catalogRoutes } from './modules/catalog/routes.ts';
import { checkoutRoutes } from './modules/checkout/routes.ts';
import { inventoryRoutes } from './modules/inventory/routes.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { orderRoutes } from './modules/orders/routes.ts';
import { paymentWebhookRoutes } from './modules/payments/webhook.ts';
import { pricingRoutes } from './modules/pricing/routes.ts';
import { reportingRoutes } from './modules/reporting/routes.ts';
import { returnRoutes } from './modules/returns/routes.ts';
import { userRoutes } from './modules/users/routes.ts';

export interface App {
  app: Express;
  services: Services;
}

/**
 * Builds the Express application. The middleware order matters:
 * request id → security headers → webhook (raw body, signature auth) →
 * JSON parsing → session → CSRF → routes → 404 → error handler.
 */
export function createApp(deps: AppDeps): App {
  const { config, logger, clock } = deps;
  const services = createServices(deps);
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.set('query parser', 'simple');

  app.use(requestContext(logger));
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    deps.db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  app.use('/api', paymentWebhookRoutes({ orders: services.orders, secret: config.paymentWebhookSecret, clock, logger }));

  app.use(express.json({ limit: '100kb', strict: true }));
  app.use(services.sessions.middleware());
  app.use(csrfProtection(config.allowedOrigins));

  const limiters = {
    login: new RateLimiter(10, 15 * 60 * 1000, clock),
    register: new RateLimiter(5, 60 * 60 * 1000, clock),
  };
  const checkoutLimiter = new RateLimiter(20, 10 * 60 * 1000, clock);

  const api = Router();
  api.use(authRoutes({ auth: services.auth, sessions: services.sessions, cart: services.cart, limiters, logger }));
  api.use(accountRoutes(services.account, services.sessions));
  api.use(catalogRoutes(services.catalog));
  api.use(pricingRoutes(services.pricing));
  api.use(cartRoutes(services.cart, services.sessions));
  api.use(checkoutRoutes(services.checkout, checkoutLimiter));
  api.use(orderRoutes(services.orders));
  api.use(returnRoutes(services.returns));
  api.use(inventoryRoutes(services.inventory));
  api.use(notificationRoutes(services.notifications));
  api.use(reportingRoutes(services.reporting));
  api.use(userRoutes(services.users));
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return { app, services };
}
