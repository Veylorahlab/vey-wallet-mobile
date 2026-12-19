// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

/** Demo build only: jumps to a scene named in the URL, for previews and screenshots. */
import type { Controller } from './core/controller';
import type { FundsTab } from './ui/wallet';

export async function applyDemoScene(
  ctl: Controller,
  q: URLSearchParams,
): Promise<{ page?: 'wallet' | 'contacts' | 'settings'; tab?: FundsTab } | undefined> {
  const scene = q.get('scene') ?? 'welcome';
  if (scene === 'welcome') return undefined;
  const pin = '402915';
  await ctl.createWallet(pin);
  if (scene === 'seed') {
    await ctl.enter();
    return undefined;
  }
  await ctl.confirmSeedBackup();
  if (q.get('node') !== '0')
    await ctl.addNode({ address: 'node.example.org:58081', label: 'Example node', ssl: false, trusted: false });
  await ctl.enter();
  await ctl.poll();
  await ctl.poll();
  await ctl.poll();
  if (scene === 'locked') {
    await ctl.lock();
    return undefined;
  }
  if (scene === 'contacts' || scene === 'settings') return { page: scene };
  return { page: 'wallet', tab: (scene as FundsTab) ?? 'receive' };
}
