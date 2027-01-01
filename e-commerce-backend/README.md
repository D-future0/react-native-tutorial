<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

A NestJS e-commerce REST API backed by Prisma and PostgreSQL. It provides
product and order endpoints, along with email/password registration and JWT
authentication.

## Setup

```bash
pnpm install
cp .env.example .env
```

In PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Configure `.env` before starting the server:

- `DATABASE_URL`: PostgreSQL connection string used by the app. For Neon, use
  the pooled connection URL. Prisma bounds connection and pool waits to 5
  seconds and database socket waits to 10 seconds; shorter URL values are kept.
- `DIRECT_URL`: direct PostgreSQL connection string used by Prisma migrations.
- `JWT_SECRET`: a private random secret of at least 32 characters. Keep `.env`
  out of version control and configure a separate secret in production.
- `HOST`: the interface to bind the API to. It defaults to `0.0.0.0` so devices
  on the local network can reach it; do not expose the development server to the
  public internet.
- `CORS_ORIGINS`: comma-separated allowed web app origins. The defaults allow
  Expo Web on localhost and the current development machine's LAN address.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`:
  backend-only credentials for profile image storage. Never include these in
  the Expo app configuration.

Apply database migrations and optionally load the sample catalog:

```bash
pnpm exec prisma migrate dev
pnpm exec prisma db seed
```

The seed script replaces the current product catalog with 20 sample products,
priced in integer USD cents with 20 units of starting stock each. It does not
seed users or orders.

## Run

```bash
pnpm run start:dev
```

The server listens on port `3000` by default. Set `PORT` to use another port.
For production, build the app and apply existing migrations before starting:

```bash
pnpm run build
pnpm exec prisma migrate deploy
pnpm run start:prod
```

## Logging

The API uses structured Pino logs. Each response includes a server-generated
`X-Request-ID`. Request-completion logs contain the request ID, method,
matched route template, status code, and response duration; successful health
checks are omitted. Development uses readable pretty output and production
uses structured JSON. Raw URLs, headers, bodies, exception messages, and stack
traces are not logged. Service error logs use fixed operation names and safe
status/error codes.

## API

### Products

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/products` | List products |
| `GET` | `/products/:id` | Get a product by ID |

Product records include `id`, `name`, `description`, `priceCents`,
`stockQuantity`, `imageUrl`, `createdAt`, and `updatedAt`.

Orders include a `status` field. New and existing orders default to
`confirmed`. Allowed transitions are Confirmed → Processing → Shipped →
Delivered; staff may cancel Confirmed or Processing orders. Delivered and
Cancelled are terminal; Shipped may only advance to Delivered.

### Orders

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/orders` | List orders |
| `POST` | `/orders` | Create an order |
| `GET` | `/orders/idempotency/:key` | Recover an order by its idempotency key |
| `GET` | `/orders/:id` | Get an order by ID |

All order endpoints require `Authorization: Bearer <accessToken>` and only
return orders belonging to that user. `POST /orders` also requires a UUID in
the `Idempotency-Key` header. The key is scoped to the authenticated user and
the request payload: retries with the same key and payload return the original
order without decrementing inventory again; reusing a key with a different
payload returns `409 Conflict`. Idempotency is committed atomically with order
creation and retained until the user is deleted. Orders created before user
ownership was added remain unassigned and are not exposed through these
endpoints. The idempotency lookup is also scoped to the authenticated user and
returns `404 Not Found` when no completed order exists for that user's key.
Create an order by sending product IDs, positive integer quantities,
the expected total in cents, and a non-empty delivery address of up to 500
characters. Product names, images, and prices are loaded from the database;
client-supplied price fields are rejected. The backend calculates the total in
integer cents and atomically decrements inventory with the order insert. It
returns `409 Conflict` if stock or the expected total changed. The delivery
address is validated and saved with the order; it is customer-provided
information, not verified proof of delivery. Review the refreshed cart and
submit again after a conflict.

```json
{
  "items": [{ "productId": "product-id", "quantity": 1 }],
  "expectedTotalCents": 2999,
  "deliveryAddress": "12 Market Street, San Francisco"
}
```

Include a fresh key for a new intentional order. Retain the same key when
retrying a request whose outcome is unknown.

### Staff order management

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/orders/manage` | List orders with customer emails (staff only) |
| `PATCH` | `/orders/:id/status` | Advance/cancel an order using an allowed transition (staff only) |

Both routes require a valid Bearer token and a current `staff` role in the
database. New users default to `customer`; there is no public role-promotion
endpoint. After applying migrations, grant staff access only to trusted users
through controlled database access:

```sql
UPDATE "User" SET "role" = 'staff' WHERE "email" = 'trusted@example.com';
```

The update body is `{ "status": "processing" }`, with `status` one of
`confirmed`, `processing`, `shipped`, `delivered`, or `cancelled`. The server
rejects invalid transitions and conflicting concurrent updates.

### Authentication

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/auth/register` | Register with email and password |
| `POST` | `/auth/login` | Sign in and receive a JWT |
| `POST` | `/auth/refresh` | Rotate an expired access token using a refresh token |
| `POST` | `/auth/logout` | Revoke a refresh token |
| `GET` | `/auth/me` | Get the current user (Bearer token required) |

Registration and login accept:

```json
{
  "email": "customer@example.com",
  "password": "at-least-8-characters"
}
```

Passwords must be at least 8 characters and are stored as bcrypt hashes.
Registration normalizes email casing; an existing email returns `409 Conflict`.
Successful registration and login return an `accessToken` and a rotating
`refreshToken`. Refresh tokens expire after 30 days and are stored server-side
only as SHA-256 hashes. Refresh or logout with:

```json
{
  "refreshToken": "opaque-refresh-token"
}
```

Each login or registration creates a server-side session family. The backend
stores the optional `X-Device-Name` header as the session device name, falling
back to the request's `User-Agent` when the header is absent. Refreshing
rotates the token within that family; reusing a revoked token revokes the whole
family. Logout revokes the entire family associated with the submitted token,
including when it is an already-rotated token. Access tokens remain valid until
their one-hour expiry. Send the access token as
`Authorization: Bearer <accessToken>` to access `/auth/me` and the order endpoints.
The public user object includes `role` (`customer` or `staff`).

### Push device registrations

Apply the Prisma migration before using these endpoints:

```bash
pnpm exec prisma migrate deploy
```

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/notifications/devices` | Register or reactivate a device (Bearer token required) |
| `DELETE` | `/api/notifications/devices` | Deactivate the signed-in user's device (Bearer token required) |
| `POST` | `/api/notifications/devices/deactivate` | Deactivate a queued registration using its device secret |
| `GET` | `/api/notifications?limit=30&cursor=...` | List the signed-in user's persistent inbox (Bearer token required) |
| `PATCH` | `/api/notifications/:id/read` | Mark one owned notification as read (Bearer token required) |
| `PATCH` | `/api/notifications/read-all` | Mark all of the signed-in user's notifications as read (Bearer token required) |

Register with an Expo push token and `ios` or `android` platform:

```json
{
  "expoPushToken": "ExponentPushToken[example]",
  "platform": "ios"
}
```

The response contains `registrationId` and a one-time `revocationSecret`.
Store the secret securely on the device; the database stores only its SHA-256
hash. The Expo push token is unique, and registration upserts by that token,
reactivates it, updates `lastSeenAt`, and assigns it to the currently
authenticated user. This supports multiple device tokens per user and ensures
that a device reassigned to another account no longer belongs to the previous
user.

Authenticated logout sends `DELETE` with
`{ "expoPushToken": "ExponentPushToken[example]" }`. Offline logout recovery
uses `POST /api/notifications/devices/deactivate` with the returned
`registrationId` and `revocationSecret`. The endpoint accepts no user token;
the secret is validated against its hash and rotated on registration or
deactivation. A stale secret cannot deactivate a token after it has been
reassigned. Both deactivation paths unlink the user and mark the registration
inactive.

The version-1 order event payload is placed in the Expo message's `data`
field; visible notification `title` and `body` match the payload's `title`
and `message`. Order status transitions map to `ORDER_CONFIRMED`,
`ORDER_PROCESSING`, `ORDER_SHIPPED`, `ORDER_DELIVERED`, or
`ORDER_CANCELLED`. Their `data` object contains only `orderId`; the visible
message is generic and never includes that ID. A separate top-level
`recipientUserId` envelope field binds a tapped response to the account that
owns it; it is routing metadata, not event data.

Order events should be produced only after a committed status transition and
addressed to active registrations belonging to that order's user. The app
opens `/orders/[id]`; the detail API enforces ownership. The contract reserves
`PROMOTION_AVAILABLE` for `{ promotionId }`, but it is unsupported until an
authoritative promotion model and authenticated `GET /api/promotions/:id`
resource exist. The app ignores such pushes and does not display
notification-provided promotion details.

The app validates payloads and resolves only allowlisted destinations as
defined in the [app notification contract](../e-commerce-app/README.md#push-notification-setup-and-contract).
Order creation and each valid status transition write both a unique inbox
notification and an outbox event in the same transaction as the order change.
Inbox records are independent of device delivery rows, so failed or unavailable
push delivery does not remove a user's notification history. The authenticated
inbox is paginated with a bounded `limit` and an opaque `cursor`; read endpoints
scope every update to the current user.

A background worker fans events out to all currently active device
registrations for that order's owner, sends batches of up to 100 through the
Expo Push API, stores push tickets, and polls receipts after 15 minutes. Expo
`DeviceNotRegistered` ticket or receipt errors deactivate and unlink the
matching registration. Transient transport, rate-limit, and server failures
use bounded retries; permanent errors are recorded on the delivery row.

Registrations not seen for more than 60 days are deleted by a daily cleanup
process (also run at backend startup). Pending/ticketed deliveries for those
registrations become skipped. Delivery rows are retained for operational
history, their stored push tokens are redacted, and their device relation is
cleared by the database's `SET NULL` relation. Persistent user inbox records
are not affected.

Run `pnpm exec prisma migrate deploy` before enabling delivery. The worker runs
inside each backend process and uses database leases to coordinate multiple
instances. Set `EXPO_ACCESS_TOKEN` on the backend to authenticate Expo API
requests when using a restricted push security configuration. Never put this
secret in the app. A successful Expo ticket means Expo accepted the message,
and a delivery status of `receipt_confirmed` means Expo returned a successful
receipt; neither confirms the customer viewed the notification. Unique outbox event keys and
per-device delivery rows suppress normal duplicate processing, but retries
after an ambiguous network timeout can still cause duplicate pushes because
the Expo send API does not provide an idempotency key.

### Profile images

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/users/me/avatar` | Upload or replace the signed-in user's profile image |
| `DELETE` | `/users/me/avatar` | Delete the signed-in user's profile image |

Send an authenticated `multipart/form-data` request with the image in the
`file` field. The endpoint accepts JPEG files up to 5 MB, checks their JPEG
signature, stores them in Cloudinary, and returns `url` and `publicId`.
`GET /auth/me` includes the current `avatarUrl`. Re-uploading identical image
content reuses its Cloudinary public ID rather than creating duplicate assets.
Avatar changes are serialized per user. Replacing or deleting an image clears
or updates the database reference before queuing the previous Cloudinary asset
for deletion. Failed asset deletions are retried by a background worker with
increasing delays; the cleanup queue is stored in PostgreSQL.

Product endpoints are public; order endpoints, `/auth/me`, and profile image
uploads require authentication.

## Tests

```bash
pnpm run test
pnpm run test:e2e
pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ pnpm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

### HTTP request metric coverage

Shoppi's HTTP request metrics count requests that reach the metrics middleware, including unmatched routes and requests rejected by guards. `/metrics` and the health endpoints are excluded regardless of status; matching ignores query strings, trailing slashes, and letter case, consistent with the default Express routing configuration.

Requests handled before Nest module middleware are not included. In particular, CORS preflight requests short-circuited by `enableCors()` and malformed JSON rejected by Nest's default body parser are excluded. Treat these metrics as requests reaching application middleware, not all requests arriving at the network edge.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
