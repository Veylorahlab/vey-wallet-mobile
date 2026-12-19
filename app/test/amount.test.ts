import { describe, expect, it } from 'vitest';
import { COIN, formatAmount, parseAmount, toDecimalString } from '../src/lib/amount';

describe('amounts', () => {
  it('parses decimals into atomic units', () => {
    expect(parseAmount('1')).toBe(COIN);
    expect(parseAmount('1.5')).toBe(1_500_000_000_000n);
    expect(parseAmount('0,25')).toBe(250_000_000_000n);
    expect(parseAmount('.000000000001')).toBe(1n);
    expect(parseAmount(' 12.340 ')).toBe(12_340_000_000_000n);
  });
  it('rejects malformed input', () => {
    for (const bad of ['', '.', 'abc', '1.2.3', '-1', '1e3', '0.0000000000001', '1 000', '99999999999999999999'])
      expect(parseAmount(bad), bad).toBeNull();
  });
  it('accepts the largest representable amount and nothing above', () => {
    expect(parseAmount('18446744.073709551615')).toBe((1n << 64n) - 1n);
    expect(parseAmount('18446744.073709551616')).toBeNull();
  });
  it('formats without losing precision', () => {
    expect(formatAmount(0n)).toBe('0.00');
    expect(formatAmount(1n)).toBe('0.000000000001');
    expect(formatAmount(1_234_567_500_000_000_000n)).toBe('1,234,567.50');
    expect(formatAmount(1_999_999_999_999n, 2, 4)).toBe('1.9999');
    expect(toDecimalString(1_500_000_000_000n)).toBe('1.5');
    expect(toDecimalString(2_000_000_000_000_000n)).toBe('2000');
  });
  it('round-trips', () => {
    for (const v of [1n, 999n, COIN, 123_456_789_012_345n, (1n << 64n) - 1n])
      expect(parseAmount(toDecimalString(v))).toBe(v);
  });
});
