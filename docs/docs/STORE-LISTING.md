# Google Play listing draft

**Review baseline:** GitHub main at [76d24c4](https://github.com/D-future0/react-native-tutorial/commit/76d24c416f5c8f48157e2285860b0c8043d3c433), reviewed 2026-12-30. Android production build 1.0.0 (versionCode 2) finished per developer-supplied EAS metadata; production artifact runtime, signer and publication are not verified.

**Status: draft.** Confirm final wording, screenshots, ratings, contact details,
and store policy compliance before submission. Do not claim payment processing,
guaranteed delivery, or features not available in the submitted build.

## Listing text

**App name:** Shoppi  

**Short description:** Browse products, save your bag and track your demo orders.

**Full description:**

Shoppi is a simple place to browse a curated product collection, save items in
your bag, and place a demonstration order with a delivery address.

- Browse, search, and filter the product catalog.
- Save products in your locally stored bag and review current prices and stock
  before checkout.
- Sign in to place an order and view its status and history.
- Receive order updates in the app and, when enabled, as push notifications.
- Add an optional profile photo.
- Request an optional location suggestion when entering a delivery address.

Shoppi is a training and demonstration application. Checkout creates demo
orders and does not collect or process payment. Real product fulfilment or
shipment is not promised. Product availability and prices are sample catalogue
data.

Some saved catalog information may be available offline, but checkout requires
an internet connection. Account and order features require an account.

## Assets and metadata to supply

- App icon and phone/tablet screenshots captured from the submitted release.
- Feature graphic and any other assets required by the current Play Console
  listing.
- Support contact: [enter monitored contact].
- Privacy policy URL: [enter the approved, published URL].
- App category, content rating questionnaire, target audience, and availability
  countries: [complete in Play Console].

## Submission checks

- Make listing screenshots match the released UI and avoid real customer data.
- Confirm package name `com.textnstation.shoppi` and the production signing
  certificate.
- Complete the Play Console Data safety form using the approved
  [DATA-SAFETY.md](./DATA-SAFETY.md), but re-check each answer against the
  actual uploaded build and current Play definitions.
- Review notification, location, camera, and photo-library permission
  disclosures. Do not state that a permission is required if its feature is
  optional.
- Verify the published privacy notice, support contact, store links, and
  production deep-link association domain before rollout.


## First Android candidate release notes

Version 1.0.0 (versionCode 2): Browse and search products, save the shopping
bag, place online demo orders, track order status, add an optional profile
photo and receive optional order updates. Improved startup reliability and
network/server-error guidance. This is a candidate note, not published copy.

Build 03a6951e-ba20-46c8-b405-a08f42df65d1 finished in EAS. AAB is not directly
installable; verify release-derived APK on physical Android before capturing
final screenshots. Use synthetic accounts, demo addresses and no credentials.
Native capture protection on sensitive screens must not be disabled in
production merely to produce screenshots; use an approved mock-data capture
in a separate build. Suggested shots: catalogue, product details, bag, demo
checkout, order history and notification inbox. Confirm asset rights/dimensions,
support details and current Play requirements.

Account deletion inside app and external deletion web URL are not implemented
or verified; complete both before publication. Approved privacy policy and
Data safety declarations, target audience, app access instructions and
actual signing certificate remain pending. Store submission, developer account
registration and iOS distribution are deferred. Do not claim that order
notifications are guaranteed timely when the free backend sleeps.
