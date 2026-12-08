export type ShoppiDeepLinkRoute =
  | { pathname: '/products/[id]'; params: { id: string } }
  | { pathname: '/orders/[id]'; params: { id: string } }
  | { pathname: '/promotions/[id]'; params: { id: string } };

const SHOPPI_SCHEME = 'shoppi:';
const SHOPPI_HOST = 'shoppi.textnstation.com';
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function routeFromPath(path: string): ShoppiDeepLinkRoute | null {
  if (!path.startsWith('/') || path.includes('?') || path.includes('#')) {
    return null;
  }

  const segments = path.slice(1).split('/');
  if (segments.length !== 2) return null;

  let [kind, encodedId] = segments;
  if (!kind || !encodedId) return null;

  try {
    encodedId = decodeURIComponent(encodedId);
  } catch {
    return null;
  }
  if (!ID_PATTERN.test(encodedId)) return null;

  switch (kind) {
    case 'products':
      return { pathname: '/products/[id]', params: { id: encodedId } };
    case 'orders':
      return { pathname: '/orders/[id]', params: { id: encodedId } };
    case 'promotions':
      return { pathname: '/promotions/[id]', params: { id: encodedId } };
    default:
      return null;
  }
}

export function parseShoppiPath(path: string): ShoppiDeepLinkRoute | null {
  return routeFromPath(path);
}

export function parseShoppiDeepLink(rawUrl: string): ShoppiDeepLinkRoute | null {
  if (rawUrl.length === 0 || rawUrl.length > 2048) return null;
  if (rawUrl.startsWith('/')) return routeFromPath(rawUrl);
  if (!rawUrl.includes(':') && !rawUrl.startsWith('//')) {
    return routeFromPath(`/${rawUrl}`);
  }

  try {
    const url = new URL(rawUrl);
    if (
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    if (url.protocol === 'https:') {
      if (url.hostname !== SHOPPI_HOST) return null;
      return routeFromPath(url.pathname);
    }

    if (url.protocol !== SHOPPI_SCHEME) return null;
    const path = url.hostname
      ? `/${url.hostname}${url.pathname}`
      : url.pathname;
    return routeFromPath(path);
  } catch {
    return null;
  }
}

export function shoppiRouteToPath(route: ShoppiDeepLinkRoute): string {
  const kind = route.pathname.slice(1, route.pathname.indexOf('/['));
  return `/${kind}/${encodeURIComponent(route.params.id)}`;
}
