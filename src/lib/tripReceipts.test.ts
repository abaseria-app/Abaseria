import { describe, expect, it } from 'vitest';
import { receiptExpired, receiptExpiry } from './tripReceipts';

describe('receipt photos are kept 90 days', () => {
  const taken = '2026-12-03T10:00:00.000Z';
  it('expires 90 days after it was taken', () => {
    expect(receiptExpiry(taken).toISOString()).toBe('2027-03-03T10:00:00.000Z');
  });
  it('is kept on day 89 and gone on day 90', () => {
    expect(receiptExpired(taken, new Date('2027-03-02T10:00:00.000Z'))).toBe(false);
    expect(receiptExpired(taken, new Date('2027-03-03T10:00:00.000Z'))).toBe(true);
  });
});
