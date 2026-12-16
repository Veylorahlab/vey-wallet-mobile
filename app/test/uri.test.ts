import { describe, expect, it } from 'vitest';
import { fakeAddress } from '../src/core/mock';
import { buildUri, looksLikeAddress, parsePayment } from '../src/lib/uri';

const A = fakeAddress(7);

describe('payment URIs', () => {
  it('builds a plain and a full URI', () => {
    expect(buildUri({ address: A })).toBe('veylorah:' + A);
    expect(buildUri({ address: A, amount: 1_500_000_000_000n, description: 'Order #7 & tip' })).toBe(
      `veylorah:${A}?tx_amount=1.5&tx_description=Order%20%237%20%26%20tip`,
    );
  });
  it('parses what it builds', () => {
    const req = { address: A, amount: 42n, description: 'a=b&c', recipient: 'Shop' };
    expect(parsePayment(buildUri(req))).toEqual(req);
  });
  it('accepts a bare address and trims whitespace', () => {
    expect(parsePayment(`  ${A}\n`)).toEqual({ address: A });
  });
  it('rejects other schemes and malformed input', () => {
    expect(parsePayment('bitcoin:' + A)).toBeNull();
    expect(parsePayment('veylorah:tooshort')).toBeNull();
    expect(parsePayment(`veylorah:${A}?tx_amount=abc`)).toBeNull();
    expect(parsePayment(`veylorah:${A}?tx_description=%E0%A4%A`)).toBeNull();
    expect(parsePayment('https://example.org/' + A)).toBeNull();
    expect(parsePayment('')).toBeNull();
  });
  it('ignores unknown parameters and a zero amount', () => {
    expect(parsePayment(`veylorah:${A}?foo=bar&tx_amount=0`)).toEqual({ address: A });
  });
  it('checks address shape', () => {
    expect(looksLikeAddress(A)).toBe(true);
    expect(looksLikeAddress(A.slice(1))).toBe(false);
    expect(looksLikeAddress(A.slice(0, 94) + '0')).toBe(false);
  });
});
