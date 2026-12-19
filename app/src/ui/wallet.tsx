// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { useEffect, useState } from 'preact/hooks';
import type { Controller, Snapshot } from '../core/controller';
import type { PendingTx, TxRecord } from '../core/types';
import { parseAmount, toDecimalString } from '../lib/amount';
import { buildUri, parsePayment } from '../lib/uri';
import { platform } from '../platform/device';
import { Amount, errorText, Qr, Sheet, short, when } from './common';
import { Scanner } from './scanner';

export type FundsTab = 'receive' | 'send' | 'transactions';

export function BalancePanel({ snap }: { snap: Snapshot }) {
  const s = snap.status;
  const balance = s?.balance ?? 0n;
  const unlocked = s?.unlocked ?? 0n;
  const pct = s && s.nodeHeight > 0 ? Math.min(100, Math.floor((s.walletHeight / s.nodeHeight) * 100)) : 0;
  return (
    <section class="panel balance" aria-label="Balance">
      <div class="eyebrow">Available balance</div>
      <div class="amount" data-testid="balance">
        <Amount value={unlocked} max={6} />
      </div>
      <div class="row">
        <span>Total</span>
        <span><Amount value={balance} max={6} /></span>
      </div>
      {balance > unlocked && (
        <div class="row">
          <span>Waiting for confirmations</span>
          <span><Amount value={balance - unlocked} max={6} /></span>
        </div>
      )}
      {s && s.connection === 'connected' && !s.synced && (
        <>
          <div class="row">
            <span>Synchronising</span>
            <span>Block {s.walletHeight.toLocaleString()} of {s.nodeHeight.toLocaleString()}</span>
          </div>
          <div class="progress"><span style={{ width: pct + '%' }} /></div>
        </>
      )}
    </section>
  );
}

export function Receive({ ctl, snap, toast }: { ctl: Controller; snap: Snapshot; toast: (m: string) => void }) {
  const [index, setIndex] = useState(0);
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');
  const [list, setList] = useState(false);
  const current = snap.addresses.find((a) => a.index === index) ?? snap.addresses[0];
  if (!current) return <p class="muted">Loading addresses…</p>;
  const parsed = amount.trim() === '' ? undefined : parseAmount(amount);
  const uri = buildUri({ address: current.address, amount: parsed ?? undefined });

  const create = async () => {
    const a = await ctl.newAddress(label.trim());
    setIndex(a.index);
    setLabel('');
    setList(false);
    toast('New address created');
  };

  return (
    <div>
      <div class="center">
        <Qr text={uri} />
        <div class="th">{current.label || (current.index === 0 ? 'Primary address' : `Address #${current.index}`)}</div>
        <p class="mono selectable" data-testid="receive-address">{current.address}</p>
      </div>
      <div class="btnrow">
        <button class="btn" onClick={() => void platform.copy(current.address).then(() => toast('Address copied'))}>Copy address</button>
        <button class="btn ghost" onClick={() => void platform.share(uri)}>Share</button>
      </div>
      <label for="req">Request an amount (optional)</label>
      <input id="req" inputMode="decimal" placeholder="0.00 VEY" value={amount} onInput={(e) => setAmount(e.currentTarget.value)} />
      {parsed === null && <p class="error">Enter an amount such as 1.5</p>}
      <p class="small mono selectable">{uri}</p>
      <button class="btn quiet" onClick={() => setList(true)}>Addresses ({snap.addresses.length})</button>
      {list && (
        <Sheet onClose={() => setList(false)}>
          <h2>Receiving addresses</h2>
          <p class="muted small">Use a fresh address for each person or shop that pays you. All of them pay into this wallet.</p>
          <ul class="list">
            {snap.addresses.map((a) => (
              <li key={a.index} onClick={() => { setIndex(a.index); setList(false); }}>
                <div class="main">
                  <div class="title">{a.label || (a.index === 0 ? 'Primary address' : `Address #${a.index}`)}</div>
                  <div class="sub mono">{short(a.address, 12)}</div>
                </div>
                {a.index === current.index && <span class="mint">●</span>}
              </li>
            ))}
          </ul>
          <label for="nl">Label for a new address</label>
          <div class="field-row">
            <input id="nl" placeholder="e.g. Online shop" value={label} maxLength={60} onInput={(e) => setLabel(e.currentTarget.value)} />
            <button class="btn" onClick={() => void create()}>Create</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

const PRIORITIES = [
  { id: 1, name: 'Economy' },
  { id: 2, name: 'Normal' },
  { id: 3, name: 'Fast' },
];

export function Send({ ctl, snap, toast, prefill }: {
  ctl: Controller; snap: Snapshot; toast: (m: string) => void; prefill?: { address: string; nonce: number };
}) {
  const [address, setAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [priority, setPriority] = useState(2);
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(false);
  const [pick, setPick] = useState(false);
  const [pending, setPending] = useState<PendingTx | null>(null);
  const [sent, setSent] = useState<string[] | null>(null);
  const s = snap.status;

  useEffect(() => {
    if (prefill) setAddress(prefill.address);
  }, [prefill]);

  const apply = (text: string): boolean => {
    const req = parsePayment(text);
    if (!req) {
      setError('That is not a Veylorah address or payment code.');
      return false;
    }
    setError('');
    setAddress(req.address);
    if (req.amount !== undefined) { setAmount(toDecimalString(req.amount)); setAll(false); }
    if (req.description) setNote(req.description);
    return true;
  };

  if (snap.viewOnly)
    return <div class="notice">This is a view-only wallet. It shows incoming payments but cannot send.</div>;

  const review = async () => {
    setError('');
    const addr = address.trim();
    const value = all ? 'all' : parseAmount(amount);
    if (value === null || value === 0n) return setError('Enter an amount greater than zero.');
    if (value !== 'all' && s && value > s.unlocked) return setError('That is more than your available balance.');
    setBusy(true);
    try {
      if (!(await ctl.validateAddress(addr))) throw new Error('That is not a valid Veylorah address.');
      setPending(await ctl.prepareSend(addr, value, priority));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const ids = await ctl.confirmSend(pending, note.trim());
      setPending(null);
      setSent(ids);
      setAddress(''); setAmount(''); setNote(''); setAll(false);
    } catch (e) {
      setPending(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (pending) await ctl.cancelSend(pending);
    setPending(null);
  };

  return (
    <div>
      <label for="to">Destination address</label>
      <textarea id="to" data-testid="send-address" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck={false}
        placeholder="Veylorah address" value={address} onInput={(e) => setAddress(e.currentTarget.value)} />
      <div class="btnrow">
        <button class="btn ghost" onClick={() => setScan(true)}>Scan QR</button>
        <button class="btn ghost" onClick={() => void platform.paste().then((t) => t && apply(t))}>Paste</button>
        <button class="btn ghost" onClick={() => setPick(true)}>Contacts</button>
      </div>
      <label for="amt">Amount</label>
      <div class="field-row">
        <input id="amt" data-testid="send-amount" inputMode="decimal" placeholder="0.00 VEY" disabled={all}
          value={all ? 'Entire balance' : amount} onInput={(e) => setAmount(e.currentTarget.value)} />
        <button class={'btn ' + (all ? '' : 'ghost')} onClick={() => setAll(!all)}>Max</button>
      </div>
      <p class="small">Available to send: <Amount value={s?.unlocked ?? 0n} /></p>
      <label>Network fee</label>
      <div class="tabs" role="radiogroup" aria-label="Fee level">
        {PRIORITIES.map((p) => (
          <button key={p.id} role="radio" aria-checked={priority === p.id} class={priority === p.id ? 'on' : ''}
            onClick={() => setPriority(p.id)}>{p.name}</button>
        ))}
      </div>
      <label for="note">Note (optional, stays on this phone)</label>
      <input id="note" maxLength={120} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
      {error && <p class="error" data-testid="send-error">{error}</p>}
      <button class="btn" data-testid="send-review" disabled={busy || !address.trim() || (!all && !amount.trim())} onClick={() => void review()}>
        {busy && !pending ? 'Preparing…' : 'Review payment'}
      </button>
      {s && !s.synced && <p class="small">The wallet is still synchronising. Your balance may be incomplete.</p>}

      {scan && <Scanner onClose={() => setScan(false)} onResult={(t) => { setScan(false); if (apply(t)) toast('Code scanned'); }} />}

      {pick && (
        <Sheet onClose={() => setPick(false)}>
          <h2>Contacts</h2>
          {snap.contacts.length === 0 && <p class="muted">No contacts yet. Add them on the Contacts tab.</p>}
          <ul class="list">
            {snap.contacts.map((c) => (
              <li key={c.id} onClick={() => { setAddress(c.address); setPick(false); }}>
                <div class="main"><div class="title">{c.name}</div><div class="sub mono">{short(c.address, 12)}</div></div>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {pending && (
        <Sheet>
          <div class="eyebrow">Confirm</div>
          <h2>Send this payment?</h2>
          <dl class="dl">
            <dt>To</dt><dd class="mono" data-testid="confirm-address">{pending.address}</dd>
            <dt>Amount</dt><dd data-testid="confirm-amount"><Amount value={pending.amount} /></dd>
            <dt>Network fee</dt><dd data-testid="confirm-fee"><Amount value={pending.fee} /></dd>
            <dt>Total</dt><dd><b><Amount value={pending.amount + pending.fee} /></b></dd>
            {pending.txCount > 1 && (<><dt>Transactions</dt><dd>{pending.txCount}</dd></>)}
          </dl>
          <div class="notice warn">Payments cannot be reversed. Check the address carefully.</div>
          <button class="btn" data-testid="confirm-send" disabled={busy} onClick={() => void confirm()}>{busy ? 'Sending…' : 'Send now'}</button>
          <button class="btn quiet" disabled={busy} onClick={() => void cancel()}>Cancel</button>
        </Sheet>
      )}

      {sent && (
        <Sheet onClose={() => setSent(null)}>
          <div class="eyebrow">Sent</div>
          <h2>Payment sent</h2>
          <p class="muted small">It will show as pending until the network confirms it.</p>
          {sent.map((id) => <p key={id} class="mono selectable">{id}</p>)}
          <button class="btn" onClick={() => setSent(null)}>Done</button>
        </Sheet>
      )}
    </div>
  );
}

function txTitle(t: TxRecord): string {
  if (t.coinbase) return 'Mining reward';
  return t.direction === 'in' ? 'Received' : 'Sent';
}

export function Transactions({ ctl, snap, toast }: { ctl: Controller; snap: Snapshot; toast: (m: string) => void }) {
  const [open, setOpen] = useState<TxRecord | null>(null);
  const [note, setNote] = useState('');
  if (snap.history.length === 0)
    return <p class="muted center">No transactions yet. Payments you receive or send will appear here.</p>;
  return (
    <div>
      <ul class="list" data-testid="history">
        {snap.history.map((t) => (
          <li key={t.txid + t.direction} onClick={() => { setOpen(t); setNote(t.note); }}>
            <div class="main">
              <div class="title">{txTitle(t)} {t.pending && <span class="tag">Pending</span>} {t.failed && <span class="tag danger">Failed</span>}</div>
              <div class="sub">{t.note || when(t.timestamp)}</div>
            </div>
            <div class={'right ' + (t.direction === 'in' ? 'in' : '')}>
              {t.direction === 'in' ? '+' : '−'}<Amount value={t.amount} max={4} />
            </div>
          </li>
        ))}
      </ul>
      {open && (
        <Sheet onClose={() => setOpen(null)}>
          <div class="eyebrow">{txTitle(open)}</div>
          <h2>{open.direction === 'in' ? '+' : '−'}<Amount value={open.amount} /></h2>
          <dl class="dl">
            <dt>Status</dt>
            <dd>{open.failed ? 'Failed' : open.pending ? 'Pending' : `${open.confirmations.toLocaleString()} confirmations`}</dd>
            <dt>Date</dt><dd>{when(open.timestamp)}</dd>
            {open.height > 0 && (<><dt>Block</dt><dd>{open.height.toLocaleString()}</dd></>)}
            {open.direction === 'out' && (<><dt>Network fee</dt><dd><Amount value={open.fee} /></dd></>)}
            {open.destinations.map((d) => (<><dt>To</dt><dd class="mono">{d.address}</dd></>))}
            <dt>Transaction ID</dt><dd class="mono selectable">{open.txid}</dd>
          </dl>
          <label for="txn">Note</label>
          <div class="field-row">
            <input id="txn" maxLength={120} value={note} onInput={(e) => setNote(e.currentTarget.value)} />
            <button class="btn" onClick={() => void ctl.setTxNote(open.txid, note.trim()).then(() => { toast('Note saved'); setOpen(null); })}>Save</button>
          </div>
          <button class="btn ghost" onClick={() => void platform.copy(open.txid).then(() => toast('Transaction ID copied'))}>Copy transaction ID</button>
          <button class="btn quiet" onClick={() => setOpen(null)}>Close</button>
        </Sheet>
      )}
    </div>
  );
}
