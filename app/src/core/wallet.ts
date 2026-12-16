// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { atomicFromString } from '../lib/amount';
import type {
  Contact,
  CoreResponse,
  CoreTransport,
  Nettype,
  PendingTx,
  Subaddress,
  TxRecord,
  WalletStatus,
} from './types';
import { CoreError } from './types';

type Args = Record<string, unknown>;

/** Typed client for the wallet core. All wallet logic lives behind this class. */
export class WalletClient {
  constructor(private readonly transport: CoreTransport) {}

  private async call(cmd: string, args: Args = {}): Promise<CoreResponse> {
    const res = await this.transport.call({ cmd, ...args });
    if (!res.ok) throw new CoreError(res.error || 'The wallet could not complete the request.');
    return res;
  }

  async walletPath(name = 'vey-wallet'): Promise<string> {
    return (await this.transport.walletDir()) + '/' + name;
  }

  async init(): Promise<void> {
    await this.call('init', { logLevel: 0 });
  }

  async exists(path: string): Promise<boolean> {
    return (await this.call('walletExists', { path })).exists === true;
  }

  async create(path: string, password: string, nettype: Nettype): Promise<{ address: string; seed: string }> {
    const r = await this.call('create', { path, password, nettype });
    return { address: String(r.address), seed: String(r.seed) };
  }

  async restore(path: string, password: string, nettype: Nettype, seed: string, restoreHeight: number): Promise<string> {
    const r = await this.call('restore', { path, password, nettype, seed, restoreHeight });
    return String(r.address);
  }

  async restoreViewOnly(
    path: string,
    password: string,
    nettype: Nettype,
    address: string,
    viewKey: string,
    restoreHeight: number,
  ): Promise<string> {
    const r = await this.call('restoreKeys', { path, password, nettype, address, viewKey, restoreHeight });
    return String(r.address);
  }

  async open(path: string, password: string, nettype: Nettype): Promise<{ address: string; viewOnly: boolean }> {
    const r = await this.call('open', { path, password, nettype });
    return { address: String(r.address), viewOnly: r.viewOnly === true };
  }

  async close(store = true): Promise<void> {
    await this.call('close', { store });
  }

  async store(): Promise<void> {
    await this.call('store');
  }

  async seed(password: string): Promise<string> {
    return String((await this.call('seed', { password })).seed);
  }

  async viewKeys(password: string): Promise<{ address: string; viewKey: string }> {
    const r = await this.call('viewKeys', { password });
    return { address: String(r.address), viewKey: String(r.viewKey) };
  }

  async setNode(node: { address: string; ssl: boolean; trusted: boolean; proxy?: string }): Promise<void> {
    await this.call('setNode', { ...node });
  }

  async setRestoreHeight(height: number): Promise<void> {
    await this.call('setRestoreHeight', { height });
  }

  async rescan(): Promise<void> {
    await this.call('rescan');
  }

  async status(): Promise<WalletStatus> {
    const r = await this.call('status');
    return {
      open: r.open === true,
      connection: (r.connection as WalletStatus['connection']) ?? 'disconnected',
      synced: r.synced === true,
      walletHeight: Number(r.walletHeight ?? 0),
      nodeHeight: Number(r.nodeHeight ?? 0),
      balance: atomicFromString(String(r.balance ?? '0')),
      unlocked: atomicFromString(String(r.unlocked ?? '0')),
      viewOnly: r.viewOnly === true,
      nettype: (r.nettype as Nettype) ?? 'mainnet',
      fcmpActive: r.fcmpActive === true,
    };
  }

  async addresses(): Promise<Subaddress[]> {
    const r = await this.call('addresses');
    return (r.addresses as Array<Record<string, unknown>>).map((a) => ({
      index: Number(a.index),
      address: String(a.address),
      label: String(a.label ?? ''),
    }));
  }

  async newAddress(label: string): Promise<Subaddress> {
    const r = await this.call('newAddress', { label });
    return { index: Number(r.index), address: String(r.address), label };
  }

  async setAddressLabel(index: number, label: string): Promise<void> {
    await this.call('setAddressLabel', { index, label });
  }

  async validateAddress(address: string): Promise<boolean> {
    return (await this.call('validateAddress', { address })).valid === true;
  }

  async estimateFee(address: string, amount: bigint, priority: number): Promise<bigint> {
    const r = await this.call('estimateFee', { address, amount: amount.toString(), priority });
    return atomicFromString(String(r.fee));
  }

  async createTx(address: string, amount: bigint | 'all', priority: number): Promise<PendingTx> {
    const r = await this.call(
      'createTx',
      amount === 'all' ? { address, sweepAll: true, priority } : { address, amount: amount.toString(), priority },
    );
    return {
      id: Number(r.id),
      amount: atomicFromString(String(r.amount)),
      fee: atomicFromString(String(r.fee)),
      txCount: Number(r.txCount),
      address,
    };
  }

  async commitTx(id: number, note: string): Promise<string[]> {
    const r = await this.call('commitTx', { id, note });
    return (r.txids as unknown[]).map(String);
  }

  async cancelTx(id: number): Promise<void> {
    await this.call('cancelTx', { id });
  }

  async history(): Promise<TxRecord[]> {
    const r = await this.call('history');
    const list = (r.transactions as Array<Record<string, unknown>>).map(
      (t): TxRecord => ({
        txid: String(t.txid),
        direction: t.direction === 'out' ? 'out' : 'in',
        amount: atomicFromString(String(t.amount)),
        fee: atomicFromString(String(t.fee)),
        height: Number(t.height),
        confirmations: Number(t.confirmations),
        timestamp: Number(t.timestamp),
        pending: t.pending === true,
        failed: t.failed === true,
        coinbase: t.coinbase === true,
        note: String(t.note ?? ''),
        label: String(t.label ?? ''),
        destinations: ((t.destinations as Array<Record<string, unknown>>) ?? []).map((d) => ({
          address: String(d.address),
          amount: atomicFromString(String(d.amount)),
        })),
      }),
    );
    // newest first; pending on top
    return list.sort((a, b) => Number(b.pending) - Number(a.pending) || b.timestamp - a.timestamp);
  }

  async setTxNote(txid: string, note: string): Promise<void> {
    await this.call('setTxNote', { txid, note });
  }

  async contacts(): Promise<Contact[]> {
    const r = await this.call('contacts');
    return (r.contacts as Array<Record<string, unknown>>).map((c) => ({
      id: Number(c.id),
      address: String(c.address),
      name: String(c.name ?? ''),
    }));
  }

  async addContact(name: string, address: string): Promise<void> {
    await this.call('addContact', { name, address });
  }

  async deleteContact(id: number): Promise<void> {
    await this.call('deleteContact', { id });
  }

  async renameContact(id: number, name: string): Promise<void> {
    await this.call('renameContact', { id, name });
  }
}
