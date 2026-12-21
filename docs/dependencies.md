# Dependencies

All versions are pinned exactly (`save-exact=true`), and `package-lock.json` is committed. Installs run with `ignore-scripts=true` and `engine-strict=true`. `npm ci` must be used for reproducible installs.

## Runtime

| Package | Version | Used by | Why |
| --- | --- | --- | --- |
| next | 16.5.3 | web | App Router, server actions, `proxy.ts`, Turbopack builds |
| react, react-dom | 19.3.1 | web | Required by Next 16. Uses `useActionState` and `useFormStatus`. |
| server-only | 0.0.1 | web | Makes the build fail if server modules are imported from client components |
| express | 5.3.0 | api | Promise-aware routing and error propagation in Express 5 |
| helmet | 9.0.0 | api | Security headers. The defaults are disabled and the policy is set explicitly. |
| zod | 4.6.7 | contracts, api | Validates request schemas and configuration |
| pino | 10.4.0 | api | Structured logging with path-based redaction |

The database uses Node's built-in `node:sqlite`, so there is no native driver dependency. Password hashing uses `node:crypto` scrypt, and ids and tokens use `node:crypto` random bytes.

## Development

| Package | Version | Notes |
| --- | --- | --- |
| typescript | 6.0.3 | TypeScript 7 was not chosen because typescript-eslint 8.76 and eslint-config-next 16.5 declare `typescript <6.1` as a peer. Type checking only; nothing is emitted. |
| eslint | 9.39.5 | The Next.js ESLint plugins do not support ESLint 10 yet. npm prints a deprecation notice for 9.x on install. |
| @eslint/js | 9.39.5 | Matches eslint |
| typescript-eslint | 8.76.0 | Flat config |
| eslint-config-next | 16.5.3 | `core-web-vitals`, applied to `apps/web` only. `next lint` was removed in Next 16, so the ESLint CLI is used. |
| vitest, @vitest/coverage-v8 | 5.1.2 | Two projects: `node` and `web` (jsdom) |
| supertest, @types/supertest | 7.3.2 / 7.2.1 | Runs API integration tests in process without opening ports |
| @testing-library/react, @testing-library/dom | 16.3.3 / 10.4.2 | Component tests |
| jsdom | 31.3.0 | Browser environment for web tests |
| @types/node, @types/express, @types/react, @types/react-dom | 26.6.12 / 5.0.6 / 19.3.4 / 19.3.0 | Type declarations |

## Status

The lockfile resolves 609 packages. `npm audit` reported **0 vulnerabilities** on 2026-12-21. `npm ls` marks three packages as extraneous: `@emnapi/runtime`, `@img/sharp-wasm32` and `tslib`. They are in the lockfile and came from the same install. `@emnapi/runtime` is an optional dependency of `sharp`, which Next.js uses for image optimization. Project code does not import any of them.

The auxiliary packages under `services/` and `tools/` declare their own dependencies and keep their own `package-lock.json`. Those lockfiles are not installed, and the root `npm audit` result above does not cover them.

Re-run `npm audit` before relying on these results, since advisories change over time.
