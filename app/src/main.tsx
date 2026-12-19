// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { render } from 'preact';
import { App } from './app';
import { Controller } from './core/controller';
import { WalletClient } from './core/wallet';
import { noBiometric } from './platform/biometric';
import { isNative, platform } from './platform/device';
import { MemoryStore } from './platform/secure';
import './styles.css';

const AUTO_LOCK_MS = 60_000;

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  let ctl: Controller;
  let initial: Parameters<typeof App>[0]['initial'];

  if (import.meta.env.MODE === 'demo') {
    // Browser preview with an in-memory stand-in. Never part of a device build.
    const { MockTransport } = await import('./core/mock');
    const { applyDemoScene } = await import('./demo');
    const q = new URLSearchParams(location.search);
    ctl = new Controller(new WalletClient(new MockTransport(q.get('seeded') !== '0')), new MemoryStore(), noBiometric);
    await ctl.boot();
    initial = await applyDemoScene(ctl, q);
  } else if (isNative) {
    const [{ NativeTransport }, { nativeStore }, { nativeBiometric }] = await Promise.all([
      import('./core/native'),
      import('./platform/secure'),
      import('./platform/biometric'),
    ]);
    ctl = new Controller(new WalletClient(new NativeTransport()), await nativeStore(), await nativeBiometric());
    await ctl.boot();
    let hiddenAt = 0;
    await platform.onActiveChange((active) => {
      if (!active) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MS) void ctl.lock();
    });
  } else {
    root.textContent = 'VEY Wallet runs on Android and iOS. Use the demo build for a browser preview.';
    return;
  }
  render(<App ctl={ctl} initial={initial} />, root);
}

void start();
