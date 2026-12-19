// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

/**
 * PIN handling. The PIN gates the app; the wallet file itself is encrypted
 * with a random 256-bit password kept in the platform keystore (see
 * docs/security.md). Only a salted PBKDF2 hash of the PIN is stored.
 */
export const PIN_MIN = 6;
export const PIN_MAX = 12;
const ITERATIONS = 310_000;

export interface PinRecord {
  salt: string;
  hash: string;
  iterations: number;
}

export interface LockState {
  failures: number;
  lockedUntil: number;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));

export function randomHex(bytes: number): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'Use digits only.';
  if (pin.length < PIN_MIN) return `Use at least ${PIN_MIN} digits.`;
  if (pin.length > PIN_MAX) return `Use at most ${PIN_MAX} digits.`;
  if (/^(\d)\1+$/.test(pin)) return 'Do not repeat a single digit.';
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  if (asc.includes(pin) || desc.includes(pin)) return 'Do not use a simple sequence.';
  return null;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

export async function makePinRecord(pin: string, iterations = ITERATIONS): Promise<PinRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: hex(salt), hash: await derive(pin, salt, iterations), iterations };
}

export async function checkPin(pin: string, rec: PinRecord): Promise<boolean> {
  const got = await derive(pin, unhex(rec.salt), rec.iterations);
  // constant-time compare
  let diff = got.length ^ rec.hash.length;
  for (let i = 0; i < got.length && i < rec.hash.length; i++) diff |= got.charCodeAt(i) ^ rec.hash.charCodeAt(i);
  return diff === 0;
}

/** Delay after `failures` wrong attempts in a row: none for 4, then 30 s doubling up to 1 h. */
export function lockDelayMs(failures: number): number {
  if (failures < 5) return 0;
  return Math.min(30_000 * 2 ** (failures - 5), 3_600_000);
}

export function afterFailure(prev: LockState, now: number): LockState {
  const failures = prev.failures + 1;
  return { failures, lockedUntil: now + lockDelayMs(failures) };
}

export const NO_FAILURES: LockState = { failures: 0, lockedUntil: 0 };
