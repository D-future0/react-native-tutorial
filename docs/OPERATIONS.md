# Shoppi operations

## Service inventory

| Service | Repository directory | Operational dependencies |
| --- | --- | --- |
| Native/web client | `e-commerce-app` | EAS, app stores, API base URL, Expo push service for native notifications |
| REST API | `e-commerce-backend` | PostgreSQL, Cloudinary for profile images, Expo Push API, hosting provider |
| Public website | `shoppi-web` | Website hosting, API URL for public product detail pages, Android/iOS association environment values |

Record production URLs, provider dashboard links, on-call owner, escalation
contact, and recovery access in the team's approved internal runbook. Do not
put credentials or recovery codes in this repository.

## Routine checks

- Check the backend's public `GET /products` response and database connectivity.
  The repository does not currently define a dedicated health/readiness
  endpoint; do not treat a generic root response as proof the database and
  background work are healthy.
- Check hosting logs for API errors, latency, restarts, and failed migrations;
  PostgreSQL capacity, connection saturation, and backup completion; and
  Cloudinary upload and cleanup errors.
- Check notification outbox backlog, failed delivery rows, Expo ticket/receipt
  failures, and inactive or stale device registrations. A successful Expo
  receipt does not prove a user viewed a notification.
- Check avatar cleanup queue retries and storage usage. The backend has retry
  workers, but operators must still investigate persistent failures.
- Check website deployment health and that both Android/iOS well-known
  association endpoints return valid HTTPS responses for the configured
  domain.
- Periodically restore a database backup into an isolated environment and
  verify the recovery procedure; a successful backup job alone does not prove
  recoverability.

Configure provider-native alerts for API availability/error rate, database
capacity/connection saturation, deployment/migration failure, backup failure,
and sustained notification or avatar-cleanup backlog. Thresholds and alert
routes must be set by the service owner and tested; no specific monitoring
vendor or alert threshold is asserted by this repository.

## Credentials and access

- Store production secrets in the relevant hosting/EAS secret manager. Limit
  access to operators who need it and rotate credentials after suspected
  exposure or staff changes.
- Keep `JWT_SECRET`, database URLs, Cloudinary API secret, Expo access token,
  signing credentials, Apple credentials, and service-account JSON out of app
  bundles, logs, issue reports, and Git.
- `EXPO_PUBLIC_*` variables are public build-time configuration, not secrets.
- Keep Android package name, iOS bundle identifier, signing certificates, EAS
  project, store application records, and website association values aligned.
- Use separate development, preview/staging, and production credentials and
  databases. Never test destructive changes against production.

## Data and migrations

- Take and verify a restorable database backup before production migrations.
- Use `prisma migrate deploy` for existing migrations; review SQL and test it
  against a production-like staging copy first. Do not use `migrate dev`,
  `migrate reset`, or the catalog seed script in production.
- Prefer backward-compatible expand/migrate/contract changes. Follow
  [ROLLBACK.md](./ROLLBACK.md) for incidents.
- Do not manually delete order, account, notification, or delivery rows to
  clear a queue. Use an approved, auditable retention/deletion process.
- Confirm the approved data retention and privacy contacts described in
  [PRIVACY-POLICY.md](./PRIVACY-POLICY.md); the repository does not currently
  define a complete retention schedule or public account deletion workflow.

## Incident response

1. Assign an incident lead and record time, affected service, release, scope,
   and customer impact.
2. Preserve relevant provider logs and redact credentials, tokens, addresses,
   email addresses, and other personal data from shared incident notes.
3. Determine whether the cause is application, database, hosting, network,
   Cloudinary, Expo push, or store delivery.
4. Mitigate using the least disruptive safe action and follow
   [ROLLBACK.md](./ROLLBACK.md) for release or database recovery.
5. Verify recovery with synthetic/test accounts and public service checks.
   Never use a customer account or order for an unapproved test.
6. Notify affected users and authorities when required by applicable policy
   and law. The responsible operator determines notification obligations.
7. Record root cause and corrective actions; update release tests and
   operational procedures.

## Maintenance

- Review dependency/security updates and Expo SDK compatibility before
  upgrading. Run the release checks in [RELEASE.md](./RELEASE.md).
- Review staff access, hosting permissions, database users, and secret
  rotation periodically.
- Re-verify store links, app association files, notification behavior, backups,
  and restore procedures after provider or domain changes.
