# Architecture

## Components and boundaries

| Workspace | Language | Depends on | Responsibility |
| --- | --- | --- | --- |
| `packages/domain` | TypeScript | — | Pure rules. No I/O, clock or randomness except through arguments. |
| `packages/contracts` | TypeScript | domain, zod | Request schemas, response DTOs, cookie names, typed `ApiClient`. |
| `db` | JavaScript + JSDoc | domain | Schema and migrations, connection and transactions, ids, password hashing, seed. |
| `apps/api` | TypeScript | domain, contracts, db | HTTP API, which is the only writer of business data apart from the worker. |
| `jobs` | JavaScript + JSDoc | domain, db | Polls the `jobs` table and runs handlers. |
| `apps/web` | TypeScript/TSX | domain, contracts | Next.js UI. It holds no database access and no business rules beyond display. |

The auxiliary packages under `services/` and `tools/` are outside this table. They are not npm workspaces, nothing here imports them, and they are excluded from type checking, linting, tests and the build. `npm run check:isolation` checks that they have no `node_modules`, that no root script refers to them, and that their sources parse.

TypeScript runs natively on Node 26 through type stripping. Imports use explicit `.ts` extensions, and the code uses no enums or parameter properties (`erasableSyntaxOnly`). Nothing is transpiled for the API, the worker or the packages. Next.js transpiles the two shared packages for the web build.

### API layering (`apps/api/src`)

- `platform/`: config loading and validation, logger with redaction, clock, cookie parsing, sessions, CSRF, authorization guards, rate limiting, error mapping and request ids.
- `modules/<feature>/`: one module per feature, split into `repository` (SQL), `service` (orchestration and transactions) and `routes` (HTTP parsing, guards and response shaping). The features are catalog, pricing, inventory, cart, checkout, orders, returns, account, auth, users, reporting, notifications and payments (webhook).
- `adapters/`: the simulated payment gateway, the job queue writer and the audit log.
- `services.ts` is the composition root, and `app.ts` assembles the middleware in this order: request id → security headers → `no-store` → health → payment webhook (raw body) → JSON body (100 KB) → session → CSRF → routes → 404 → error handler.

### Web (`apps/web`)

- Pages are server components. They fetch through `lib/server/api.ts`, which is marked server-only. It forwards only the session and CSRF cookies and relays `Set-Cookie` headers back to the browser, but only from server actions.
- Mutations are server actions in `lib/actions/*`. Each one checks the user, or the permission for back-office actions, before calling the API. The API applies the same checks again.
- `proxy.ts` (formerly `middleware.ts`) redirects visitors without a session cookie away from `/account`, `/admin` and `/checkout`. It is a UX shortcut, not the authorization boundary.
- `/api/*` is rewritten to the API, so the browser only sees one origin. CSV report downloads use this path.

## Request flow: placing an order

1. The checkout page loads options (addresses, shipping methods, simulated payment methods) and renders `CheckoutForm`.
2. The form asks for a quote through `quoteAction` whenever the destination or shipping method changes. Each quote is tied to the request it priced.
3. `placeOrderAction` sends the confirmed total (`expectedTotalMinor`) and an idempotency key. The key is generated once per page view and reused on retries.
4. The API runs `POST /api/checkout` in two steps:
   - **Transaction 1:** claim the idempotency key (a replay returns the original order); re-price the cart, with a conflict if the total changed; reserve stock with a guarded `UPDATE`; create the order in `pending_payment`; clear the cart.
   - **Authorization:** request it from the simulated gateway.
   - **Transaction 2:** settle the outcome. An approval marks the order `paid`. A review leaves it pending and enqueues `payment.reconcile`. A decline cancels the order, releases stock, restores the cart and returns HTTP 402.
5. Notification jobs are written in the same transaction as the state change (a transactional outbox). The worker then delivers them to the local `email_log` table.

## Security controls in the baseline

| Area | Control |
| --- | --- |
| Network | API and web bind to `127.0.0.1`. A non-loopback API bind requires an explicit opt-in flag. |
| Configuration | Validated with zod at startup. Production requires a webhook secret and https origins, and refuses `SECURE_COOKIES=false`. No secret has a default value; outside production the webhook secret is random for each process. |
| Sessions | 256-bit random token in an HttpOnly, SameSite=Lax cookie. Only its SHA-256 hash is stored. Idle and absolute expiry apply. The session rotates on login, and changing the password revokes other sessions. Production uses `Secure` cookies with `__Host-` names. |
| CSRF | The `Origin` header, when present, must be in the allowlist. State-changing requests must be JSON. When a session exists, `X-CSRF-Token` must match the session's synchronizer token. |
| Authentication | scrypt hashes (N=2^15), with rehash on login when parameters change. A dummy hash is verified for unknown emails. Accounts lock for 15 minutes after 5 failures. Login and registration are rate-limited. |
| Authorization | Role → permission map in `domain/customers.ts`. Route guards (`requireUser`, `requireStaff`, `requirePermission`) are applied. Customer queries are scoped by owner id, and other customers' records return 404. |
| Input | Every body, query and path parameter is parsed with a zod schema. SQL uses bound parameters only, and `LIKE` patterns are escaped. |
| Output | JSON only. The API CSP is `default-src 'none'`, with `X-Content-Type-Options`, `frame-ancestors 'none'` and `Cache-Control: no-store`. CSV cells that start with formula characters are prefixed. |
| Web headers | CSP, `X-Frame-Options: DENY`, `nosniff`, referrer policy, permissions policy, HSTS in production, no `X-Powered-By`. |
| Redirects | `returnTo` accepts same-site relative paths only (`lib/safe-redirect.ts`). |
| Payment webhook | Verified with HMAC-SHA256 over `timestamp.body` and a constant-time comparison. Requests outside a 300-second tolerance are rejected. Only a payment that is still pending is resolved, so a repeated event is ignored. |
| Logging | pino redacts cookies, authorization headers, passwords, tokens and email addresses. |
| Dependencies | Exact pinned versions, `ignore-scripts=true`, `engine-strict=true`. |

### Known limitations and follow-ups

- **Script CSP:** the web CSP allows `'unsafe-inline'` for scripts because Next.js injects inline bootstrap scripts. Removing it requires nonce-based CSP, which forces dynamic rendering for every page.
- **Client IP:** the web server forwards only the last `X-Forwarded-For` hop to the API. This assumes Next.js appends the connecting address. Behind another proxy, the API's `trust proxy` setting (`loopback`) and this behavior need to be reviewed together.
- **Rate limits:** limits are held in memory, so they reset on restart and are not shared between processes.
- **Database:** SQLite runs in WAL mode with `BEGIN IMMEDIATE` transactions. Concurrency tests run on one event loop, so they exercise the guarded updates but not true parallel writers.

## Data model

There are 26 tables in `db/migrations/001_initial_schema.sql`, all `STRICT`. Money is always stored as integer minor units.

- **Identity:** `users`, `sessions`, `addresses`, `audit_log`.
- **Catalog:** `categories` (a tree), `products`, `variants`.
- **Inventory:** `warehouses`, `stock_levels` (with `CHECK reserved <= on_hand`), `inventory_adjustments` (an append-only ledger).
- **Pricing:** `promotions` (percent, amount or free shipping; stackable or exclusive; code or automatic).
- **Carts:** `carts` (owned by a user or an anonymous session), `cart_lines`.
- **Orders:** `orders`, `order_lines`, `order_events`, `payments`, `idempotency_keys`, `order_sequence`.
- **Returns:** `returns`, `return_lines`, `return_sequence`.
- **Messaging and jobs:** `notifications`, `email_log`, `jobs` (unique `dedupe_key`), `report_snapshots`.

### State machines (`packages/domain`)

- **Order:** `pending_payment → paid → picking → shipped → delivered`. Cancellation is allowed from `pending_payment`, `paid` and `picking`, each by a permitted actor.
- **Return:** `requested → approved → received → refunded`, or `requested → rejected` or `cancelled`. Returns are eligible within 30 days of delivery, and final-sale items are excluded.

## Background jobs

| Type | Trigger | Effect |
| --- | --- | --- |
| `notification.dispatch` | Outbox row written with a state change | Renders a template and records the delivery in `email_log` |
| `payment.reconcile` | Payment placed in review | Resolves the simulated review to approve or decline (the order is paid, or cancelled and its stock released) |
| `shipment.tracking` | Order shipped | Advances simulated carrier events up to delivery |
| `stock.low_scan` | Scheduler | Raises staff notifications for stock below its reorder point |
| `report.daily_sales` | Scheduler | Stores the previous day's sales snapshot |
| `sessions.purge` | Scheduler | Deletes expired sessions |

Jobs are claimed atomically with `UPDATE … RETURNING`. Failures retry with exponential backoff up to 5 attempts, and stale claims are recovered.
