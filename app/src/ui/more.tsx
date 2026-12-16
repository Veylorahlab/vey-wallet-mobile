// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { useState } from 'preact/hooks';
import network from '../config/network.json';
import type { Controller, Snapshot } from '../core/controller';
import { isOnion, normalizeNode } from '../lib/nodes';
import { parsePayment } from '../lib/uri';
import { platform } from '../platform/device';
import { errorText, PinPad, Sheet, short } from './common';
import { Scanner } from './scanner';

export function Contacts({ ctl, snap, toast, onPay }: {
  ctl: Controller; snap: Snapshot; toast: (m: string) => void; onPay: (address: string) => void;
}) {
  const [add, setAdd] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [scan, setScan] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const current = snap.contacts.find((c) => c.id === open);

  const save = async () => {
    try {
      await ctl.addContact(name.trim(), address.trim());
      setAdd(false); setName(''); setAddress(''); setError('');
      toast('Contact saved');
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div>
      <div class="eyebrow">Address book</div>
      <h2>Contacts</h2>
      {snap.contacts.length === 0 && <p class="muted">Save the addresses of people and shops you pay often.</p>}
      <ul class="list" data-testid="contacts">
        {snap.contacts.map((c) => (
          <li key={c.id} onClick={() => setOpen(c.id)}>
            <div class="main"><div class="title">{c.name}</div><div class="sub mono">{short(c.address, 12)}</div></div>
            <span class="muted">›</span>
          </li>
        ))}
      </ul>
      <button class="btn" onClick={() => setAdd(true)}>Add contact</button>

      {add && (
        <Sheet onClose={() => setAdd(false)}>
          <h2>New contact</h2>
          <label for="cn">Name</label>
          <input id="cn" maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
          <label for="ca">Veylorah address</label>
          <textarea id="ca" autocapitalize="none" autocomplete="off" spellcheck={false} value={address}
            onInput={(e) => setAddress(e.currentTarget.value)} />
          <button class="btn ghost" onClick={() => setScan(true)}>Scan QR</button>
          {error && <p class="error">{error}</p>}
          <button class="btn" disabled={!name.trim() || !address.trim()} onClick={() => void save()}>Save contact</button>
          <button class="btn quiet" onClick={() => setAdd(false)}>Cancel</button>
        </Sheet>
      )}
      {scan && (
        <Scanner onClose={() => setScan(false)} onResult={(t) => {
          setScan(false);
          const req = parsePayment(t);
          if (req) setAddress(req.address); else setError('That is not a Veylorah address.');
        }} />
      )}
      {current && (
        <Sheet onClose={() => setOpen(null)}>
          <h2>{current.name}</h2>
          <p class="mono selectable">{current.address}</p>
          {!snap.viewOnly && <button class="btn" onClick={() => { setOpen(null); onPay(current.address); }}>Pay this contact</button>}
          <button class="btn ghost" onClick={() => void platform.copy(current.address).then(() => toast('Address copied'))}>Copy address</button>
          <button class="btn dangerous" onClick={() => void ctl.deleteContact(current.id).then(() => { setOpen(null); toast('Contact removed'); })}>Remove contact</button>
        </Sheet>
      )}
    </div>
  );
}

export function Settings({ ctl, snap, toast }: { ctl: Controller; snap: Snapshot; toast: (m: string) => void }) {
  const [sheet, setSheet] = useState<'node' | 'bio' | 'keys' | 'rescan' | null>(null);
  const [addr, setAddr] = useState('');
  const [label, setLabel] = useState('');
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState('');
  const [keys, setKeys] = useState<{ address: string; viewKey: string } | null>(null);
  const s = snap.status;
  const close = () => { setSheet(null); setError(''); setKeys(null); };

  const addNode = async () => {
    const n = normalizeNode(addr, network.rpcPort);
    if (!n) return setError('Enter a node address such as node.example.org:' + network.rpcPort);
    await ctl.addNode({ address: n.address, ssl: n.ssl, trusted, label: label.trim() || n.address });
    setAddr(''); setLabel(''); setTrusted(false);
    close();
    toast('Node added');
  };

  return (
    <div>
      <div class="eyebrow">Settings</div>
      <h2>Network</h2>
      <div class="panel">
        <div class="small">Status</div>
        <div data-testid="node-status">
          {!snap.nodes.selected ? 'No node selected'
            : s?.connection === 'connected' ? (s.synced ? 'Connected and synchronised' : 'Connected, synchronising')
            : s?.connection === 'wrongVersion' ? 'This node runs an incompatible version' : 'Not connected'}
        </div>
        {s && s.nodeHeight > 0 && <div class="small">Network height {s.nodeHeight.toLocaleString()}{s.fcmpActive ? ' · FCMP++ active' : ''}</div>}
      </div>
      {snap.nodes.nodes.length === 0 && (
        <div class="notice warn">Add a Veylorah node to connect to. Your own node gives the best privacy.</div>
      )}
      <ul class="list" data-testid="nodes">
        {snap.nodes.nodes.map((n) => (
          <li key={n.address}>
            <div class="main" onClick={() => void ctl.selectNode(n.address)}>
              <div class="title">{n.label} {n.address === snap.nodes.selected && <span class="mint">●</span>}</div>
              <div class="sub mono">{n.address}{n.ssl ? ' · TLS' : ''}{n.trusted ? ' · my node' : ''}{isOnion(n.address) ? ' · onion' : ''}</div>
            </div>
            {!n.builtin && <button class="btn inline quiet" onClick={() => void ctl.removeNode(n.address)}>Remove</button>}
          </li>
        ))}
      </ul>
      <button class="btn ghost" onClick={() => setSheet('node')}>Add a node</button>

      <h2 class="th">Security</h2>
      <ul class="list">
        {snap.biometricAvailable && (
          <li onClick={() => (snap.biometricEnabled ? void ctl.setBiometric(false, '').then(() => toast('Biometric unlock off')) : setSheet('bio'))}>
            <div class="main"><div class="title">Biometric unlock</div><div class="sub">Fingerprint or face instead of the PIN</div></div>
            <span class={snap.biometricEnabled ? 'mint' : 'muted'}>{snap.biometricEnabled ? 'On' : 'Off'}</span>
          </li>
        )}
        <li onClick={() => void ctl.lock()}>
          <div class="main"><div class="title">Lock now</div><div class="sub">The wallet also locks when you leave the app</div></div>
        </li>
        <li onClick={() => setSheet('keys')}>
          <div class="main"><div class="title">View-only details</div><div class="sub">Address and view key, to watch this wallet elsewhere</div></div>
        </li>
      </ul>

      <h2 class="th">Wallet</h2>
      <ul class="list">
        <li onClick={() => setSheet('rescan')}>
          <div class="main"><div class="title">Rescan the blockchain</div><div class="sub">Use if a payment is missing</div></div>
        </li>
      </ul>
      <p class="small center">VEY Wallet {__APP_VERSION__} · {s?.nettype ?? network.nettype}{snap.viewOnly ? ' · view-only' : ''}</p>
      <p class="small center">Open source. Licence notices are in the app package and the source repository.</p>

      {sheet === 'node' && (
        <Sheet onClose={close}>
          <h2>Add a node</h2>
          <label for="na">Address</label>
          <input id="na" data-testid="node-address" autocapitalize="none" autocomplete="off" spellcheck={false}
            placeholder={'host:' + network.rpcPort} value={addr} onInput={(e) => setAddr(e.currentTarget.value)} />
          <p class="small">Start with https:// if the node uses TLS.</p>
          <label for="nn">Name (optional)</label>
          <input id="nn" maxLength={40} value={label} onInput={(e) => setLabel(e.currentTarget.value)} />
          <label><input type="checkbox" class="check" checked={trusted} onChange={(e) => setTrusted(e.currentTarget.checked)} /> This is my own node</label>
          <p class="small">Only tick this for a node you run yourself. A public node can see your IP address and when you use the wallet, but never your keys or balance.</p>
          {error && <p class="error">{error}</p>}
          <button class="btn" data-testid="node-save" onClick={() => void addNode()}>Add and connect</button>
          <button class="btn quiet" onClick={close}>Cancel</button>
        </Sheet>
      )}
      {sheet === 'bio' && (
        <Sheet onClose={close}>
          <p class="muted small">With biometric unlock on, the key that opens your wallet file is kept in this phone's secure keystore.</p>
          <PinPad title="Enter your PIN" error={error}
            onDone={(p) => void ctl.setBiometric(true, p).then((ok) => { if (ok) { close(); toast('Biometric unlock on'); } else setError('Wrong PIN, or biometrics were cancelled.'); })}
            extra={{ label: 'Cancel', onPress: close }} />
        </Sheet>
      )}
      {sheet === 'keys' && (
        <Sheet onClose={close}>
          {keys ? (
            <>
              <h2>View-only details</h2>
              <div class="notice warn">Anyone with the view key can see payments you receive. They cannot spend.</div>
              <div class="th">Primary address</div>
              <p class="mono selectable">{keys.address}</p>
              <div class="th">Secret view key</div>
              <p class="mono selectable" data-secret="true">{keys.viewKey}</p>
              <button class="btn" onClick={close}>Done</button>
            </>
          ) : (
            <PinPad title="Enter your PIN" error={error}
              onDone={(p) => void ctl.viewKeys(p).then((k) => (k ? setKeys(k) : setError('Wrong PIN.'))).catch((e) => setError(errorText(e)))}
              extra={{ label: 'Cancel', onPress: close }} />
          )}
        </Sheet>
      )}
      {sheet === 'rescan' && (
        <Sheet onClose={close}>
          <h2>Rescan the blockchain?</h2>
          <p class="muted">The wallet reads the chain again from its restore height. This can take a while and uses mobile data. Your funds are not affected.</p>
          <button class="btn" onClick={() => void ctl.rescan().then(() => { close(); toast('Rescan started'); })}>Rescan</button>
          <button class="btn quiet" onClick={close}>Cancel</button>
        </Sheet>
      )}
    </div>
  );
}
