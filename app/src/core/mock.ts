// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

/**
 * In-memory stand-in for the wallet core. It is compiled only into the demo
 * build (`vite build --mode demo`) used for browser previews, UI tests and the
 * screenshots in docs/screens. It holds no keys and talks to no network.
 */
import type { CoreResponse, CoreTransport } from './types';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function fakeAddress(n: number): string {
  let x = (n + 1) * 2654435761;
  let s = 'Vy';
  while (s.length < 95) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    s += B58[x % 58];
  }
  return s;
}

// Not a valid recovery phrase: "demo" and "veylorah" are not seed words.
const DEMO_SEED =
  'demo phrase only never use these words for real funds veylorah demo wallet preview screen sample text shown here is not a recovery demo phrase';

const ok = (extra: Record<string, unknown> = {}): CoreResponse => ({ ok: true, ...extra });
const fail = (error: string): CoreResponse => ({ ok: false, error });

interface MockTx {
  txid: string;
  direction: 'in' | 'out';
  amount: string;
  fee: string;
  height: number;
  timestamp: number;
  pending: boolean;
  coinbase: boolean;
  note: string;
  address: string;
}

export class MockTransport implements CoreTransport {
  private open = false;
  private viewOnly = false;
  private password = '';
  private node = '';
  private walletHeight = 0;
  private readonly nodeHeight = 24_310;
  private labels: string[] = ['Primary address'];
  private contacts: Array<{ id: number; address: string; name: string }> = [];
  private txs: MockTx[] = [];
  private pending = new Map<number, { address: string; amount: bigint; fee: bigint }>();
  private nextId = 1;
  private exists = false;

  constructor(private readonly seeded = false) {}

  async walletDir(): Promise<string> {
    return '/demo';
  }

  private seedDemoData(): void {
    const now = Math.floor(Date.now() / 1000);
    this.labels = ['Primary address', 'Shop till', 'Savings'];
    this.contacts = [
      { id: 0, address: fakeAddress(101), name: 'Amira' },
      { id: 1, address: fakeAddress(102), name: 'Corner bakery' },
    ];
    const mk = (i: number, d: 'in' | 'out', amount: string, ago: number, note: string, pending = false): MockTx => ({
      txid: Array.from({ length: 64 }, (_, k) => '0123456789abcdef'[(i * 7 + k * 13) % 16]).join(''),
      direction: d,
      amount,
      fee: d === 'out' ? '122500000' : '0',
      height: pending ? 0 : this.nodeHeight - Math.floor(ago / 120),
      timestamp: now - ago,
      pending,
      coinbase: false,
      note,
      address: fakeAddress(200 + i),
    });
    this.txs = [
      mk(1, 'in', '2500000000000', 600, 'Invoice 1042', true),
      mk(2, 'out', '1250000000000', 5400, 'Coffee beans'),
      mk(3, 'in', '18000000000000', 86400, ''),
      mk(4, 'out', '320000000000', 200000, 'Amira'),
      mk(5, 'in', '5000000000000', 420000, 'Refund'),
    ];
  }

  private balance(): bigint {
    let b = 0n;
    for (const t of this.txs) {
      if (t.pending && t.direction === 'in') continue;
      b += t.direction === 'in' ? BigInt(t.amount) : -(BigInt(t.amount) + BigInt(t.fee));
    }
    return b;
  }

  async call(req: Record<string, unknown>): Promise<CoreResponse> {
    const cmd = String(req.cmd);
    const need = () => (this.open ? null : fail('no wallet is open'));
    switch (cmd) {
      case 'init':
        return ok({ api: '1' });
      case 'walletExists':
        return ok({ exists: this.exists });
      case 'create':
      case 'restore':
      case 'restoreKeys':
      case 'open': {
        if (this.open) return fail('a wallet is already open');
        if (cmd === 'open' && !this.exists) return fail('wallet file not found');
        if (cmd === 'open' && req.password !== this.password) return fail('invalid password');
        if (cmd === 'restore' && String(req.seed).trim().split(/\s+/).length !== 25)
          return fail('Electrum-style word list failed verification');
        this.open = true;
        this.exists = true;
        this.password = String(req.password);
        this.viewOnly = cmd === 'restoreKeys' ? !req.spendKey : cmd === 'open' ? this.viewOnly : false;
        if (this.seeded && cmd !== 'open') this.seedDemoData();
        const res: Record<string, unknown> = { address: fakeAddress(0), viewOnly: this.viewOnly, nettype: 'mainnet' };
        if (cmd === 'create') res.seed = DEMO_SEED;
        return ok(res);
      }
      case 'close':
        this.open = false;
        this.pending.clear();
        return ok();
      case 'store':
      case 'setRestoreHeight':
      case 'rescan':
      case 'setTxNote':
        return need() ?? ok();
      case 'seed':
        return need() ?? (req.password === this.password ? ok({ seed: DEMO_SEED }) : fail('wrong password'));
      case 'viewKeys':
        return need() ?? ok({ address: fakeAddress(0), viewKey: 'demo-view-key-not-a-real-key' });
      case 'setNode':
        this.node = String(req.address);
        return need() ?? ok({ address: this.node });
      case 'status': {
        if (!this.open) return ok({ open: false });
        const connected = this.node !== '' && !this.node.startsWith('offline');
        if (connected) this.walletHeight = Math.min(this.nodeHeight, this.walletHeight + 13000);
        return ok({
          open: true,
          connection: connected ? 'connected' : 'disconnected',
          synced: connected && this.walletHeight >= this.nodeHeight,
          walletHeight: this.walletHeight,
          nodeHeight: connected ? this.nodeHeight : 0,
          balance: this.balance().toString(),
          unlocked: this.balance().toString(),
          viewOnly: this.viewOnly,
          nettype: 'mainnet',
          fcmpActive: connected,
        });
      }
      case 'addresses':
        return (
          need() ??
          ok({ addresses: this.labels.map((label, index) => ({ index, address: fakeAddress(index), label })) })
        );
      case 'newAddress':
        if (!this.open) return fail('no wallet is open');
        this.labels.push(String(req.label ?? ''));
        return ok({ index: this.labels.length - 1, address: fakeAddress(this.labels.length - 1) });
      case 'setAddressLabel':
        if (!this.open) return fail('no wallet is open');
        this.labels[Number(req.index)] = String(req.label);
        return ok();
      case 'validateAddress':
        return ok({ valid: /^Vy[1-9A-HJ-NP-Za-km-z]{93}$/.test(String(req.address)) });
      case 'estimateFee':
        return need() ?? ok({ fee: '122500000' });
      case 'createTx': {
        if (!this.open) return fail('no wallet is open');
        if (this.viewOnly) return fail('a view-only wallet cannot send');
        const fee = 122_500_000n;
        const amount = req.sweepAll ? this.balance() - fee : BigInt(String(req.amount));
        if (amount <= 0n || amount + fee > this.balance()) return fail('not enough money to transfer');
        const id = this.nextId++;
        this.pending.set(id, { address: String(req.address), amount, fee });
        return ok({ id, amount: amount.toString(), fee: fee.toString(), txCount: 1, address: req.address });
      }
      case 'commitTx': {
        const p = this.pending.get(Number(req.id));
        if (!p) return fail('no such pending transaction');
        this.pending.delete(Number(req.id));
        const txid = Array.from({ length: 64 }, (_, k) => '0123456789abcdef'[(this.txs.length * 5 + k * 11) % 16]).join('');
        this.txs.unshift({
          txid,
          direction: 'out',
          amount: p.amount.toString(),
          fee: p.fee.toString(),
          height: 0,
          timestamp: Math.floor(Date.now() / 1000),
          pending: true,
          coinbase: false,
          note: String(req.note ?? ''),
          address: p.address,
        });
        return ok({ txids: [txid] });
      }
      case 'cancelTx':
        this.pending.delete(Number(req.id));
        return ok();
      case 'history':
        return (
          need() ??
          ok({
            transactions: this.txs.map((t) => ({
              txid: t.txid,
              direction: t.direction,
              amount: t.amount,
              fee: t.fee,
              height: t.height,
              confirmations: t.pending ? 0 : this.nodeHeight - t.height,
              timestamp: t.timestamp,
              pending: t.pending,
              failed: false,
              coinbase: t.coinbase,
              note: t.note,
              label: '',
              destinations: t.direction === 'out' ? [{ address: t.address, amount: t.amount }] : [],
            })),
          })
        );
      case 'contacts':
        return need() ?? ok({ contacts: this.contacts });
      case 'addContact':
        if (!this.open) return fail('no wallet is open');
        this.contacts.push({
          id: this.contacts.reduce((m, c) => Math.max(m, c.id + 1), 0),
          address: String(req.address),
          name: String(req.name),
        });
        return ok();
      case 'deleteContact':
        this.contacts = this.contacts.filter((c) => c.id !== Number(req.id));
        return ok();
      case 'renameContact': {
        const c = this.contacts.find((x) => x.id === Number(req.id));
        if (!c) return fail('no such contact');
        c.name = String(req.name);
        return ok();
      }
      default:
        return fail('unknown command: ' + cmd);
    }
  }
}

export { fakeAddress };
