# CommerceHub

CommerceHub is a synthetic e-commerce operations platform: a storefront, customer accounts, a back office for staff, an HTTP API and a background job worker. It exists to support authorized, local evaluation of static analysis tooling. All data is generated, and payments, email and shipment tracking are simulated. It is not intended to be deployed.

## Safe usage

- Run it only on your own machine. Every service binds to `127.0.0.1` by default, and the API refuses to bind elsewhere unless `ALLOW_NON_LOOPBACK_BIND=true` is set explicitly.
- Do not deploy it, expose it publicly or connect it to real payment, email or identity providers. The platform (the npm workspaces) makes no outbound network calls. The auxiliary packages under `services/` and `tools/` are never installed or run.
- All people, addresses, products and orders are fictional. Email addresses use the reserved `.test` domain.
- Never put real credentials in `.env`. No configuration value has to be a real secret for local use.

## Prerequisites

- Node.js 26 or later (`.nvmrc`); the project uses built-in TypeScript type stripping and `node:sqlite`.
- npm 11 or later.
- macOS or Linux. Windows may work, but it has not been tested.

No database server, Docker or browser tooling is required.

## Getting started

```sh
npm ci                # installs dependencies; install scripts are disabled in .npmrc
cp .env.example .env  # optional; every value has a safe default
npm run db:reset      # creates .data/commerce-hub.sqlite with deterministic synthetic data
npm run dev           # API on :4000, web on :3000, job worker; Ctrl+C stops all three
```

Open http://127.0.0.1:3000.

`db:reset` writes the demo sign-ins to `.data/demo-accounts.txt`, which only your user can read. There is one account per role: customer, support, merchandiser and operations admin. The password is generated on each seed unless you set `SEED_DEMO_PASSWORD`. Seeding is refused when `NODE_ENV=production`.

To start services individually, use `npm run dev:api`, `npm run dev:web` or `npm run dev:jobs`. To process due jobs once and exit, run `node jobs/src/main.js --drain`.

### Running a production build locally

```sh
npm run build
SECURE_COOKIES=false npm start --workspace @commerce-hub/web   # with `npm run dev:api` in another terminal
```

`next start` runs with `NODE_ENV=production`, which switches to `Secure` cookies with `__Host-` names. The API and the web app must agree on cookie names. When the API runs in development mode, set `SECURE_COOKIES=false` for the web app as shown above.

## Architecture

```
apps/web            Next.js 16 App Router: storefront, account area and back office.
                    Server components and server actions call the API through a
                    server-only client; the browser never talks to the API directly
                    except through the /api rewrite.
apps/api            Express 5 API: platform layer (config, sessions, CSRF, auth,
                    rate limits, errors), feature modules (catalog, cart, checkout,
                    orders, returns, inventory, pricing, reporting, users, account)
                    and adapters (simulated payment gateway, job queue, audit log).
jobs                Background worker: notifications, payment review, shipment
                    tracking simulation, low-stock alerts, report snapshots, cleanup.
db                  SQLite schema, migrations, connection and transaction helpers,
                    password hashing and the deterministic seed generator.
packages/domain     Pure business rules: money, pricing and promotions, cart limits,
                    order and return state machines, inventory, roles and permissions.
packages/contracts  Request schemas (zod), response types and the typed API client
                    shared by the web app and the tests.
scripts             Developer tooling: dev runner, isolation check, line counter.
services, tools     Auxiliary packages kept alongside the platform: a partner API,
                    a seller portal and a catalogue import CLI. They are not npm
                    workspaces. No command in this repository installs, builds,
                    tests or starts them, and their lockfiles are static snapshots.
```

See [docs/architecture.md](docs/architecture.md) for request flow, security controls and data model. See [docs/dependencies.md](docs/dependencies.md) for pinned versions and the reasons behind them.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run API, web and worker together on loopback |
| `npm run db:migrate` / `db:seed` / `db:reset` | Manage the local SQLite database |
| `npm run typecheck` | TypeScript checks (Node workspaces, then the Next.js app) |
| `npm run lint` | ESLint (typescript-eslint, Next.js core web vitals) |
| `npm test` | Vitest: domain, database, API integration, worker and web tests |
| `npm run test:coverage` | Tests with V8 coverage |
| `npm run build` | Production build of the web app |
| `npm run check:isolation` | Confirms startup and build paths only use workspace code, and that auxiliary packages are not installed and parse cleanly |
| `npm run loc` | Source and test line counts per area |
| `npm run verify` | Type check, lint, test, isolation check and build, in that order |

## Verification

`npm run verify` is the baseline check. API integration tests run against an in-memory SQLite database through supertest, so no ports are opened. [docs/baseline-verification.md](docs/baseline-verification.md) records the most recent results, what was checked manually and what was not covered.

Passing tests show the documented behavior works. They do not prove the application is free of defects.

## Limitations

- SQLite with a single writer suits local use only. Rate limits are kept in process memory.
- Payments, email and carrier tracking are simulated. The payment webhook endpoint verifies an HMAC signature, but no external provider ever calls it.
- There are no browser end-to-end tests. UI behavior is covered by component tests, an HTTP smoke test of rendered pages, and the API integration suite.
