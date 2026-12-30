# Changelog

**Review baseline:** GitHub main at [76d24c4](https://github.com/D-future0/react-native-tutorial/commit/76d24c416f5c8f48157e2285860b0c8043d3c433), reviewed 2026-12-30. Android production build metadata is developer-supplied EAS output, not independent artifact inspection. No publication has been authorized.

This tracks engineering release candidates and published releases separately.
Record actual shipment dates only after authorized store publication.

## 1.0.0 — Android production candidate, 2026-12-30 (unpublished)

- EAS finished Android store AAB build 03a6951e-ba20-46c8-b405-a08f42df65d1;
  versionCode 2, SDK 58.0.0, reported source 695ff77493f3d223dd01ad1740495370cc26bbeb;
  elapsed 17m 21s. Artifact/runtime, signer and clean-source verification pending.
- Three preview APK builds finished (versionCode 1; see TEST-REPORT.md).
  Developer reported 22/22 physical Android tests passed on a preview APK.
  Latest repository-recorded app checks: 171 tests in 31 files, lint and
  TypeScript pass on the working tree, not independently rerun here.
- Major training features: catalogue/search, persistent bag, online demo
  checkout, atomic stock/idempotency recovery, authentication/rotating refresh
  tokens, account-scoped order history, optional location suggestion and
  compressed profile photos, public offline cache, foreground/background
  recovery, OS notification permission/FCM and authenticated notification
  inbox, safe links and protected pending redirect, sensitive screen capture
  protection, staff order status transitions.
- Dec 29 source updates (695ff77): Expo dependencies, cart accessibility,
  friendly network and server errors, Firebase client config, icon/splash.
- Dec 30 source updates (76d24c4): eight documentation files and removal of
  duplicate expo-build-properties entry; native R8 keep rules retained.
- HTTPS link host: shoppi-web.vercel.app; backend reported on Render free.
  App store submission and iOS signing remain deferred.

## Known gaps / unreleased follow-ups

- Complete actual production-equivalent APK validation and artifact provenance.
- Account deletion in-app/external resource, retention, policy/contact and
  privacy/SDK disclosure approval.
- Render free service sleep interrupts process-based notification and avatar
  cleanup workers; deploy continuously available workers for real commerce.
- Browser CORS needs review for Idempotency-Key and X-Device-Name;
  web storage is not equivalent to native SecureStore.
- Update stale deep-link domain references in README files; verify final
  distribution certificate. Promotion and payments are not implemented.

## Published release history

No published production release entries. Do not infer a store release from
the generated AAB.
