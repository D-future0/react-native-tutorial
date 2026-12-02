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
- View only orders associated with the signed-in account.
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
- Register and sign in with the backend. The access/refresh token pair is stored
  as one SecureStore record on Android/iOS and restored and refreshed on startup.
  Browsers use a single AsyncStorage record because Expo SecureStore is not
  available on web; browser storage is not equivalent to native secure storage.

## Lifecycle, session recovery, and privacy

The app tracks active, inactive, and background transitions through a shared
lifecycle manager. It tolerates an initially unavailable native app state,
ignores duplicate transitions, and records the duration of actual background
sessions.

When the app returns to the foreground, recovery runs only after a real
background session and while the device is online. Sessions away for at least
five minutes are validated through the existing authentication and refresh
flow. Concurrent refreshes share the session manager's in-flight operation; an
expired or revoked session is cleared without redirect loops. Recovery refreshes
only relevant cart-product data, preserves cached data, and coalesces overlapping
recovery events. Offline returns keep cached data available without invalidating
queries.

Native screen-capture protection is active while these sensitive routes are
focused: profile, bag, checkout, and order history. Android uses the native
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
  mode, and verify saved products, product details, and the bag are visible with
  offline/stale notices.
- Reconnect and verify the catalog and bag refresh. Test a removed product and
  a stock reduction; removed or unavailable items must not be orderable.
- Attempt checkout offline and verify it is disabled and no order is submitted
  or queued. Reconnect, review refreshed prices and quantities, then submit.
- Double-tap checkout and verify only one request is sent. Simulate a lost
  response while checkout remains open, retry, and verify the same idempotency
  key returns the original order without decrementing stock twice.
- Terminate the app after an ambiguous submission, reopen checkout, and verify
  the order is recovered by its persisted idempotency key or safely retried with
  the exact same request. Confirm another signed-in account cannot recover or
  resubmit that pending request.
- Reject the native screen-capture and iOS app-switcher protection APIs in a
  test build and verify protected routes keep their sensitive content hidden.
