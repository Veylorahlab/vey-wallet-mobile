// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { useCallback, useEffect, useState, useSyncExternalStore } from 'preact/compat';
import type { Controller } from './core/controller';
import { useToast } from './ui/common';
import { Contacts, Settings } from './ui/more';
import { Lock, SeedBackup, Welcome } from './ui/onboarding';
import { BalancePanel, Receive, Send, Transactions, type FundsTab } from './ui/wallet';

type Page = 'wallet' | 'contacts' | 'settings';

function StatusPill({ ctl }: { ctl: Controller }) {
  const s = ctl.get().status;
  if (!s || !ctl.get().nodes.selected) return <span class="pill bad"><i />No node</span>;
  if (s.connection !== 'connected') return <span class="pill bad"><i />Offline</span>;
  if (!s.synced) return <span class="pill warn"><i />Syncing</span>;
  return <span class="pill ok"><i />Synced</span>;
}

export function App({ ctl, initial }: { ctl: Controller; initial?: { page?: Page; tab?: FundsTab } }) {
  const snap = useSyncExternalStore(ctl.subscribe, ctl.get);
  const [page, setPage] = useState<Page>(initial?.page ?? 'wallet');
  const [tab, setTab] = useState<FundsTab>(initial?.tab ?? 'receive');
  const [prefill, setPrefill] = useState<{ address: string; nonce: number } | undefined>();
  const [toast, setToast] = useToast();

  const pay = useCallback((address: string) => {
    setPrefill({ address, nonce: Date.now() });
    setPage('wallet');
    setTab('send');
  }, []);

  useEffect(() => {
    if (snap.phase !== 'ready') { setPage(initial?.page ?? 'wallet'); }
  }, [snap.phase, initial]);

  const header = (
    <header class="topbar">
      <div class="brand"><img src="./mark.png" alt="" />VEY<span class="dot">·</span>WALLET</div>
      {snap.phase === 'ready' && !snap.pendingSeed && <StatusPill ctl={ctl} />}
    </header>
  );

  let body;
  if (snap.phase === 'loading') body = <div class="content" />;
  else if (snap.phase === 'welcome') body = <Welcome ctl={ctl} />;
  else if (snap.phase === 'locked') body = <Lock ctl={ctl} />;
  else if (snap.pendingSeed) body = <SeedBackup ctl={ctl} seed={snap.pendingSeed} />;
  else
    body = (
      <>
        <main class="content">
          {page === 'wallet' && (
            <>
              <BalancePanel snap={snap} />
              <nav class="tabs" aria-label="Funds">
                <button class={tab === 'receive' ? 'on' : ''} onClick={() => setTab('receive')}>Receive</button>
                <button class={tab === 'send' ? 'on' : ''} onClick={() => setTab('send')}>Send</button>
                <button class={tab === 'transactions' ? 'on' : ''} onClick={() => setTab('transactions')}>Transactions</button>
              </nav>
              {tab === 'receive' && <Receive ctl={ctl} snap={snap} toast={setToast} />}
              {tab === 'send' && <Send ctl={ctl} snap={snap} toast={setToast} prefill={prefill} />}
              {tab === 'transactions' && <Transactions ctl={ctl} snap={snap} toast={setToast} />}
            </>
          )}
          {page === 'contacts' && <Contacts ctl={ctl} snap={snap} toast={setToast} onPay={pay} />}
          {page === 'settings' && <Settings ctl={ctl} snap={snap} toast={setToast} />}
        </main>
        <nav class="bottombar" aria-label="Main">
          <button class={page === 'wallet' ? 'on' : ''} onClick={() => setPage('wallet')}>Funds</button>
          <button class={page === 'contacts' ? 'on' : ''} onClick={() => setPage('contacts')}>Contacts</button>
          <button class={page === 'settings' ? 'on' : ''} onClick={() => setPage('settings')}>Settings</button>
        </nav>
      </>
    );

  return (
    <div class="shell">
      {header}
      {body}
      {toast && <div class="toast" role="status">{toast}</div>}
    </div>
  );
}
