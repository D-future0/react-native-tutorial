# Release rollback and recovery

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
