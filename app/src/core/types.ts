// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

/** Mirrors the veycore JSON commands (docs/core-api.md). Amounts are atomic-unit strings on the wire. */
export type Nettype = 'mainnet' | 'testnet' | 'stagenet';

export interface CoreResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

/** The single entry point every platform implements. */
export interface CoreTransport {
  call(request: Record<string, unknown>): Promise<CoreResponse>;
  /** Directory where wallet files live. */
  walletDir(): Promise<string>;
}

export interface WalletStatus {
  open: boolean;
  connection: 'connected' | 'disconnected' | 'wrongVersion';
  synced: boolean;
  walletHeight: number;
  nodeHeight: number;
  balance: bigint;
  unlocked: bigint;
  viewOnly: boolean;
  nettype: Nettype;
  /** the node is on the FCMP++ rules */
  fcmpActive: boolean;
}

export interface Subaddress {
  index: number;
  address: string;
  label: string;
}

export interface TxDestination {
  address: string;
  amount: bigint;
}

export interface TxRecord {
  txid: string;
  direction: 'in' | 'out';
  amount: bigint;
  fee: bigint;
  height: number;
  confirmations: number;
  timestamp: number;
  pending: boolean;
  failed: boolean;
  coinbase: boolean;
  note: string;
  label: string;
  destinations: TxDestination[];
}

export interface Contact {
  id: number;
  address: string;
  name: string;
}

export interface PendingTx {
  id: number;
  amount: bigint;
  fee: bigint;
  txCount: number;
  address: string;
}

export class CoreError extends Error {}
