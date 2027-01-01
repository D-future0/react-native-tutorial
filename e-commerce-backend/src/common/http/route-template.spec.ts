import { getRouteTemplate } from './route-template.js';

describe('getRouteTemplate', () => {
  it('returns registered route templates without the middleware catch-all', () => {
    expect(getRouteTemplate({ route: { path: '/products/:id' } })).toBe(
      '/products/:id',
    );
    expect(
      getRouteTemplate({ route: { path: ['/{*splat}', '/products/:id'] } }),
    ).toBe('/products/:id');
  });

  it('returns unmatched when no controller route matched', () => {
    expect(getRouteTemplate({})).toBe('unmatched');
    expect(getRouteTemplate({ route: { path: '/{*splat}' } })).toBe(
      'unmatched',
    );
  });
});
