import { describe, expect, it, vi } from 'vitest';
import { retryWithBackoff } from './retry-with-backoff';

describe('retryWithBackoff', () => {
  it('retries transient failures using the configured delays', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValue('registered');
    const wait = vi.fn(async () => {});

    await expect(
      retryWithBackoff(operation, [1000, 3000], () => true, wait),
    ).resolves.toBe('registered');

    expect(operation).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[1000], [3000]]);
  });

  it('stops retrying when connectivity is gone', async () => {
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(
      new Error('Network unavailable'),
    );
    const wait = vi.fn(async () => {});

    await expect(
      retryWithBackoff(operation, [1000, 3000], () => false, wait),
    ).rejects.toThrow('Network unavailable');

    expect(operation).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
  });
});
