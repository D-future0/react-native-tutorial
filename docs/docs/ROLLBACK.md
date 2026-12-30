# Release rollback and recovery

**Review baseline:** GitHub main at [76d24c4](https://github.com/D-future0/react-native-tutorial/commit/76d24c416f5c8f48157e2285860b0c8043d3c433), reviewed 2026-12-30. Android production build 1.0.0 (versionCode 2) finished per developer-supplied EAS metadata; production artifact runtime, signer and publication are not verified.

Rollback decisions are incident actions. Name an incident lead, preserve
relevant logs, record timestamps and affected release identifiers, and avoid
actions that destroy evidence or customer data.

## Decide what to roll back

| Component | Preferred recovery |
| --- | --- |
| Native app | Pause or halt store rollout. If the defect is in JavaScript and the native runtime is compatible, publish a reviewed EAS Update only if the project has configured and tested that channel. Otherwise release a fixed, higher-version binary. |
| Backend | Redeploy the last known-good backend build only if it remains compatible with the current database schema and clients. Otherwise fix forward. |
| Website | Redeploy the last known-good website deployment and restore the corresponding environment configuration. |
| Database | Prefer a corrective, forward-only migration. Restore a backup only with incident-lead approval after assessing data loss and consistency across services. |

Mobile users may keep old binaries or receive an update after a delay. Do not
assume that rolling back a server deployment or publishing an OTA update
immediately changes every installed client.

## Immediate response

1. Pause store rollout and scheduled deployments. Disable a faulty background
   worker or provider integration only if the action is understood and does not
   strand critical work.
2. Capture the release version/build, affected commit SHA, timestamps, sample
   request IDs, relevant redacted logs, and scope of impact. Never copy access
   tokens, refresh tokens, passwords, full addresses, push secrets, or database
   credentials into the incident record.
3. Determine whether the failure is client, API, website, database/migration,
   push delivery, or a third-party dependency. Check service health, recent
   deploys, database connectivity, and migration state.
4. Choose the smallest safe recovery from the table above. Confirm schema and
   client compatibility before redeploying an older backend.
5. Re-run the affected smoke tests and verify account ownership, order totals,
   inventory, and idempotency before resuming traffic or store rollout.
6. Communicate customer impact and next steps through the established support
   channel. Record actions and follow-up work in the incident tracker.

## Database incident cautions

- Do not edit Prisma's applied migration history manually.
- Do not run `prisma migrate reset`, `prisma db push`, or seed scripts against
  production as rollback techniques. The seed script replaces the catalog.
- A schema migration may not be reversible after writes have used the new
  schema. Prefer a tested forward migration.
- Before restoring a backup, identify the recovery point and likely loss of
  orders, account changes, notification records, or inventory movements since
  that backup. Obtain authorization from the incident lead and database owner.
- After recovery, reconcile catalog stock and order records against the
  authoritative database and report any data loss.

## Recovery closure

Close the incident only after service checks pass, customer-facing effects are
understood, and monitoring remains stable for the agreed observation period.
Document root cause, timeline, data impact, recovery steps, and preventive
actions. Update [TEST-REPORT.md](./TEST-REPORT.md) if a release check or test
was missing or ineffective.


## Current recovery reference and constraints

Production candidate: build 03a6951e-ba20-46c8-b405-a08f42df65d1, versionCode
2, EAS-reported commit 695ff774. Preview build history is listed in
TEST-REPORT.md. The developer's 22 preview checks passed but exact tested
APK ID and signer are not recorded. Do not assume the newest preview APK is
necessarily the last-known-good artifact. Retrieve a proven artifact privately,
record its hash, signer, test evidence, and retain securely.

For Android recovery, prefer a forward rebuild of proven source using a
higher versionCode than any distributed build. Android version downgrades
may be blocked; avoid uninstalling/clearing app data because offline revocation
credentials and pending checkout can be lost. If a future Play rollout is
halted, users who already updated are not automatically downgraded. OTA
capability is not configured or verified here.

The prior native crash happened before React Native JS initialized because
WorkManager/Room reflection could not find WorkDatabase_Impl's constructor.
Check `adb logcat -b crash -d` and preserve the two configured R8 keep rules
documented in RELEASE.md; do not remove background-task support.

### Order, device and avatar consistency

- Recover an ambiguous order by GET /orders/idempotency/:key using the original
  owning account. Retry the exact same request/key only when appropriate;
  never generate a new key for a lost response or manually reset stock.
  OrderIdempotency scopes user/key and records requestHash and orderId in
  the business transaction.
- Preserve NotificationOutbox, Notification and NotificationDelivery rows.
  Expired leases can be reclaimed. Do not bulk reset failed delivery rows:
  lost acknowledgments can mask a successful send. Inbox is authoritative
  independently of delivery.
- Preserve AvatarAssetCleanup and check current avatar reference/operation
  before any deletion; avoid deleting an active asset.
- Logout revokes refresh session family; an already-issued access JWT can
  remain valid until expiry. Credential compromise requires a separately
  approved revocation/rotation plan.
- Render free sleep pauses timers; distinguish cold start from persistent
  failure. Migration rollback and hosting rollback are separate actions.
  Do not use a seed/reset to recover production.

No recovery drill was performed in this review. Before distribution, validate
a restore into an isolated environment, document the recovery point and
estimated loss, test known-good APK compatibility and verify link association
certificates. Owner and recovery approvals: [confirm].
