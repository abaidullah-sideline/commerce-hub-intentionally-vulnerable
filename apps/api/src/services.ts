import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from './config.ts';
import { AuditLog } from './adapters/audit-log.ts';
import { JobQueue } from './adapters/job-queue.ts';
import type { PaymentGateway } from './adapters/payment-gateway.ts';
import type { Clock } from './platform/clock.ts';
import type { Logger } from './platform/logger.ts';
import { SessionManager } from './platform/session.ts';
import { AccountService } from './modules/account/service.ts';
import { AuthService } from './modules/auth/service.ts';
import { CartService } from './modules/cart/service.ts';
import { CatalogService } from './modules/catalog/service.ts';
import { CheckoutService } from './modules/checkout/service.ts';
import { InventoryService } from './modules/inventory/service.ts';
import { NotificationService } from './modules/notifications/service.ts';
import { OrderService } from './modules/orders/service.ts';
import { PricingService } from './modules/pricing/service.ts';
import { ReportingService } from './modules/reporting/service.ts';
import { ReturnsService } from './modules/returns/service.ts';
import { UserAdminService } from './modules/users/service.ts';

export interface AppDeps {
  db: DatabaseSync;
  config: AppConfig;
  logger: Logger;
  clock: Clock;
  payments: PaymentGateway;
}

export type Services = ReturnType<typeof createServices>;

/** Composition root: constructs every service with its collaborators. */
export function createServices({ db, config, logger, clock, payments }: AppDeps) {
  const jobs = new JobQueue(db, clock);
  const audit = new AuditLog(db, clock);
  const sessions = new SessionManager(db, config, clock);
  const notifications = new NotificationService(db, jobs, clock);
  const catalog = new CatalogService(db, audit, clock);
  const pricing = new PricingService(db, catalog, audit, clock);
  const inventory = new InventoryService(db, audit, clock);
  const cart = new CartService(db, pricing, inventory, clock);
  const account = new AccountService(db, config, clock);
  const auth = new AuthService(db, config, notifications, clock, logger);
  const orders = new OrderService(db, { inventory, payments, notifications, jobs, audit, clock });
  const checkout = new CheckoutService(db, { cart, pricing, inventory, orders, account, payments, notifications, jobs, clock });
  const returns = new ReturnsService(db, { orders, inventory, payments, notifications, audit, clock });
  const reporting = new ReportingService(db, orders, clock);
  const users = new UserAdminService(db, { orders, account, sessions, audit, clock });
  return { jobs, audit, sessions, notifications, catalog, pricing, inventory, cart, account, auth, orders, checkout, returns, reporting, users };
}
