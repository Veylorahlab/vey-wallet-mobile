// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { formatAmount } from '../lib/amount';

export function Amount({ value, max = 12 }: { value: bigint; max?: number }) {
  return (
    <>
      {formatAmount(value, 2, max)} <span class="mint">VEY</span>
    </>
  );
}

export function Qr({ text }: { text: string }) {
  const { n, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < count; r++)
      for (let c = 0; c < count; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n: count, path: d };
  }, [text]);
  return (
    <svg class="qr" viewBox={`-1 -1 ${n + 2} ${n + 2}`} role="img" aria-label="QR code" shape-rendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  );
}

export function Sheet({ children, onClose }: { children: ComponentChildren; onClose?: () => void }) {
  return (
    <div class="sheet-wrap" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div class="sheet" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

export function useToast(): [string, (m: string) => void] {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 1800);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg, setMsg];
}

export function short(address: string, n = 8): string {
  return address.length <= n * 2 + 1 ? address : address.slice(0, n) + '…' + address.slice(-n);
}

export function when(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) +
    ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.charAt(0).toUpperCase() + m.slice(1);
}

export function PinPad(props: {
  title: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  onDone: (pin: string) => void;
  extra?: { label: string; onPress: () => void };
  minLength?: number;
}) {
  const [pin, setPin] = useState('');
  const min = props.minLength ?? 6;
  const press = (d: string) => !props.disabled && pin.length < 12 && setPin(pin + d);
  const done = () => {
    const p = pin;
    setPin('');
    props.onDone(p);
  };
  return (
    <div class="pinpad center">
      <h2>{props.title}</h2>
      {props.hint && <p class="muted small">{props.hint}</p>}
      <div class="pindots" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(min, pin.length) }, (_, i) => (
          <i class={i < pin.length ? 'on' : ''} />
        ))}
      </div>
      {props.error && <p class="error">{props.error}</p>}
      <div class="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} onClick={() => press(d)} disabled={props.disabled}>{d}</button>
        ))}
        {props.extra ? (
          <button class="plain" onClick={props.extra.onPress}>{props.extra.label}</button>
        ) : (
          <button class="plain" disabled aria-hidden="true" />
        )}
        <button onClick={() => press('0')} disabled={props.disabled}>0</button>
        <button class="plain" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete">⌫</button>
      </div>
      <button class="btn" disabled={props.disabled || pin.length < min} onClick={done}>Continue</button>
    </div>
  );
}
