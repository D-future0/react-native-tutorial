import { describe, expect, it } from 'vitest';
import {
  getAllowedNextOrderStatuses,
  isOrderStatus,
} from './order-status';

describe('order statuses', () => {
  it('exposes only the allowed sequential staff transitions', () => {
    expect(getAllowedNextOrderStatuses('confirmed')).toEqual([
      'processing',
      'cancelled',
    ]);
    expect(getAllowedNextOrderStatuses('processing')).toEqual([
      'shipped',
      'cancelled',
    ]);
    expect(getAllowedNextOrderStatuses('shipped')).toEqual(['delivered']);
    expect(getAllowedNextOrderStatuses('delivered')).toEqual([]);
    expect(getAllowedNextOrderStatuses('cancelled')).toEqual([]);
  });

  it('recognizes valid notification statuses', () => {
    expect(isOrderStatus('shipped')).toBe(true);
    expect(isOrderStatus('pending')).toBe(false);
  });
});
