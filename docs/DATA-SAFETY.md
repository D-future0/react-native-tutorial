# Google Play Data safety working inventory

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
| Name/order details and delivery address | Fulfill and display customer-created orders | Shoppi backend/database | Confirm whether any fulfillment party receives address data |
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
