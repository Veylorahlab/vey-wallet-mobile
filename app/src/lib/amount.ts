// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

/** 1 VEY = 10^12 atomic units. Amounts are bigint everywhere in the app. */
export const DECIMALS = 12;
export const COIN = 10n ** BigInt(DECIMALS);
const MAX_ATOMIC = (1n << 64n) - 1n;

/** Parses user input such as "1.5" or "0,25". Returns null when it is not a valid amount. */
export function parseAmount(input: string): bigint | null {
  const s = input.trim().replace(',', '.');
  if (!/^(\d+)?(\.\d*)?$/.test(s) || s === '' || s === '.') return null;
  const [whole = '', frac = ''] = s.split('.');
  if (frac.length > DECIMALS) return null;
  const atomic = BigInt(whole || '0') * COIN + BigInt((frac + '0'.repeat(DECIMALS)).slice(0, DECIMALS) || '0');
  if (atomic > MAX_ATOMIC) return null;
  return atomic;
}

/** Formats atomic units. Trailing zeros are trimmed down to `minDecimals`. */
export function formatAmount(atomic: bigint, minDecimals = 2, maxDecimals = DECIMALS): string {
  const neg = atomic < 0n;
  const v = neg ? -atomic : atomic;
  const whole = v / COIN;
  let frac = (v % COIN).toString().padStart(DECIMALS, '0').slice(0, maxDecimals);
  frac = frac.replace(/0+$/, '');
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + grouped + (frac ? '.' + frac : '');
}

/** Plain decimal string without grouping, for URIs and inputs. */
export function toDecimalString(atomic: bigint): string {
  return formatAmount(atomic, 0).replace(/,/g, '');
}

export function atomicFromString(s: string): bigint {
  return /^\d+$/.test(s) ? BigInt(s) : 0n;
}
