# Google Play Data safety working inventory

**Review baseline:** GitHub main at [76d24c4](https://github.com/D-future0/react-native-tutorial/commit/76d24c416f5c8f48157e2285860b0c8043d3c433), reviewed 2026-12-30. Android production build 1.0.0 (versionCode 2) finished per developer-supplied EAS metadata; production artifact runtime, signer and publication are not verified.

**Status: engineering draft, not a completed Play declaration.** Google Play's
questions and definitions can change. The responsible publisher must review the
current Console form for the exact production build, SDK behavior, backend
configuration, and third-party SDK/service terms before submission.

This inventory is based on the repository's documented implementation. It is
not a legal determination of whether data is "collected," "shared," optional,
or required under Play's definitions.

| Data category / example | Why Shoppi handles it | Relevant service/storage | Before submission |
| --- | --- | --- | --- |
| Email address | Account sign-in and account association | Shoppi backend/database | Confirm retention, deletion, and security answers |
| Password | Account authentication | Sent to backend; bcrypt hash stored | Do not describe the password as stored in plaintext |
| Order details and delivery address (no separate user name field in reviewed schema) | Fulfill and display customer-created orders | Shoppi backend/database | Confirm whether any fulfillment party receives address data |
| User-generated content: profile photo | Display an optional avatar | Device picker/camera, backend, Cloudinary | Confirm provider terms, retention, deletion, and upload behavior |
| App activity/order history | Create and display orders and statuses | Shoppi backend/database | Confirm retention and whether operational logs include identifiers |
| Device or other identifiers: Expo push token, platform, session/device metadata | Authenticate sessions and route order notifications | Shoppi backend, Expo push service, device | Confirm exact Play category and disclosure for the release |
| App interactions/preferences and local bag/cache | Provide saved bag, settings, and offline catalog | Local device storage | Verify platform declaration requirements and web is not a Play build |
| Approximate/precise location | Optional address suggestion initiated by user | Device location API | Current app documentation says coordinates are not stored or sent; verify implementation and permissions in release binary |
| Diagnostics | No analytics/crash-reporting SDK is established by the reviewed manifests | Verify production build and provider dashboards | Recheck for newly added SDKs or provider-side collection |

The backend stores push revocation secrets and refresh tokens as hashes. Public
product data is cached locally. Authentication and order query data are not
persisted in the React Query cache, but order data is stored server-side and a
pending checkout recovery record can contain the delivery address. Native
builds use SecureStore for that record; web storage is not equivalent to native
secure storage.

## Required release review

- [ ] Inventory every SDK and service in the final app binary, including
  transitive SDKs and provider-side collection.
- [ ] Confirm the exact data transmitted to Shoppi, Cloudinary, Expo, hosting,
  database, and any fulfillment providers.
- [ ] Confirm collection purposes, optionality, retention, deletion, encryption
  in transit/at rest, access controls, and sharing for each relevant category.
- [ ] Confirm location behavior and permission prompts on physical Android
  devices.
- [ ] Ensure the Play Console form, privacy notice, and in-app behavior agree.
- [ ] Re-review whenever SDKs, endpoints, permissions, providers, or data flows
  change.


## Candidate category mapping and processor review

This is not a finalized form. Email/user IDs and credentials are transmitted
for account management; order contents/prices/status/history and confirmed
addresses reach the API when submitted; profile photo is optional and uploaded
to Cloudinary; Expo push token, platform, device registration and order/recipient
routing identifiers reach the backend and Expo/FCM when registration succeeds.
Assess each category and purpose in the actual Play form, including applicable
purchase-history categorization for demo orders. No card/payment flow is
identified. The server stores account IDs, email, bcrypt password hash, order
data, hashed refresh/revocation credentials, push registrations, inbox and
delivery metadata. Staff order management can expose order data and email
only through staff authorization; review current staff access.

Local bag, theme and public product cache are not off-device collection by
themselves. Location is optional; source calls getCurrentPositionAsync with
high accuracy and reverseGeocodeAsync. Raw coordinates are not intentionally
sent to Shoppi API, but check platform geocoding/SDK transfers before answering
location questions. An accepted address is sent in order data and persisted.
No background location is implemented. Verify merged manifest/transitive SDK
permissions, optional notification/camera/gallery access and microphone false
configuration.

| Provider / data flow | Unverified items |
| --- | --- |
| Render API, PostgreSQL | Request logs/IP metadata, database encryption, regions, backup retention |
| Cloudinary | Photo access URLs, deletion, storage/caches, terms |
| Expo push / FCM | Registration identifiers, diagnostics, ticket/receipt records, subcontractors |
| Vercel link website, external product images | Request metadata and logs; site does not fetch private order details |
| OS geocoding / platform services | Off-device coordinates or diagnostics |

Record data categories, required/optional choices, purpose, collection/sharing
and ephemeral processing; assess the applicable service-provider exception
rather than treating all provider transfers as either sharing or not sharing.
No dedicated ad or crash/analytics integration established in reviewed
dependencies; transitive SDK behavior is unverified. HTTPS configured by
developer report; verify every off-device path before claiming encryption in
transit. No at-rest encryption attestation from this review.

## Account deletion is a release gate

No complete deletion workflow identified. Google Play requires a discoverable
in-app deletion path and external deletion request URL for apps with accounts.
Deleting a User row is insufficient: Order and DevicePushToken use SetNull and
NotificationDelivery may retain push tokens; AvatarAssetCleanup is separate.
Define retention/deletion for all related data, immediate credential revocation,
asset cleanup and backup expiry; verify authorized deletion with synthetic
accounts. Do not state that account deletion exists until implemented and tested.
Privacy policy approval, actual SDK audit and owner approval of final declaration
are pending.

Official references: https://support.google.com/googleplay/android-developer/answer/10787469 ;
https://support.google.com/googleplay/android-developer/answer/13327111 ;
https://support.google.com/googleplay/android-developer/answer/10144311 .
