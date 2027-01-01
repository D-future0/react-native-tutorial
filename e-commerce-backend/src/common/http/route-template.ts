export interface RequestWithRouteTemplate {
  route?: { path?: string | string[] };
}

export function getRouteTemplate(request: RequestWithRouteTemplate): string {
  const path = request.route?.path;
  if (Array.isArray(path)) {
    const templates = path.filter((template) => template !== '/{*splat}');
    return templates.length > 0 ? templates.join('|') : 'unmatched';
  }
  return path && path !== '/{*splat}' ? path : 'unmatched';
}
