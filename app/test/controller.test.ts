import { describe, expect, it, vi } from 'vitest';
import { Controller } from '../src/core/controller';
import { fakeAddress, MockTransport } from '../src/core/mock';
import { WalletClient } from '../src/core/wallet';
import type { Biometric } from '../src/platform/biometric';
import { MemoryStore } from '../src/platform/secure';

const PIN = '402915';

function setup(bio?: Partial<Biometric>) {
  const store = new MemoryStore();
  const biometric: Biometric = { available: async () => !!bio, verify: async () => true, ...bio };
  const transport = new MockTransport(true);
  const ctl = new Controller(new WalletClient(transport), store, biometric);
  return { ctl, store, transport };
}

describe('wallet session', () => {
  it('creates a wallet, holds the phrase until the backup is confirmed, then forgets it', async () => {
    const { ctl, store } = setup();
    await ctl.boot();
    expect(ctl.get().phase).toBe('welcome');
    await ctl.createWallet(PIN);
    const seed = ctl.get().pendingSeed!;
    expect(seed.split(' ')).toHaveLength(25);
    await ctl.enter();
    expect(ctl.get().phase).toBe('ready');

    // nothing in storage contains the phrase or the PIN
    for (const key of ['pin', 'device_secret', 'nodes', 'lock_state', 'fresh_wallet', 'seed_backup_pending']) {
      const v = (await store.get(key)) ?? '';
      expect(v).not.toContain(seed);
      expect(v).not.toContain(PIN);
    }

    // closing the app before confirming shows the phrase again after unlock
    await ctl.lock();
    expect(ctl.get().pendingSeed).toBeNull();
    expect(await ctl.unlockWithPin(PIN)).toBe(true);
    expect(ctl.get().pendingSeed).toBe(seed);

    await ctl.confirmSeedBackup();
    await ctl.lock();
    await ctl.unlockWithPin(PIN);
    expect(ctl.get().pendingSeed).toBeNull();
    await ctl.lock();
  });

  it('locks out after repeated wrong PINs', async () => {
    const { ctl } = setup();
    await ctl.boot();
    await ctl.createWallet(PIN);
    await ctl.confirmSeedBackup();
    await ctl.enter();
    await ctl.lock();
    for (let i = 0; i < 5; i++) expect(await ctl.unlockWithPin('111112')).toBe(false);
    expect(ctl.get().lock.failures).toBe(5);
    expect(ctl.lockRemainingMs()).toBeGreaterThan(25_000);
    // even the right PIN is refused during the lockout
    expect(await ctl.unlockWithPin(PIN)).toBe(false);
    expect(ctl.get().phase).toBe('locked');
  });

  it('sends with a confirmation step and records history', async () => {
    const { ctl, transport } = setup();
    await ctl.boot();
    await ctl.createWallet(PIN);
    await ctl.confirmSeedBackup();
    await ctl.addNode({ address: 'node.example.org:58081', label: 'n', ssl: false, trusted: false });
    await ctl.enter();
    await ctl.poll();
    const before = ctl.get().status!.balance;
    const to = fakeAddress(55);
    expect(await ctl.validateAddress(to)).toBe(true);
    expect(await ctl.validateAddress('nope')).toBe(false);

    const tx = await ctl.prepareSend(to, 1_000_000_000_000n, 2);
    expect(tx.fee).toBeGreaterThan(0n);
    // nothing is sent until confirmed
    expect((await new WalletClient(transport).status()).balance).toBe(before);
    await ctl.cancelSend(tx);
    await expect(ctl.confirmSend(tx, '')).rejects.toThrow();

    const tx2 = await ctl.prepareSend(to, 1_000_000_000_000n, 2);
    const ids = await ctl.confirmSend(tx2, 'Lunch');
    expect(ids).toHaveLength(1);
    const top = ctl.get().history[0];
    expect(top).toMatchObject({ txid: ids[0], direction: 'out', pending: true, note: 'Lunch' });
    await vi.waitFor(async () => {
      await ctl.poll();
      expect(ctl.get().status!.balance).toBe(before - tx2.amount - tx2.fee);
    });
    await expect(ctl.prepareSend(to, before * 2n, 2)).rejects.toThrow(/not enough/);
    await ctl.lock();
  });

  it('keeps a view-only wallet from sending', async () => {
    const { ctl } = setup();
    await ctl.boot();
    await ctl.restoreViewOnly(PIN, fakeAddress(0), 'viewkey', 0);
    await ctl.enter();
    expect(ctl.get().viewOnly).toBe(true);
    await expect(ctl.prepareSend(fakeAddress(1), 1n, 2)).rejects.toThrow(/view-only/);
    await ctl.lock();
  });

  it('manages contacts and subaddresses', async () => {
    const { ctl } = setup();
    await ctl.boot();
    await ctl.createWallet(PIN);
    await ctl.confirmSeedBackup();
    await ctl.enter();
    const n = ctl.get().addresses.length;
    const a = await ctl.newAddress('Market stall');
    expect(ctl.get().addresses).toHaveLength(n + 1);
    expect(ctl.get().addresses.at(-1)).toMatchObject({ index: a.index, label: 'Market stall' });
    await expect(ctl.addContact('Bad', 'not-an-address')).rejects.toThrow(/valid/);
    await ctl.addContact('Noor', fakeAddress(77));
    const c = ctl.get().contacts.find((x) => x.name === 'Noor')!;
    await ctl.deleteContact(c.id);
    expect(ctl.get().contacts.some((x) => x.name === 'Noor')).toBe(false);
    await ctl.lock();
  });

  it('unlocks with biometrics only after it was enabled with the PIN', async () => {
    const { ctl } = setup({});
    await ctl.boot();
    await ctl.createWallet(PIN);
    await ctl.confirmSeedBackup();
    await ctl.enter();
    expect(await ctl.setBiometric(true, '999990')).toBe(false);
    expect(await ctl.setBiometric(true, PIN)).toBe(true);
    await ctl.lock();
    expect(await ctl.unlockWithBiometric()).toBe(true);
    await ctl.setBiometric(false, '');
    await ctl.lock();
    expect(await ctl.unlockWithBiometric()).toBe(false);
  });
});
