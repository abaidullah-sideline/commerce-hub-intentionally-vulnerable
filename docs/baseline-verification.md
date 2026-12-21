# Baseline verification

Recorded on 2026-12-21 for the platform (the npm workspaces). The auxiliary packages under `services/` and `tools/` are not installed, built or tested; the isolation check only confirms they are not installed and that their sources parse. Results were last re-confirmed on 2026-12-21 with an unchanged outcome.

Environment: macOS (Darwin 25.5.0), Node.js 26.0.0, npm 11.12.1.

## Automated checks

`npm run verify` exited with status 0. It runs these steps in order:

| Step | Result |
| --- | --- |
| `npm run typecheck` | Pass. Two programs: the Node workspaces and scripts (`allowJs` + `checkJs`), then `apps/web`. |
| `npm run lint` | Pass, with 0 problems |
| `npm test` | Pass. 13 files and 176 tests (147 `node`, 29 `web`). |
| `npm run check:isolation` | Pass. 158 workspace source files, 4,937 traced build files, and 4 auxiliary packages (84 source files) checked for installation and syntax. |
| `npm run build` | Pass. Next.js 16.5.3 (Turbopack) built 29 dynamic routes plus the proxy. |

`npm audit` found 0 vulnerabilities.

### Tests by file

| File | Tests | Scope |
| --- | --- | --- |
| `packages/domain/test/money.test.ts` | 15 | Minor-unit arithmetic, basis-point rounding, proportional allocation |
| `packages/domain/test/pricing.test.ts` | 12 | Promotions, coupon rejection reasons, shipping thresholds, tax |
| `packages/domain/test/fulfilment.test.ts` | 17 | Cart limits, order and return state machines, refunds, stock allocation |
| `packages/domain/test/accounts-and-reporting.test.ts` | 15 | Permissions, password policy, lockout, templates, CSV cells, report ranges |
| `db/test/db.test.js` | 11 | Migrations, constraints, transactions and savepoints, password hashing, seed determinism |
| `apps/api/test/security.test.ts` | 26 | Configuration guards, cookies, headers, sessions, CSRF, authentication, rate limits, authorization, webhook signatures |
| `apps/api/test/shopping-flow.test.ts` | 18 | Catalog search, guest cart merge, coupons, checkout (approve, decline, review), idempotency, price-change conflict, stock contention |
| `apps/api/test/operations.test.ts` | 20 | Order transitions, returns and refunds, inventory adjustments, promotions, reports and CSV, user administration |
| `jobs/test/worker.test.js` | 13 | Claiming, retries and backoff, stale recovery, every handler, scheduler |
| `apps/web/test/safe-redirect.test.ts` | 11 | `returnTo` validation |
| `apps/web/test/set-cookie.test.ts` | 6 | Set-Cookie parsing, forwarded-for hop selection |
| `apps/web/test/format.test.ts` | 7 | Formatting and form-value parsing |
| `apps/web/test/components.test.tsx` | 5 | UI primitives, pagination links, `ActionForm` with a mocked server action |

### Coverage (`npm run test:coverage`, V8)

Across everything instrumented: 67.0% of statements, 56.9% of branches, 62.1% of functions and 68.9% of lines. Statement coverage by area (all files under each path):

| Area | Statements |
| --- | --- |
| `packages/domain` | 94.7% |
| `db/src` (including seed) | 88.3% |
| `apps/api/src` platform, adapters, app | 84.6% |
| `apps/api/src/modules` | 80.9% |
| `jobs/src` | 73.9% |
| `packages/contracts` | 32.2%; the typed client is used by web code, while API tests call HTTP directly |
| `apps/web/lib` | 19.0%; the pure helpers are covered, but server actions and the server-only client are not unit-tested |
| `apps/web/components` | 17.1% |
| `apps/web/app` | 0%; pages are covered only by the HTTP smoke test below |

## Manual smoke test

I built the web app and ran it with `next start` (`SECURE_COOKIES=false`) against the API in development mode, both on 127.0.0.1. Then I sent curl requests through the web origin, including the `/api` rewrite, and stopped both processes afterwards.

- **Anonymous:**
  - `/`, `/products`, a search, a product page, `/cart`, `/login` and `/register` returned 200.
  - `/account`, `/admin` and `/checkout` returned a 307 redirect to `/login?returnTo=…`.
  - An unknown path returned 404.
- **Response headers:** CSP, `X-Frame-Options: DENY`, `nosniff`, the referrer and permissions policies, and HSTS were present. `X-Powered-By` was absent.
- **Sign-in:** each demo role signed in through `POST /api/auth/login` with the CSRF token, and each request returned 200.
- **Operations admin:** all 10 back-office sections returned 200, as did product, customer, order and return detail pages, the new-product form, all account pages and checkout. A nonexistent product id returned 404. A sales report CSV returned 200 with `text/csv`. An inverted report date range showed a validation message instead of an error page.
- **Customer:** `/admin` returned 404. The customer's own order returned 200. Another customer's order returned 404.
- **Support:** orders and returns returned 200. Products, users and reports returned 404, which matches the permission map.
- **Logs:** neither process logged any error.

The worker ran with `node jobs/src/main.js --drain` against the seeded database and processed 3 due jobs (session purge, daily sales snapshot, low-stock scan) without error.

## Not covered

- Server actions were not called end to end from a browser, since there are no browser tests. The API endpoints behind them are covered by the integration suite, and `ActionForm` is tested with a mocked action.
- Client-side checkout interaction (quote refresh, placing an order from the form) was not exercised in a browser.
- No load, multi-process concurrency or long-running worker tests were run.
- No testing on Windows.

## Size

From `npm run loc`, which counts non-blank lines that are not comments:

| Area | Files | Source | Test |
| --- | --- | --- | --- |
| apps/api | 49 | 3,886 | 802 |
| apps/web | 64 | 3,399 | 170 |
| packages/domain | 17 | 1,089 | 462 |
| packages/contracts | 5 | 772 | 0 |
| db | 11 | 975 | 126 |
| jobs | 14 | 339 | 167 |
| scripts | 3 | 173 | 0 |
| root config | 2 | 63 | 0 |
| **Total** | **165** | **10,696** | **1,727** |

The table covers the platform. `npm run loc` also reports the auxiliary packages: `services/` (74 files, 1,675 lines) and `tools/` (9 files, 296 lines). Since the table was recorded, `scripts/` has grown to 199 lines with the extended isolation check; the repository total is 12,693 source lines.
