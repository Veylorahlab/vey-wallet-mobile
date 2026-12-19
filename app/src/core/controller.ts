// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import network from '../config/network.json';
import {
  addNode,
  initialNodes,
  removeNode,
  selectedNode,
  type NodeEntry,
  type NodeSettings,
} from '../lib/nodes';
import { afterFailure, checkPin, makePinRecord, NO_FAILURES, randomHex, type LockState, type PinRecord } from '../lib/pin';
import type { Biometric } from '../platform/biometric';
import { getJson, setJson, type SecureStore } from '../platform/secure';
import type { Contact, Nettype, PendingTx, Subaddress, TxRecord, WalletStatus } from './types';
import { CoreError } from './types';
import type { WalletClient } from './wallet';

export type Phase = 'loading' | 'welcome' | 'locked' | 'ready';

export interface Snapshot {
  phase: Phase;
  status: WalletStatus | null;
  history: TxRecord[];
  addresses: Subaddress[];
  contacts: Contact[];
  nodes: NodeSettings;
  lock: LockState;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  viewOnly: boolean;
  /** Recovery phrase waiting to be written down. Cleared for good once the user confirms the backup. */
  pendingSeed: string | null;
}

const K = {
  pin: 'pin',
  device: 'device_secret',
  nodes: 'nodes',
  lock: 'lock_state',
  fresh: 'fresh_wallet',
  bioKey: 'bio_unlock_key',
  seedPending: 'seed_backup_pending',
} as const;

const NETTYPE = network.nettype as Nettype;
const POLL_MS = 3000;

async function pbkdf2Hex(secret: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array((saltHex.match(/../g) ?? []).map((x) => parseInt(x, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: 310_000 },
    key,
    256,
  );
  return Array.from(new Uint8Array(bits), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Owns the wallet session: unlock, node connection, polling and all wallet actions. */
export class Controller {
  private snap: Snapshot = {
    phase: 'loading',
    status: null,
    history: [],
    addresses: [],
    contacts: [],
    nodes: { nodes: [], selected: null },
    lock: NO_FAILURES,
    biometricAvailable: false,
    biometricEnabled: false,
    viewOnly: false,
    pendingSeed: null,
  };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private path = '';
  private lastHeight = -1;
  private lastBalance = -1n;
  private polling = false;

  constructor(
    private readonly wallet: WalletClient,
    private readonly store: SecureStore,
    private readonly biometric: Biometric,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): Snapshot => this.snap;

  private update(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  async boot(): Promise<void> {
    await this.wallet.init();
    this.path = await this.wallet.walletPath();
    const nodes =
      (await getJson<NodeSettings>(this.store, K.nodes)) ?? initialNodes(network.defaultNodes, network.rpcPort);
    const lock = (await getJson<LockState>(this.store, K.lock)) ?? NO_FAILURES;
    const hasPin = (await this.store.get(K.pin)) !== null;
    const exists = await this.wallet.exists(this.path);
    const biometricAvailable = await this.biometric.available();
    const biometricEnabled = biometricAvailable && (await this.store.get(K.bioKey)) !== null;
    this.update({ nodes, lock, biometricAvailable, biometricEnabled, phase: exists && hasPin ? 'locked' : 'welcome' });
  }

  // ---- onboarding ---------------------------------------------------------
  private async passwordFor(pin: string): Promise<string> {
    let device = await this.store.get(K.device);
    if (!device) {
      device = randomHex(32);
      await this.store.set(K.device, device);
    }
    return pbkdf2Hex(pin, device);
  }

  private async savePin(pin: string): Promise<void> {
    await setJson(this.store, K.pin, await makePinRecord(pin));
    await setJson(this.store, K.lock, NO_FAILURES);
    this.update({ lock: NO_FAILURES });
  }

  /**
   * Creates the wallet. The recovery phrase is held in memory only (never written to
   * storage by the app) and shown until the user confirms they wrote it down.
   */
  async createWallet(pin: string): Promise<void> {
    const password = await this.passwordFor(pin);
    const { seed } = await this.wallet.create(this.path, password, NETTYPE);
    await this.savePin(pin);
    await this.store.set(K.fresh, '1');
    await this.store.set(K.seedPending, '1');
    this.update({ pendingSeed: seed });
  }

  /** After this the app never shows the recovery phrase again. */
  async confirmSeedBackup(): Promise<void> {
    await this.store.remove(K.seedPending);
    this.update({ pendingSeed: null });
  }

  async restoreWallet(pin: string, seed: string, restoreHeight: number): Promise<void> {
    const password = await this.passwordFor(pin);
    const words = seed.trim().toLowerCase().split(/\s+/).join(' ');
    await this.wallet.restore(this.path, password, NETTYPE, words, restoreHeight);
    await this.savePin(pin);
  }

  async restoreViewOnly(pin: string, address: string, viewKey: string, restoreHeight: number): Promise<void> {
    const password = await this.passwordFor(pin);
    await this.wallet.restoreViewOnly(this.path, password, NETTYPE, address.trim(), viewKey.trim(), restoreHeight);
    await this.savePin(pin);
  }

  /** Called once the wallet is open (after create/restore or unlock). */
  async enter(): Promise<void> {
    const status = await this.wallet.status();
    this.update({ phase: 'ready', status, viewOnly: status.viewOnly });
    await this.connect();
    await this.reload();
    this.startPolling();
  }

  // ---- lock / unlock ------------------------------------------------------
  lockRemainingMs(now = Date.now()): number {
    return Math.max(0, this.snap.lock.lockedUntil - now);
  }

  async unlockWithPin(pin: string): Promise<boolean> {
    if (this.lockRemainingMs() > 0) return false;
    const rec = await getJson<PinRecord>(this.store, K.pin);
    if (!rec || !(await checkPin(pin, rec))) {
      const lock = afterFailure(this.snap.lock, Date.now());
      await setJson(this.store, K.lock, lock);
      this.update({ lock });
      return false;
    }
    await this.openWith(await this.passwordFor(pin));
    return true;
  }

  async unlockWithBiometric(): Promise<boolean> {
    if (!this.snap.biometricEnabled || this.lockRemainingMs() > 0) return false;
    if (!(await this.biometric.verify('Unlock your wallet'))) return false;
    const password = await this.store.get(K.bioKey);
    if (!password) return false;
    await this.openWith(password);
    return true;
  }

  private async openWith(password: string): Promise<void> {
    await this.wallet.open(this.path, password, NETTYPE);
    await setJson(this.store, K.lock, NO_FAILURES);
    // The app was closed before the backup was confirmed: show the phrase again.
    const pendingSeed = (await this.store.get(K.seedPending)) ? await this.wallet.seed(password) : null;
    this.update({ lock: NO_FAILURES, pendingSeed });
    await this.enter();
  }

  /** Turning biometrics on stores the wallet unlock key in the platform keystore. */
  async setBiometric(enabled: boolean, pin: string): Promise<boolean> {
    if (!enabled) {
      await this.store.remove(K.bioKey);
      this.update({ biometricEnabled: false });
      return true;
    }
    const rec = await getJson<PinRecord>(this.store, K.pin);
    if (!rec || !(await checkPin(pin, rec))) return false;
    if (!(await this.biometric.verify('Enable biometric unlock'))) return false;
    await this.store.set(K.bioKey, await this.passwordFor(pin));
    this.update({ biometricEnabled: true });
    return true;
  }

  async verifyPin(pin: string): Promise<boolean> {
    const rec = await getJson<PinRecord>(this.store, K.pin);
    return !!rec && (await checkPin(pin, rec));
  }

  async lock(): Promise<void> {
    if (this.snap.phase !== 'ready') return;
    this.stopPolling();
    try {
      await this.wallet.close(true);
    } finally {
      this.lastHeight = -1;
      this.lastBalance = -1n;
      this.update({ phase: 'locked', status: null, history: [], addresses: [], contacts: [], pendingSeed: null });
    }
  }

  // ---- node ---------------------------------------------------------------
  private async connect(): Promise<void> {
    const node = selectedNode(this.snap.nodes);
    if (!node) return;
    try {
      await this.wallet.setNode({ address: node.address, ssl: node.ssl, trusted: node.trusted });
    } catch {
      // shown as "not connected" by the status poll
    }
  }

  private async saveNodes(nodes: NodeSettings): Promise<void> {
    await setJson(this.store, K.nodes, nodes);
    this.update({ nodes });
  }

  async addNode(entry: NodeEntry): Promise<void> {
    await this.saveNodes(addNode(this.snap.nodes, entry));
    await this.connect();
  }

  async selectNode(address: string): Promise<void> {
    await this.saveNodes({ ...this.snap.nodes, selected: address });
    await this.connect();
  }

  async removeNode(address: string): Promise<void> {
    await this.saveNodes(removeNode(this.snap.nodes, address));
    await this.connect();
  }

  // ---- polling ------------------------------------------------------------
  private startPolling(): void {
    this.stopPolling();
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    void this.poll();
  }

  private stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async poll(): Promise<void> {
    if (this.polling || this.snap.phase !== 'ready') return;
    this.polling = true;
    try {
      const status = await this.wallet.status();
      if (!status.open) return;
      this.update({ status });
      // A brand-new wallet has nothing to find in old blocks: start scanning at the tip.
      if (status.connection === 'connected' && status.nodeHeight > 0 && (await this.store.get(K.fresh))) {
        await this.wallet.setRestoreHeight(Math.max(0, status.nodeHeight - 10));
        await this.store.remove(K.fresh);
      }
      if (status.walletHeight !== this.lastHeight || status.balance !== this.lastBalance) {
        this.lastHeight = status.walletHeight;
        this.lastBalance = status.balance;
        await this.reload();
      }
    } catch {
      // keep the last known state; the next tick retries
    } finally {
      this.polling = false;
    }
  }

  async reload(): Promise<void> {
    const [history, addresses, contacts] = await Promise.all([
      this.wallet.history(),
      this.wallet.addresses(),
      this.wallet.contacts(),
    ]);
    this.update({ history, addresses, contacts });
  }

  // ---- wallet actions -----------------------------------------------------
  async newAddress(label: string): Promise<Subaddress> {
    const a = await this.wallet.newAddress(label);
    await this.wallet.store();
    await this.reload();
    return a;
  }

  async labelAddress(index: number, label: string): Promise<void> {
    await this.wallet.setAddressLabel(index, label);
    await this.reload();
  }

  validateAddress(address: string): Promise<boolean> {
    return this.wallet.validateAddress(address);
  }

  prepareSend(address: string, amount: bigint | 'all', priority: number): Promise<PendingTx> {
    return this.wallet.createTx(address, amount, priority);
  }

  async confirmSend(tx: PendingTx, note: string): Promise<string[]> {
    const txids = await this.wallet.commitTx(tx.id, note);
    await this.reload();
    void this.poll();
    return txids;
  }

  async cancelSend(tx: PendingTx): Promise<void> {
    try {
      await this.wallet.cancelTx(tx.id);
    } catch (e) {
      if (!(e instanceof CoreError)) throw e;
    }
  }

  async addContact(name: string, address: string): Promise<void> {
    if (!(await this.wallet.validateAddress(address))) throw new CoreError('That is not a valid Veylorah address.');
    await this.wallet.addContact(name, address);
    await this.reload();
  }

  async deleteContact(id: number): Promise<void> {
    await this.wallet.deleteContact(id);
    await this.reload();
  }

  async setTxNote(txid: string, note: string): Promise<void> {
    await this.wallet.setTxNote(txid, note);
    await this.wallet.store();
    await this.reload();
  }

  async rescan(): Promise<void> {
    await this.wallet.rescan();
  }

  async viewKeys(pin: string): Promise<{ address: string; viewKey: string } | null> {
    if (!(await this.verifyPin(pin))) return null;
    return this.wallet.viewKeys(await this.passwordFor(pin));
  }
}
