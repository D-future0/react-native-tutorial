# Shoppi test report

**Review baseline:** GitHub main at [76d24c4](https://github.com/D-future0/react-native-tutorial/commit/76d24c416f5c8f48157e2285860b0c8043d3c433), reviewed 2026-12-30. Android production build metadata is developer-supplied EAS output, not independent artifact inspection. No publication has been authorized.

This is the release evidence record. A command being listed is not evidence it
passed. Attach CI links or paste concise command output, and record the exact
commit and environment for every release candidate.

## Release candidate record

- **Release/version:** `1.0.0` app configuration; this is not a store release approval
- **Commit SHA:** `695ff77` (repository-recorded tests ran against the working tree, not a clean checkout)
- **Test date and operator:** 2026-12-30; Copilot coding assistant (as recorded in GitHub; not independently rerun in this review)
- **Environment/backend build:** Local app test environment; no production customer data
- **EAS production build ID / store track:** 03a6951e-ba20-46c8-b405-a08f42df65d1; store AAB generated, not submitted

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

## EAS build history — developer-provided CLI evidence

All rows reported finished; SDK 58.0.0 and version 1.0.0. Times are from the
developer's CLI, assumed WAT; date format normalized. EAS fingerprints are
build fingerprints, not Android signing certificate fingerprints or SHA-256
artifact hashes. Archive download URLs and operator identity omitted from
this repository-safe report; retrieve archives in the authorized EAS dashboard.

| Build ID | Profile / type / versionCode | Reported source SHA | Start → finish | EAS fingerprint |
| --- | --- | --- | --- | --- |
| 03a6951e-ba20-46c8-b405-a08f42df65d1 | production / store AAB / 2 | 695ff77493f3d223dd01ad1740495370cc26bbeb | 2026-12-30 17:22:16 → 17:39:37 | 7d63c555db0009717f434bef4de30901b2b9b5d4 |
| cd3198d2-7358-4912-ab26-16c57ffb58de | preview / internal APK / 1 | c290947c175b47afa75d9ab50a6dba0779a78eaa | 2026-12-29 10:12:06 → 13:30:09 | aa3b4273ff7cf0a7b01ec9e8c5a8be01205d169d |
| 8eab189c-a11e-4cda-bf7d-c7d32a038cdf | preview / internal APK / 1 | c290947c175b47afa75d9ab50a6dba0779a78eaa | 2026-12-22 11:06:22 → 14:30:04 | 356cfbc794eae66df60fa65751fe68bf358a3524 |
| f4ee6cac-0e2d-48a9-842a-a0e45c455be6 | preview / internal APK / 1 | c290947c175b47afa75d9ab50a6dba0779a78eaa | 2026-12-16 14:54:07 → 19:40:17 | a5f379e49393088eb22a4ba244d77853b45173b1 |

Different fingerprints under the same reported commit establish that the build
inputs need not be identical; they do not identify which files differed.
Fingerprint, commit and version metadata alone do not establish a clean
checkout or the tested device artifact. The AAB manifest, signing digest,
file checksum, uploaded configuration and runtime remain unverified.

## Physical-device evidence

Record model, OS version, build ID, steps, expected result, actual result,
evidence link, and pass/fail for each device. Do not include account
credentials, access tokens, or customer data in screenshots.

| Platform/device | Scenarios | Result / evidence |
| --- | --- | --- |
| Android physical device | Prior preview APK release validation | **22/22 reported PASS**; exact preview build ID, device model/OS and artifact hash not confirmed; AAB-derived APK not yet tested |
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


## Prior standalone Android preview: 22/22 passes reported by developer

| ID | Scenario | Result |
| --- | --- | --- |
| A01 | Force-close and relaunch three times | PASS |
| A02 | Restart phone and launch | PASS |
| A03 | Switch Wi-Fi and mobile data | PASS |
| A04 | Background and foreground app | PASS |
| A05 | Log in existing account | PASS |
| A06 | Session persists after relaunch | PASS |
| A07 | Place test order and view history | PASS |
| A08 | Upload profile image | PASS |
| A09 | Location permission/address retrieval | PASS |
| A10 | Camera/gallery permission | PASS |
| A11 | Sensitive screen capture protection | PASS |
| A12 | Background order recovery | PASS |
| A13 | Grant notification permission | PASS |
| A14 | Confirm Expo push token registration | PASS |
| A15 | Receive foreground notification | PASS |
| A16 | Receive background notification | PASS |
| A17 | Receive notification while normally closed | PASS |
| A18 | Tap order notification and navigate | PASS |
| A19 | Valid HTTPS product link opens app | PASS |
| A20 | Protected order link while logged out | PASS |
| A21 | Resume pending navigation after login | PASS |
| A22 | Invalid/unauthorized link safely handled | PASS |

These results apply to the developer's reported tested preview APK, not all
three listed APKs. Normally closed does not establish Android force-stop
delivery. The December 22 crash trace showed AndroidX Startup / WorkManager
failing to instantiate WorkDatabase_Impl. Subsequent launch and 22 checks
were reported passed after keep rules were added. Current main retains the
rules and removes the duplicate plugin. Production-equivalent native testing
remains pending.

## Historical deployed backend/link evidence (developer transcripts)

- GET / returned Hello World; GET /products returned the seeded catalog;
  anonymous GET /auth/me returned 401.
- Login and authenticated profile succeeded. Refresh token rotated; logout
  returned 204; revoked refresh token rejected with 401.
- Same idempotency key recovered same order ID, stock unchanged on replay;
  altered payload returned 409. Stock 19 → 17 was explained by two intentional
  orders, not evidence of a duplicate replay or a controlled single-order
  stock test. Re-run a controlled one-order test before public release.
- Association files returned HTTPS 200 JSON with Android matching the
  reported EAS keystore certificate at the time. Apple file alone does not
  demonstrate iOS device link verification.
- Earlier expo-doctor output: 20/20. Current GitHub test report records 171
  tests from 31 files, typecheck and lint passed on a working tree. Do not
  substitute the earlier 169-test count or imply that the AAB was tested.

## Final acceptance decision

Production build generation and versionCode 2: confirmed by developer EAS
history. Source revision reported by EAS: confirmed as listed, clean uploaded
source not confirmed. Preview physical-device validation: passed by report.
No independently executed tests this documentation revision. Pending:
production AAB artifact verification and on-device test, exact release
provenance, fresh backend/web tests on safe staging, migration/restore evidence,
account deletion, privacy/contact and Data safety approvals. No store release
or iOS distribution. Release sign-off: [owner and approved date].
