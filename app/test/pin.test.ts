import { describe, expect, it } from 'vitest';
import { afterFailure, checkPin, lockDelayMs, makePinRecord, NO_FAILURES, pinProblem, randomHex } from '../src/lib/pin';

describe('PIN', () => {
  it('rejects weak PINs', () => {
    expect(pinProblem('12345')).toMatch(/at least/);
    expect(pinProblem('1234567890123')).toMatch(/at most/);
    expect(pinProblem('12a456')).toMatch(/digits/);
    expect(pinProblem('000000')).toMatch(/repeat/);
    expect(pinProblem('123456')).toMatch(/sequence/);
    expect(pinProblem('987654')).toMatch(/sequence/);
    expect(pinProblem('402915')).toBeNull();
  });
  it('verifies only the right PIN and salts each record', async () => {
    const a = await makePinRecord('402915', 1000);
    const b = await makePinRecord('402915', 1000);
    expect(a.hash).not.toBe(b.hash);
    expect(a.hash).not.toContain('402915');
    expect(await checkPin('402915', a)).toBe(true);
    expect(await checkPin('402916', a)).toBe(false);
  });
  it('backs off after repeated failures', () => {
    expect([1, 4, 5, 6, 7, 20].map(lockDelayMs)).toEqual([0, 0, 30_000, 60_000, 120_000, 3_600_000]);
    let s = NO_FAILURES;
    for (let i = 0; i < 5; i++) s = afterFailure(s, 1000);
    expect(s).toEqual({ failures: 5, lockedUntil: 31_000 });
  });
  it('makes random secrets', () => {
    expect(randomHex(32)).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex(32)).not.toBe(randomHex(32));
  });
});
