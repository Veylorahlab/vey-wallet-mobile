// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { parseAmount, toDecimalString } from './amount';

export const URI_SCHEME = 'veylorah:';

export interface PaymentRequest {
  address: string;
  amount?: bigint;
  description?: string;
  recipient?: string;
}

/** Base58 alphabet used by Veylorah addresses. */
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

/** Cheap shape check for input fields. The wallet core is the authority on validity. */
export function looksLikeAddress(s: string): boolean {
  return BASE58.test(s) && (s.length === 95 || s.length === 106);
}

export function buildUri(req: PaymentRequest): string {
  const params: string[] = [];
  if (req.amount !== undefined && req.amount > 0n) params.push('tx_amount=' + toDecimalString(req.amount));
  if (req.recipient) params.push('recipient_name=' + encodeURIComponent(req.recipient));
  if (req.description) params.push('tx_description=' + encodeURIComponent(req.description));
  return URI_SCHEME + req.address + (params.length ? '?' + params.join('&') : '');
}

/**
 * Parses scanned or pasted text: a bare address or a `veylorah:` URI.
 * Returns null for anything else, including other coins' URIs.
 */
export function parsePayment(text: string): PaymentRequest | null {
  const t = text.trim();
  if (looksLikeAddress(t)) return { address: t };
  if (t.slice(0, URI_SCHEME.length).toLowerCase() !== URI_SCHEME) return null;
  const rest = t.slice(URI_SCHEME.length);
  const q = rest.indexOf('?');
  const address = q < 0 ? rest : rest.slice(0, q);
  if (!looksLikeAddress(address)) return null;
  const out: PaymentRequest = { address };
  if (q >= 0) {
    for (const part of rest.slice(q + 1).split('&')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = part.slice(0, eq);
      let value: string;
      try {
        value = decodeURIComponent(part.slice(eq + 1));
      } catch {
        return null;
      }
      if (key === 'tx_amount') {
        const a = parseAmount(value);
        if (a === null) return null;
        if (a > 0n) out.amount = a;
      } else if (key === 'tx_description') out.description = value;
      else if (key === 'recipient_name') out.recipient = value;
    }
  }
  return out;
}
