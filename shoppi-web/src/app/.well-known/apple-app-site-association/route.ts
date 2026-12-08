const teamIdPattern = /^[A-Z0-9]{10}$/;
const bundleIdPattern = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const teamId = process.env.APPLE_TEAM_ID;
  const bundleId = process.env.IOS_BUNDLE_ID;

  if (
    !teamId ||
    !teamIdPattern.test(teamId) ||
    !bundleId ||
    !bundleIdPattern.test(bundleId)
  ) {
    return Response.json(
      { error: 'Apple Universal Links verification is not configured.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return Response.json(
    {
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [`${teamId}.${bundleId}`],
            components: [
              { '/': '/products/*', comment: 'Open product links in Shoppi.' },
              { '/': '/orders/*', comment: 'Open order links in Shoppi.' },
              { '/': '/promotions/*', comment: 'Open promotion links in Shoppi.' },
            ],
          },
        ],
      },
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300',
        'Content-Type': 'application/json',
      },
    },
  );
}
