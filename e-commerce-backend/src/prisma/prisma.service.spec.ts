import { withDatabaseTimeouts } from './prisma.service.js';

describe('withDatabaseTimeouts', () => {
  it('adds bounded PostgreSQL connection, pool, and socket timeouts', () => {
    const result = new URL(
      withDatabaseTimeouts(
        'postgresql://user:password@localhost:5432/shop?sslmode=require',
      ),
    );

    expect(result.searchParams.get('sslmode')).toBe('require');
    expect(result.searchParams.get('connect_timeout')).toBe('5');
    expect(result.searchParams.get('pool_timeout')).toBe('5');
    expect(result.searchParams.get('socket_timeout')).toBe('10');
  });

  it('preserves shorter timeout values and caps longer ones', () => {
    const result = new URL(
      withDatabaseTimeouts(
        'postgresql://user:password@localhost:5432/shop?connect_timeout=2&pool_timeout=20&socket_timeout=60',
      ),
    );

    expect(result.searchParams.get('connect_timeout')).toBe('2');
    expect(result.searchParams.get('pool_timeout')).toBe('5');
    expect(result.searchParams.get('socket_timeout')).toBe('10');
  });
});
