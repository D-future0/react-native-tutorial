# Shoppi Web

Small Next.js App Router site for Shoppi's landing page, public product
fallbacks, private order/promotion hand-offs, and mobile link verification.

## Local development

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Set `SHOPPI_API_URL` to the backend origin (for example
`http://localhost:3000`) to enable public product detail pages. The root
landing page and private order/promotion hand-off pages do not require the API.
Set the iOS and Android store URL variables to show install buttons.

## Verification endpoints

The routes are served at:

- `/.well-known/assetlinks.json`
- `/.well-known/apple-app-site-association`

Set all required deployment environment values before verifying the domain:

- `ANDROID_APP_ID`: the Android application package name.
- `ANDROID_SHA256_CERT_FINGERPRINTS`: comma-separated SHA-256 fingerprints of
  the Play App Signing certificate (and any other signing certificate that must
  be trusted).
- `APPLE_TEAM_ID`: the 10-character Apple Developer Team ID.
- `IOS_BUNDLE_ID`: the app's bundle identifier.

Until configured with valid values, each verification endpoint returns HTTP
503 rather than serving an empty or misleading association. Serve the site over
HTTPS at the exact domain used by the native app, without redirecting either
verification URL.

The app's Android package name and iOS bundle identifier are both
`com.textnstation.shoppi`. Android's SHA-256 value must be the certificate
fingerprint for the key used to sign Play Store installs (the Play App Signing
certificate when Play App Signing is enabled), not an arbitrary local
debug/upload certificate. From `e-commerce-app`, create/manage the EAS
Android keystore with `npx eas-cli credentials -p android`, then copy the
matching production profile's SHA256 Fingerprint into
`ANDROID_SHA256_CERT_FINGERPRINTS`. If the EAS account has no keystore yet,
run `npx eas-cli build -p android --profile production` and follow the prompt
to generate one; never commit or share the keystore or its passwords.

`APPLE_TEAM_ID` is the 10-character Team ID shown in the Apple Developer
account's Membership details. It is not the Expo account name or EAS project
ID. The iOS bundle ID is already configured as `com.textnstation.shoppi`.

The native Android package and iOS bundle identifier are both
`com.textnstation.shoppi`. Keep these values aligned with the Android and Apple
store records. The Expo app config already associates
`shoppi.textnstation.com` with `/products/*`, `/orders/*`, and
`/promotions/*`; rebuild the native app after changing native linking
configuration.

Orders are private and are never fetched by this public site. Promotion details
are not shown because the backend does not yet expose an authoritative public
promotion endpoint. Product details are fetched from the backend's public
`GET /products/:id` endpoint, validated before rendering, and cached for at
most 60 seconds. The current backend catalog stores integer USD cents; it does
not expose per-product currency, so the web fallback formats that documented
catalog currency as USD using Nigerian locale conventions.

## Domain deployment

Deploy this directory as its own Next.js project, then point the intended
domain's DNS records at the hosting provider. Configure the environment
variables above in the hosting project and verify both `.well-known`
endpoints over HTTPS before enabling native associated-domain settings.
