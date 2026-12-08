const fingerprintPattern = /^(?:[A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$/;
const packagePattern = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const packageName = process.env.ANDROID_APP_ID;
  const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINTS ?? '')
    .split(',')
    .map((fingerprint) => fingerprint.trim())
    .filter(Boolean);

  if (
    !packageName ||
    !packagePattern.test(packageName) ||
    fingerprints.length === 0 ||
    fingerprints.some((fingerprint) => !fingerprintPattern.test(fingerprint))
  ) {
    return Response.json(
      { error: 'Android app-link verification is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return Response.json(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
        'Content-Type': 'application/json',
      },
    },
  );
}
