// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
//
// End-to-end wallet test against a private, offline Veylorah test chain.
//
// It starts a Veylorah node (the FCMP++ release) on an isolated testnet with a
// fixed difficulty, mines past the FCMP++ activation height, and drives two
// wallets through the same veycore entry point the mobile apps use:
// create, receive, send (an FCMP++ transaction), history, restore from the
// recovery phrase, view-only, subaddresses, payment URIs and contacts.
//
//   VEYLORAHD=/path/to/veylorahd VEYCORE_CLI=/path/to/veycore-cli node core/test/e2e.mjs
//
// Nothing here touches mainnet or any public network; all keys are created in
// a temporary directory and deleted afterwards.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const VEYLORAHD = process.env.VEYLORAHD ?? 'veylorahd';
const VEYCORE_CLI = process.env.VEYCORE_CLI ?? 'veycore-cli';
const RPC_PORT = Number(process.env.E2E_RPC_PORT ?? 48581);
const P2P_PORT = Number(process.env.E2E_P2P_PORT ?? 48580);
const FCMP_HEIGHT = Number(process.env.E2E_FCMP_HEIGHT ?? 2120); // testnet v18 (final FCMP++ rules)
const UNLOCK_WINDOW = 60;
const SPENDABLE_AGE = 10;
const COIN = 1_000_000_000_000n;
const NODE = `127.0.0.1:${RPC_PORT}`;

const dir = mkdtempSync(join(tmpdir(), 'vey-e2e-'));
const children = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Core {
  constructor(name) {
    this.name = name;
    this.proc = spawn(VEYCORE_CLI, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    children.push(this.proc);
    this.waiting = [];
    createInterface({ input: this.proc.stdout }).on('line', (line) => { if (line.startsWith('{')) this.waiting.shift()?.(JSON.parse(line)); });
  }
  raw(cmd, args = {}) {
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      this.proc.stdin.write(JSON.stringify({ cmd, ...args }) + '\n');
    });
  }
  async call(cmd, args = {}) {
    const res = await this.raw(cmd, args);
    assert.equal(res.ok, true, `${this.name} ${cmd}: ${res.error}`);
    return res;
  }
  async fails(cmd, args, pattern) {
    const res = await this.raw(cmd, args);
    assert.equal(res.ok, false, `${this.name} ${cmd} should fail`);
    assert.match(res.error, pattern);
  }
  async sync() {
    await this.call('refresh');
    return this.call('status');
  }
}

async function rpc(path, body) {
  const res = await fetch(`http://${NODE}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return res.json();
}
const jsonRpc = async (method, params = {}) => (await rpc('json_rpc', { jsonrpc: '2.0', id: '0', method, params })).result;
const height = async () => (await rpc('get_height')).height;

async function mineTo(target, address) {
  const start = await rpc('start_mining', { miner_address: address, threads_count: 1, do_background_mining: false, ignore_battery: true });
  assert.equal(start.status, 'OK', 'start_mining: ' + JSON.stringify(start));
  let last = 0;
  for (;;) {
    const h = await height();
    if (h >= target) break;
    if (h - last >= 250) { log(`  height ${h} / ${target}`); last = h; }
    await sleep(500);
  }
  await rpc('stop_mining');
  return height();
}

async function main() {
  log('starting node (isolated testnet, offline, fixed difficulty)');
  const node = spawn(VEYLORAHD, [
    '--testnet', '--offline', '--fixed-difficulty', '1', '--data-dir', join(dir, 'node'),
    '--rpc-bind-ip', '127.0.0.1', '--rpc-bind-port', String(RPC_PORT),
    '--p2p-bind-ip', '127.0.0.1', '--p2p-bind-port', String(P2P_PORT),
    '--no-zmq', '--no-igd', '--non-interactive', '--log-level', '0',
  ], { stdio: 'ignore' });
  children.push(node);
  for (let i = 0; ; i++) {
    try { await height(); break; } catch { if (i > 120) throw new Error('node did not start'); await sleep(500); }
  }

  const A = new Core('A');
  const B = new Core('B');
  await A.call('init');
  await B.call('init');

  // ---- create ------------------------------------------------------------
  let pathA = join(dir, 'wallet-a');
  const pwA = 'e2e-password-a';
  const created = await A.call('create', { path: pathA, password: pwA, nettype: 'testnet' });
  assert.equal(created.seed.split(' ').length, 25, 'recovery phrase has 25 words');
  assert.equal(created.viewOnly, false);
  assert.equal((await A.call('walletExists', { path: pathA })).exists, true);
  assert.equal((await A.call('validateAddress', { address: created.address })).valid, true);
  assert.equal((await A.call('validateAddress', { address: created.address.slice(0, -1) + 'x' })).valid, false);
  await A.fails('seed', { password: 'wrong' }, /wrong password/);
  assert.equal((await A.call('seed', { password: pwA })).seed, created.seed);
  log('wallet A created, address length', created.address.length);

  const b = await B.call('create', { path: join(dir, 'wallet-b'), password: 'e2e-password-b', nettype: 'testnet' });
  assert.notEqual(b.address, created.address);
  // Freshly created wallets skip ahead to the node's current height; this chain is mined
  // after creation, so re-open both from their phrases with a restore height of 0.
  await B.call('close');
  await B.call('restore', { path: join(dir, 'wallet-b2'), password: 'e2e-password-b', nettype: 'testnet', seed: b.seed, restoreHeight: 0 });
  await A.call('close');
  pathA = join(dir, 'wallet-a2');
  await A.call('restore', { path: pathA, password: pwA, nettype: 'testnet', seed: created.seed, restoreHeight: 0 });

  // ---- mine past the FCMP++ activation, with spendable post-fork outputs ---
  const target = FCMP_HEIGHT + UNLOCK_WINDOW + SPENDABLE_AGE + 20;
  log(`mining to height ${target} (FCMP++ rules from ${FCMP_HEIGHT})`);
  await mineTo(target, created.address);
  const fork = await jsonRpc('hard_fork_info');
  assert.ok(fork.version >= 18, `chain is on FCMP++ rules (v${fork.version})`);

  // ---- connect + balance ---------------------------------------------------
  await A.call('setNode', { address: NODE, trusted: true, autoRefresh: false });
  let st = await A.sync();
  assert.equal(st.connection, 'connected');
  assert.equal(st.fcmpActive, true, 'wallet sees the FCMP++ rules');
  assert.ok(BigInt(st.unlocked) > 10n * COIN, 'wallet A has spendable funds: ' + st.unlocked);
  log(`wallet A synced to ${st.walletHeight}; unlocked ${BigInt(st.unlocked) / COIN} VEY`);

  // ---- receive: subaddress + payment URI -----------------------------------
  await B.call('setNode', { address: NODE, trusted: true, autoRefresh: false });
  const sub = await B.call('newAddress', { label: 'Shop till' });
  assert.equal(sub.index, 1);
  const addrs = (await B.call('addresses')).addresses;
  assert.deepEqual(addrs.map((a) => a.label).slice(1), ['Shop till']);
  const amount = 1_500_000_000_000n;
  const { uri } = await B.call('makeUri', { address: sub.address, amount: amount.toString(), description: 'Order 7' });
  assert.ok(uri.startsWith('veylorah:' + sub.address), uri);
  const parsed = await A.call('parseUri', { uri });
  assert.deepEqual([parsed.address, parsed.amount, parsed.description], [sub.address, amount.toString(), 'Order 7']);
  await A.fails('parseUri', { uri: 'bitcoin:' + sub.address }, /scheme/);

  // ---- send: fee, confirmation step, FCMP++ transaction --------------------
  await A.fails('createTx', { address: 'not-an-address', amount: '1' }, /invalid address/);
  await A.fails('createTx', { address: sub.address, amount: '0' }, /greater than zero/);
  await A.fails('createTx', { address: sub.address, amount: (BigInt(st.balance) * 2n).toString() }, /./);
  const est = await A.call('estimateFee', { address: sub.address, amount: amount.toString(), priority: 2 });
  assert.ok(BigInt(est.fee) > 0n);

  const cancelled = await A.call('createTx', { address: sub.address, amount: amount.toString(), priority: 2 });
  await A.call('cancelTx', { id: cancelled.id });
  await A.fails('commitTx', { id: cancelled.id }, /no such pending/);

  const t0 = Date.now();
  const tx = await A.call('createTx', { address: parsed.address, amount: parsed.amount, priority: 2 });
  assert.equal(tx.amount, amount.toString());
  assert.ok(BigInt(tx.fee) > 0n && BigInt(tx.fee) < COIN, 'sane fee: ' + tx.fee);
  log(`transaction built in ${((Date.now() - t0) / 1000).toFixed(1)} s, fee ${tx.fee} atomic units`);
  const sent = await A.call('commitTx', { id: tx.id, note: 'Order 7' });
  assert.equal(sent.txids.length, tx.txCount);
  const txid = sent.txids[0];

  const onChain = await rpc('get_transactions', { txs_hashes: [txid], decode_as_json: true });
  const decoded = JSON.parse(onChain.txs[0].as_json);
  assert.equal(decoded.rct_signatures.type, 7, 'transaction uses the FCMP++ proof type');
  log('node accepted FCMP++ transaction', txid);

  // pending on both sides before it is mined
  st = await B.sync();
  let hist = (await B.call('history')).transactions;
  assert.ok(hist.some((t) => t.txid === txid && t.pending && t.direction === 'in'), 'B sees the payment as pending');

  // ---- confirm + history ---------------------------------------------------
  await mineTo((await height()) + SPENDABLE_AGE + 2, created.address);
  st = await B.sync();
  assert.equal(st.balance, amount.toString(), 'wallet B received the payment');
  assert.equal(st.unlocked, amount.toString(), 'and it is spendable after 10 confirmations');
  hist = (await B.call('history')).transactions;
  const rx = hist.find((t) => t.txid === txid);
  assert.ok(rx && rx.direction === 'in' && !rx.pending && rx.amount === amount.toString() && rx.confirmations >= 10);
  assert.equal(rx.label, 'Shop till', 'incoming payment is tagged with the subaddress label');

  const before = BigInt((await A.call('status')).balance);
  st = await A.sync();
  const out = (await A.call('history')).transactions.find((t) => t.txid === txid);
  assert.ok(out && out.direction === 'out' && !out.pending && out.fee === tx.fee && out.note === 'Order 7');
  assert.equal(out.destinations[0]?.address, sub.address);
  await A.call('setTxNote', { txid, note: 'Order 7 (paid)' });
  assert.equal((await A.call('history')).transactions.find((t) => t.txid === txid).note, 'Order 7 (paid)');
  assert.ok(before >= 0n);
  log('history verified on both wallets');

  // ---- B spends what it received (a wallet holding only FCMP++-era outputs) -
  const back = await B.call('createTx', { address: created.address, sweepAll: true, priority: 1 });
  assert.equal(BigInt(back.amount) + BigInt(back.fee), amount);
  const backSent = await B.call('commitTx', { id: back.id });
  await mineTo((await height()) + 2, created.address);
  st = await B.sync();
  assert.equal(st.balance, '0', 'wallet B swept its balance');
  assert.ok((await B.call('history')).transactions.some((t) => t.txid === backSent.txids[0] && t.direction === 'out'));

  // ---- contacts ------------------------------------------------------------
  await A.call('addContact', { name: 'Shop', address: sub.address });
  await A.fails('addContact', { name: 'Bad', address: 'nope' }, /./);
  let contacts = (await A.call('contacts')).contacts;
  assert.deepEqual(contacts.map((c) => [c.name, c.address]), [['Shop', sub.address]]);
  await A.call('renameContact', { id: contacts[0].id, name: 'Corner shop' });
  assert.equal((await A.call('contacts')).contacts[0].name, 'Corner shop');
  await A.call('deleteContact', { id: contacts[0].id });
  assert.equal((await A.call('contacts')).contacts.length, 0);

  // ---- close, reopen, wrong password ---------------------------------------
  const finalA = await A.sync();
  const keys = await A.call('viewKeys', { password: pwA });
  await A.call('close');
  assert.equal((await A.call('status')).open, false);
  await A.fails('open', { path: pathA, password: 'wrong', nettype: 'testnet' }, /./);
  await A.call('open', { path: pathA, password: pwA, nettype: 'testnet' });
  const reopened = await A.call('status');
  assert.equal(reopened.balance, finalA.balance, `balance survives close and reopen (${reopened.balance} vs ${finalA.balance})`);
  await A.call('setNode', { address: NODE, trusted: true, autoRefresh: false });
  const latestA = await A.sync(); // the chain may have advanced since the earlier sync
  await A.call('close');

  // ---- restore from the recovery phrase ------------------------------------
  const R = new Core('R');
  await R.call('init');
  await R.fails('restore', { path: join(dir, 'bad'), password: 'x', nettype: 'testnet', seed: 'one two three' }, /./);
  const restored = await R.call('restore', { path: join(dir, 'wallet-r'), password: 'pw-r', nettype: 'testnet', seed: created.seed });
  assert.equal(restored.address, created.address, 'restored wallet has the same address');
  await R.call('setNode', { address: NODE, trusted: true, autoRefresh: false });
  st = await R.sync();
  assert.equal(st.balance, latestA.balance, `restored wallet finds the same balance (${st.balance} vs ${latestA.balance}, height ${st.walletHeight})`);
  assert.ok((await R.call('history')).transactions.some((t) => t.txid === txid && t.direction === 'out'));
  await R.call('close');
  log('restore from recovery phrase verified');

  // ---- view-only ------------------------------------------------------------
  await R.call('restoreKeys', { path: join(dir, 'wallet-v'), password: 'pw-v', nettype: 'testnet', address: keys.address, viewKey: keys.viewKey });
  await R.call('setNode', { address: NODE, trusted: true, autoRefresh: false });
  st = await R.sync();
  assert.equal(st.viewOnly, true);
  assert.ok(BigInt(st.balance) > 0n, 'view-only wallet sees incoming funds');
  await R.fails('createTx', { address: sub.address, amount: '1000' }, /view-only/);
  await R.fails('seed', { password: 'pw-v' }, /view-only/);
  await R.call('close');

  log('PASS');
}

let code = 0;
try {
  await main();
} catch (e) {
  console.error('FAIL', e);
  code = 1;
} finally {
  for (const c of children) c.kill('SIGTERM');
  await sleep(1500);
  for (const c of children) c.kill('SIGKILL');
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
