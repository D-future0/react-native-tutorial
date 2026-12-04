import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashDevicePushSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function createDevicePushSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function matchesDevicePushSecret(
  secret: string,
  storedHash: string,
): boolean {
  const supplied = Buffer.from(hashDevicePushSecret(secret), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return supplied.length === stored.length && timingSafeEqual(supplied, stored);
}
