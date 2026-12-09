# Shoppi Store

Expo frontend for the e-commerce backend. Browse the catalog, search products,
manage a locally saved bag, place demo orders, and create or sign in to an
account.

## Run locally

Install dependencies and configure the backend URL:

```bash
npm install
cp .env.example .env
npm run start
```

Set `EXPO_PUBLIC_API_URL` in `.env` to the backend's system LAN address and
port. The current development address is `http://172.20.10.13:3000`; replace
the IP if the computer's network address changes. Keep the computer and phone
on the same network so the app can reach the backend. Restart Expo after
changing `.env` so the URL is included in the app bundle.

Start the backend and apply its Prisma migrations before using the app. The
backend must be listening on the network interface and reachable from the
device running Expo. For Expo Web opened from a different host address, add
that app origin (for example, `http://172.20.10.13:8081`) to the backend's
`CORS_ORIGINS` setting.

## App features

- Discover, search, and filter products, with individual product details.
  The active catalog refreshes every 60 seconds while online and in the
  foreground.
- Persist a shopping bag on the device and refresh prices and stock in the
  background.
- Submit orders with server-validated prices and inventory; checkout does not
  process payments.
- Enter a delivery address manually or explicitly request a device location
  suggestion. The app does not store or send coordinates, and location
  suggestions should be checked before submitting the server-validated address.
- View only orders associated with the signed-in account. Order history cache
  keys are scoped to the stable user ID and cleared when the session changes.
  Order cards show the current status and its progress through confirmed,
  processing, shipped, and delivered; cancelled orders are marked separately.
- Tap the profile avatar to add or view a photo. The Edit photo menu offers the
  camera, gallery, and deletion of the saved profile photo. JPEG uploads are
  resized to a 1024-pixel maximum and compressed before upload; progress,
  cancellation, duplicate prevention, and retry for recoverable failures are
  supported. Expired access tokens use the shared session refresh flow and the
  upload is retried once. Client-side validation is for user experience only;
  the server also validates uploads.
- Restore public product and cart-product query data from AsyncStorage for up to
  seven days. Cached details remain visible offline with a stale/offline notice;
  authentication and order queries are not persisted.
- The bag remains local and persistent, but checkout is online-only. Orders are
  not queued while offline; reconnect and explicitly submit after reviewing
  current prices and stock. Stock conflicts refresh the saved bag data before
  another attempt.
- Order submissions send a server-enforced idempotency key. A retry of the same
  request reuses the key, so an ambiguous response cannot create a duplicate
  order. The exact pending request is saved before submission (SecureStore on
  native, AsyncStorage on web). On returning to checkout, the app checks the
  authenticated server record by key; if the order exists it restores the
  confirmation, and if not it offers a retry using that same request and key.
  The saved request includes the delivery address. Browser AsyncStorage does
  not provide native SecureStore protections. A pending checkout is tied to its
  original account and must be resolved before placing another order.
  A best-effort Expo Background Task may check the same authenticated
  idempotency endpoint while the app is backgrounded; it never submits a
  checkout. Recovery attempts use an expiring SecureStore lease and a bounded,
  jittered retry schedule in the existing pending-request record. The lease is
  not an atomic cross-runtime mutex: its JavaScript promise queue only
  serializes operations within one runtime, so foreground and headless runtimes
  can still overlap. This task only performs read-only status lookups; the
  server-enforced idempotency key remains the business-safety boundary for any
  explicit order retry. Authentication failures pause background recovery until
  the owning user signs in again; startup and subsequent sign-in resume its
  schedule. Permanent client errors and twelve unsuccessful
  attempts also stop and unregister the task while preserving the request for
  foreground recovery. A foreground checkout status check can resume recovery
  after authentication is restored. The operating system controls timing (15 minutes is only
  the requested minimum) and may delay or skip execution. The order-recovery
  task does not flush queued push-device deactivations; those continue to flush
  through the app's startup and reconnect handlers.
- Register and sign in with the backend. The access/refresh token pair is stored
  as one SecureStore record on Android/iOS and restored and refreshed on startup.
  Browsers use a single AsyncStorage record because Expo SecureStore is not
  available on web; browser storage is not equivalent to native secure storage.
- On a physical iOS or Android device, Shoppi offers notification permission
  after a successful sign-in or registration. Android's default notification
  channel is created before requesting permission. When permission is granted,
  the app obtains an Expo push token and upserts it for the authenticated user;
  startup re-registers the token to reactivate it and update its last-seen time.
  Tokens are keyed by Expo push token, so signing in as another account on the
  same device reassigns that device to the new account.

## Push notification setup and contract

Set `EXPO_PUBLIC_EAS_PROJECT_ID` in `.env` to the EAS project ID before building
or running on a physical device. The example file intentionally leaves it
blank. Push registration is native-only; Expo Web does not register devices.
After installing or changing native notification configuration, rebuild the
development client or app binary.

The app listens for native token-rotation events and reacquires the Expo token
before syncing it. At logout, it saves a device-specific deactivation secret
before clearing the local registration. It attempts authenticated deactivation
immediately; if offline, a background worker retries the secret-based request
on reconnect or the next app start. Authentication state is cleared locally
without waiting for server requests. Native registration details and pending
revocation secrets use SecureStore. On web, AsyncStorage is used and does not
provide equivalent security guarantees.

### Device registration lifecycle

On each authenticated startup, the app requests an idempotent upsert with
`POST /api/notifications/devices` and `{ "expoPushToken": "...", "platform":
"ios" }` (or `android`). The backend keys the registration by Expo push token,
binds it to the current user, reactivates it, and returns a registration ID and
device revocation secret. One account may have multiple devices; a token can
belong to only one account at a time. Reassignment rotates the secret so an
offline logout from the previous account cannot deactivate the new account's
registration.

Authenticated logout sends `DELETE /api/notifications/devices` before local
registration data is cleared. If that request cannot be made, the app queues
the registration ID and secret for
`POST /api/notifications/devices/deactivate`; local logout does not wait for
network access. The backend stores only a hash of the revocation secret.

The versioned notification contract is strict and routes supported events to
allowlisted in-app destinations; it does not accept arbitrary URLs. The
backend's Expo message uses `title` and `message` as the visible notification
title and body, and puts the event payload in Expo's custom `data` field. The
push envelope also includes `recipientUserId` so a cold-start response is bound
to its account; this metadata is separate from the event's `data` object:

```json
{
  "version": 1,
  "type": "ORDER_SHIPPED",
  "recipientUserId": "user-id",
  "title": "Order shipped",
  "message": "Your order is on its way.",
  "timestamp": "2026-12-03T11:00:00.000Z",
  "data": {
    "orderId": "order-id"
  }
}
```

Order status transitions map to `ORDER_CONFIRMED`, `ORDER_PROCESSING`,
`ORDER_SHIPPED`, `ORDER_DELIVERED`, or `ORDER_CANCELLED`. The exact order
event data shape is `{ "orderId": "..." }`; the event type itself expresses
the status, and visible messages never contain the order ID. All order events
open `/orders/[id]`. The detail request is authenticated and user-scoped, so a
missing order or one belonging to another account displays a generic
unavailable state.

The app's authenticated notification inbox is available from the account
screen. It reads paginated records from `GET /api/notifications`, and marks
individual or all notifications read through the corresponding PATCH
endpoints. Inbox history is server-backed and independent of push delivery
success.

`PROMOTION_AVAILABLE` is reserved for `{ "promotionId": "..." }`, but is
currently unsupported: there is no authoritative promotion API yet, so the
app ignores these pushes and does not display notification-supplied promotion
details. Pending notification responses retain their recipient account while
logged out and navigate to authentication; they are discarded on logout or an
account switch and can only be processed for the matching `userId`. Payloads
with missing, invalid, unexpected fields, unsafe IDs, invalid timestamps, or
unknown versions and event types are ignored. Deploy the backend notification
migrations before using the inbox or delivery worker.

## Website links

The native app is associated with `shoppi.textnstation.com` for product,
order, and promotion links. Android App Links use the website's
`/.well-known/assetlinks.json`; iOS Universal Links use
`/.well-known/apple-app-site-association`. Incoming native URLs are sanitized
by the centralized deep-link parser and accept only those route types and
safe identifiers. An unauthenticated order link is held in memory for up to
ten minutes, revalidated and consumed once after sign-in. It is cleared on
cancellation, leaving the authentication screen, sign-out, or account change;
the backend still enforces order ownership. Rebuild and reinstall the native
app after changing association configuration.

## Staff order management

The profile screen shows **Manage customer orders** only to accounts whose
backend role is `staff`. New accounts are always customers. Promote a trusted
account through controlled database access after applying migrations:

```sql
UPDATE "User" SET "role" = 'staff' WHERE "email" = 'trusted@example.com';
```

Sign out and back in after promotion so the app receives the updated role.
Staff can move orders through Confirmed → Processing → Shipped → Delivered;
orders may be cancelled while Confirmed or Processing. Completed and cancelled
orders are terminal. These transitions are enforced by the backend, which
checks the user's current database role on every management request.

## Lifecycle, session recovery and privacy

The app tracks active, inactive and background transitions through a shared
lifecycle manager. It tolerates an initially unavailable native app state,
ignores duplicate transitions, and records the duration of actual background
sessions.

When the app returns to the foreground, recovery runs only after a real
background session and while the device is online. Sessions away for at least
five minutes are validated through the existing authentication and refresh
flow. Concurrent refreshes share the session manager's in-flight operation; an
expired or revoked session is cleared without redirect loops. Recovery refreshes
only relevant cart-product data, preserves cached data and coalesces overlapping
recovery events. Offline returns keep cached data available without invalidating
queries.

Native screen-capture protection is active while these sensitive routes are
focused: profile, bag, checkout and order history. Android uses the native
screen-capture prevention flag, which also protects app-switcher previews. iOS
blocks screenshots and recordings on protected routes and blurs the app preview
in the app switcher. Protection is released when a protected route loses focus.
Sensitive content stays hidden until native protection is confirmed; if
screen-capture or iOS app-switcher protection fails, the route shows a safe
fallback instead.
Web does not provide equivalent native screenshot or app-switcher protection;
do not treat browser screens as protected by this feature.

`expo-screen-capture` is a native module. Rebuild a custom development client or
native app binary after installing it; a JavaScript reload alone does not add
native code. These protections do not prevent capture by an external camera or
guarantee protection on compromised devices.

Available commands:

```bash
npm run start
npm run android
npm run ios
npm run web
npm test
npx tsc --noEmit
```

## Offline release checks

- Load the catalog while online, terminate and relaunch the app in airplane
  mode, and verify saved products, product details and the bag are visible with
  offline/stale notices.
- Reconnect and verify the catalog and bag refresh. Test a removed product and
  a stock reduction; removed or unavailable items must not be orderable.
- Attempt checkout offline and verify it is disabled and no order is submitted
  or queued. Reconnect, review refreshed prices and quantities, then submit.
- Double-tap checkout and verify only one request is sent. Simulate a lost
  response while checkout remains open, retry, and verify the same idempotency
  key returns the original order without decrementing stock twice.
- Terminate the app after an ambiguous submission, reopen checkout and verify
  the order is recovered by its persisted idempotency key or safely retried with
  the exact same request. Confirm another signed-in account cannot recover or
  resubmit that pending request.
- On physical Android and iOS builds, trigger and interrupt the background
  recovery task; verify an interrupted lease expires, recovery uses only the
  existing idempotency lookup and no offline order is submitted automatically.
- Reject the native screen-capture and iOS app-switcher protection APIs in a
  test build and verify protected routes keep their sensitive content hidden.
