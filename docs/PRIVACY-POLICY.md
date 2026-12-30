# Shoppi privacy notice (publication draft)

**Status: draft.** This notice describes data flows visible in the Shoppi
repository. It is not legal advice and is not ready to publish until the
operator fills in the controller, jurisdiction, contact, retention, hosting,
and user-rights details and has it reviewed for applicable law and store rules.

**Effective date:** [set before publication]  
**Data controller/operator:** [legal name and address]  
**Privacy contact:** [monitored email or web form]  
**Service/privacy URL:** [publish this document at a stable HTTPS URL]

## Information Shoppi handles

- **Account information:** email address and password. The backend stores a
  bcrypt password hash, not the submitted password.
- **Orders:** products, quantities, total, order status, timestamps, and the
  delivery address the customer submits. Orders are associated with the
  signed-in account. Checkout creates an order but does not process payment.
- **Profile image:** a customer may choose, take, upload, replace, or delete a
  JPEG avatar. The backend stores image files with Cloudinary and an image
  reference in its database.
- **Device and session information:** refresh-token hashes, session expiry and
  revocation state, optional device name/user-agent, and device push token,
  platform, activity, and revocation-secret hash when push registration is
  enabled.
- **Notifications:** order-event type, message, order reference, read state,
  timestamps, and push-delivery status. The app can display an authenticated
  inbox and send order-status push notifications.
- **Local app data:** the bag, public product data, preferences, and pending
  checkout-recovery information may be stored on the device. Native builds use
  SecureStore for authentication/session secrets and pending checkout data;
  web uses browser AsyncStorage, which does not provide equivalent protection.
  Public product/cart query data is cached separately. Authentication and
  order queries are not persisted in the query cache.
- **Optional location:** the customer may explicitly request a device location
  suggestion for an address. The app documentation states that it does not
  store or send coordinates; the customer reviews and submits an address as
  order data.

## How information is used

Shoppi uses account information to authenticate users; order information to
create, display, and manage orders; profile images to show the account avatar;
device registrations to deliver order-status notifications; and local storage
to retain the bag, preferences, and safe recovery state. Staff order-management
access is restricted by the backend role.

## Service providers and sharing

Information is processed by the Shoppi backend and its configured database and
hosting provider. Avatar images are handled by Cloudinary. Push notifications
use Expo's push service and the device's operating-system notification
service. The mobile app is distributed through the applicable app stores.
These providers may process data under their own terms and privacy notices.
The operator must confirm the actual production providers, locations,
contracts, and transfer safeguards before publishing this policy.

Shoppi's documented checkout does not integrate a payment processor. The app
does not send delivery coordinates according to its current implementation
documentation. Do not treat these statements as guarantees for any separately
configured future service.

## Retention, security, and choices

Native credentials use platform secure storage; browser storage does not have
the same security guarantees. Backend refresh tokens and device revocation
secrets are stored as hashes. These measures reduce risk but cannot guarantee
security on a compromised device or prevent all unauthorized access.

The repository does not define a complete data-retention schedule or a public
self-service account deletion workflow. Before publication, the operator must
set retention periods for accounts, orders, notification inbox/delivery
records, image assets, logs, and backups; document a process to request access,
correction, export, or deletion; and provide the contact channel above.
Deleting an app or signing out does not necessarily delete server-side data.

## Children, changes, and jurisdiction

The operator must state the service's age requirements, child-data handling,
applicable jurisdiction, legal basis where required, and any region-specific
rights before publication. Add a change-notice process and the date of the
latest revision when this notice is approved.

## Publication checklist

- [ ] Replace all bracketed operator/contact/date placeholders.
- [ ] Verify actual production hosting, Cloudinary, Expo, analytics (if any),
  crash-reporting (if any), and data-transfer arrangements.
- [ ] Approve a retention and deletion schedule and provide a usable request
  process.
- [ ] Confirm regional legal requirements and store disclosures with qualified
  counsel or the responsible privacy owner.
- [ ] Publish at the exact stable HTTPS URL submitted to app stores.
