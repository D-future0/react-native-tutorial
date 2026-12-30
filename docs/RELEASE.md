# Shoppi release procedure

This document describes the coordinated release of the Expo app, NestJS API,
and Next.js website. Treat the hosting dashboards and EAS as the source of truth
for production configuration; do not commit production credentials.

## Versioning

- The app's user-facing version is `expo.version` in `e-commerce-app/app.json`.
  It is currently `1.0.0`.
- `e-commerce-app/eas.json` uses EAS remote app versioning
  (`appVersionSource: "remote"`) and automatically increments production builds.
  Confirm the remote Android `versionCode` and iOS `buildNumber` before each
  store submission.
- The backend and website have package versions, but no automated coordinated
  release versioning. Record their deployed commit SHA and deployment URL in
  the release record.
- Follow semantic versioning for user-visible app releases: patch for fixes,
  minor for backward-compatible functionality, and major for breaking changes.
  Store platform build numbers must still increase independently.

## Release gates

1. Confirm the release commit, review the diff, and ensure no secrets, local
   environment files, service-account JSON, signing keys, or production data
   are staged.
2. Confirm production environment variables in EAS and each hosting provider.
   `EXPO_PUBLIC_*` values are embedded in the client bundle and are not secrets.
   Keep JWT, database, Cloudinary, Expo push, and signing credentials on their
   respective server/provider only.
3. Run the app tests, type check, and lint; run backend tests, end-to-end tests,
   build, and lint; run website type check, lint, and production build. Record
   results and the exact commit in [TEST-REPORT.md](./TEST-REPORT.md).
4. Apply database migrations in a staging environment first. Confirm backup
   recovery procedures before any production migration that could alter or
   remove data.
5. Verify staging login/session rotation and logout, product browsing, order
   creation/idempotent recovery, staff order transitions, avatar upload/delete,
   notification inbox and device deactivation, website product pages, and
   Android/iOS deep-link association files.
6. Build and test internal/preview native binaries on physical Android and iOS
   devices. Native config, icon, splash, and module changes require a new
   binary; an OTA JavaScript update cannot change them.

## Deployment sequence

Deploy backward-compatible backend changes before clients that depend on them.
For schema changes, use expand/migrate/contract: deploy additive schema changes,
deploy code compatible with old and new schemas, migrate data if required, and
only remove obsolete schema in a later release after old app versions no longer
depend on it.

1. Take or verify a restorable PostgreSQL backup.
2. Deploy the backend from `e-commerce-backend` using the configured hosting
   provider. Run `pnpm install --frozen-lockfile`, `pnpm run build`, and
   `pnpm exec prisma migrate deploy` as appropriate for that provider's build
   and release process. Never run `prisma migrate dev` against production.
3. Verify the public catalog endpoint (`GET /products`), an authenticated
   endpoint with a valid test account, and backend logs before continuing.
4. Deploy `shoppi-web` with its production environment variables. Verify the
   landing page, product fallback pages, and both HTTPS verification endpoints:
   `/.well-known/assetlinks.json` and
   `/.well-known/apple-app-site-association`.
5. Build the native app from `e-commerce-app`:

   ```bash
   npx eas-cli build --platform android --profile production
   npx eas-cli build --platform ios --profile production
   ```

   Submit only after review and device smoke tests:

   ```bash
   npx eas-cli submit --platform android --profile production
   npx eas-cli submit --platform ios --profile production
   ```

   Store submission and release are separate operations. Use staged/gradual
   rollout where the store supports it.
6. Record app version/build numbers, backend and web commit SHAs, migration
   names, EAS build IDs, store rollout percentage, test evidence, and operator
   in the release record.

## Post-release checks

- Verify catalog, login/refresh/logout, account-scoped order history, and a
  test checkout using a controlled test account. Checkout creates demo orders;
  it does not collect payment.
- Verify notification delivery/inbox and check backend/database/provider logs.
- Verify deep links open only supported product/order routes and that private
  order data remains account-scoped.
- Monitor error rates, API availability, database capacity, migration status,
  image upload/cleanup, and notification backlog. Follow
  [OPERATIONS.md](./OPERATIONS.md) and [ROLLBACK.md](./ROLLBACK.md) if checks
  fail.
