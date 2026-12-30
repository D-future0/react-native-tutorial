# Shoppi test report

This is the release evidence record. A command being listed is not evidence it
passed. Attach CI links or paste concise command output, and record the exact
commit and environment for every release candidate.

## Release candidate record

- **Release/version:** `1.0.0` app configuration; this is not a store release approval
- **Commit SHA:** `695ff77` (tests ran against the working tree, not a clean checkout)
- **Test date and operator:** 2026-12-30; Copilot coding assistant
- **Environment/backend build:** Local app test environment; no production customer data
- **EAS build IDs / store track:** [fill in]

The working tree had an uncommitted `e-commerce-app/app.json` change and
uncommitted documentation when these checks ran. The results below cover the
app's current working-tree state only.

## Automated checks

| Component | Command | Result / evidence |
| --- | --- | --- |
| App tests | `npm test` from `e-commerce-app` | **PASS** — 31 test files, 171 tests (2026-12-30) |
| App type check | `npx tsc --noEmit` from `e-commerce-app` | **PASS** (2026-12-30) |
| App lint | `npm run lint` from `e-commerce-app` | **PASS** (2026-12-30) |
| Backend unit/integration tests | `pnpm run test` from `e-commerce-backend` | [not run for this release] |
| Backend end-to-end tests | `pnpm run test:e2e` from `e-commerce-backend` | [not run for this release] |
| Backend build/lint | `pnpm run build` and `pnpm run lint` | [not run for this release] |
| Website lint/type check/build | `npm run lint`, `npm run typecheck`, `npm run build` from `shoppi-web` | [not run for this release] |
| Database migrations | `pnpm exec prisma migrate deploy` against staging | [not run for this release] |

For a focused app check, `npm test -- src/features/lib/api-client.test.ts` runs
the API-client tests only. Do not report a focused test as the full app suite.

## Physical-device evidence

Record model, OS version, build ID, steps, expected result, actual result,
evidence link, and pass/fail for each device. Do not include account
credentials, access tokens, or customer data in screenshots.

| Platform/device | Scenarios | Result / evidence |
| --- | --- | --- |
| Android physical device | Install, launch/icon, safe-area navigation, sign-in/refresh/logout, bag/checkout, order, push, deep links, offline behavior | [not run for this release] |
| iPhone physical device | Install, launch/splash, safe-area navigation, sign-in/refresh/logout, bag/checkout, order, push, deep links, offline behavior | [not run for this release] |
| Web browser (if in scope) | Sign-in, storage behavior, checkout recovery, privacy notice, product and association pages | [not run for this release] |

## Release smoke-test checklist

- [ ] Browse and search products; verify cached catalog and offline messaging.
- [ ] Verify bag persistence and refreshed prices/stock.
- [ ] Verify login, session refresh, logout, and account switch behavior.
- [ ] Submit a test order; verify backend totals, stock, account ownership, and
  idempotent recovery after an ambiguous response.
- [ ] Verify staff-only order transitions with a dedicated test account.
- [ ] Verify profile photo upload, replacement, and deletion.
- [ ] Verify notification permission, device registration/deactivation,
  authenticated inbox, and status routing.
- [ ] Verify website landing/product pages and both app-association endpoints.
- [ ] Verify icon, splash, keyboard behavior, and system-navigation safe areas
  on physical Android and iOS builds.
- [ ] Attach logs/screenshots without secrets or personal data; record known
  limitations and release approval.
