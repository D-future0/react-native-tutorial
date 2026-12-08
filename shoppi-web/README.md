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

The native Android package and iOS bundle identifier are both
`com.textnstation.shoppi`. Keep these values aligned with the Android and Apple
store records. Also configure that same domain in the native app: add the iOS Associated
Domains entitlement (`applinks:<domain>`) and Android verified App Link intent
filters for the desired paths, and set the matching iOS bundle ID and Android
package name. The Expo app currently has a `shoppi` custom URL scheme for the
landing page's explicit “Open Shoppi” action; rebuild the native app after
changing native linking configuration. A production domain and platform IDs
are intentionally not guessed in this repository.

Orders are private and are never fetched by this public site. Promotion details
are not shown because the backend does not yet expose an authoritative public
promotion endpoint. Product details are fetched from the backend's public
`GET /products/:id` endpoint and cached for at most 60 seconds.

## Domain deployment

Deploy this directory as its own Next.js project, then point the intended
domain's DNS records at the hosting provider. Configure the environment
variables above in the hosting project and verify both `.well-known`
endpoints over HTTPS before enabling native associated-domain settings.
