import {
  parseShoppiDeepLink,
  shoppiRouteToPath,
} from '../src/features/lib/deep-links';

export function redirectSystemPath({ path }: { path: string }): string {
  const route = parseShoppiDeepLink(path);
  if (!route) return '/';

  const target = shoppiRouteToPath(route);
  if (route.pathname === '/orders/[id]') {
    return `/deep-link?target=${encodeURIComponent(target)}`;
  }
  return target;
}
