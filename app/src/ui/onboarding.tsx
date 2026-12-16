// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Controller } from '../core/controller';
import { pinProblem } from '../lib/pin';
import { errorText, PinPad } from './common';

type Mode = 'create' | 'restore' | 'viewonly';
type Step = 'choose' | 'pin' | 'pin2' | 'form' | 'working';

export function Welcome({ ctl }: { ctl: Controller }) {
  const [mode, setMode] = useState<Mode>('create');
  const [step, setStep] = useState<Step>('choose');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [seed, setSeed] = useState('');
  const [address, setAddress] = useState('');
  const [viewKey, setViewKey] = useState('');
  const [height, setHeight] = useState('');

  const start = (m: Mode) => {
    setMode(m);
    setError('');
    setStep('pin');
  };

  const finish = async (thePin: string) => {
    setStep('working');
    try {
      const h = height.trim() === '' ? 0 : Number(height);
      if (!Number.isInteger(h) || h < 0) throw new Error('Restore height must be a whole number.');
      if (mode === 'create') await ctl.createWallet(thePin);
      else if (mode === 'restore') await ctl.restoreWallet(thePin, seed, h);
      else await ctl.restoreViewOnly(thePin, address, viewKey, h);
      await ctl.enter();
    } catch (e) {
      setError(errorText(e));
      setStep(mode === 'create' ? 'choose' : 'form');
    }
  };

  if (step === 'choose')
    return (
      <div class="content">
        <div class="hero">
          <img class="logo" src="./mark.png" alt="Veylorah" />
          <div class="eyebrow">Veylorah · VEY</div>
          <h1>
            Your keys.<br />
            <span>Your wallet.</span>
          </h1>
          <p class="muted">
            A private wallet for Veylorah. Your keys are created on this device and never leave it.
          </p>
          {error && <p class="error">{error}</p>}
          <button class="btn" onClick={() => start('create')}>Create a new wallet</button>
          <button class="btn ghost" onClick={() => start('restore')}>Restore from recovery phrase</button>
          <button class="btn quiet" onClick={() => start('viewonly')}>Add a view-only wallet</button>
        </div>
      </div>
    );

  if (step === 'pin')
    return (
      <div class="content">
        <PinPad
          title="Choose a PIN"
          hint="6 to 12 digits. You will need it every time you open the wallet."
          error={error}
          onDone={(p) => {
            const problem = pinProblem(p);
            if (problem) return setError(problem);
            setError('');
            setPin(p);
            setStep('pin2');
          }}
          extra={{ label: 'Back', onPress: () => setStep('choose') }}
        />
      </div>
    );

  if (step === 'pin2')
    return (
      <div class="content">
        <PinPad
          title="Repeat your PIN"
          error={error}
          onDone={(p) => {
            if (p !== pin) {
              setError('The PINs do not match. Start again.');
              setStep('pin');
              return;
            }
            setError('');
            if (mode === 'create') void finish(p);
            else setStep('form');
          }}
          extra={{ label: 'Back', onPress: () => setStep('pin') }}
        />
      </div>
    );

  if (step === 'working')
    return (
      <div class="content">
        <div class="hero center">
          <div class="eyebrow">One moment</div>
          <h2>{mode === 'create' ? 'Creating your wallet' : 'Restoring your wallet'}</h2>
        </div>
      </div>
    );

  return (
    <div class="content">
      <div class="eyebrow">{mode === 'restore' ? 'Restore' : 'View-only'}</div>
      {mode === 'restore' ? (
        <>
          <h2>Enter your recovery phrase</h2>
          <p class="muted small">25 words, separated by spaces. Type it yourself; do not paste it from a note or a photo app.</p>
          <label for="seed">Recovery phrase</label>
          <textarea id="seed" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck={false}
            value={seed} onInput={(e) => setSeed(e.currentTarget.value)} />
        </>
      ) : (
        <>
          <h2>Add a view-only wallet</h2>
          <p class="muted small">Shows incoming payments for a wallet without being able to spend from it.</p>
          <label for="addr">Primary address</label>
          <textarea id="addr" autocapitalize="none" autocomplete="off" spellcheck={false}
            value={address} onInput={(e) => setAddress(e.currentTarget.value)} />
          <label for="vk">Secret view key</label>
          <input id="vk" autocapitalize="none" autocomplete="off" spellcheck={false}
            value={viewKey} onInput={(e) => setViewKey(e.currentTarget.value)} />
        </>
      )}
      <label for="rh">Restore height (optional)</label>
      <input id="rh" inputMode="numeric" placeholder="0 scans the whole chain" value={height}
        onInput={(e) => setHeight(e.currentTarget.value)} />
      <p class="small">The block height when the wallet was first used. Leave empty if you do not know.</p>
      {error && <p class="error">{error}</p>}
      <button class="btn" disabled={mode === 'restore' ? seed.trim().split(/\s+/).length < 25 : !address.trim() || !viewKey.trim()}
        onClick={() => void finish(pin)}>
        Restore wallet
      </button>
      <button class="btn quiet" onClick={() => setStep('choose')}>Cancel</button>
    </div>
  );
}

/** Shown after creation until the user proves they wrote the phrase down. Then never again. */
export function SeedBackup({ ctl, seed }: { ctl: Controller; seed: string }) {
  const words = useMemo(() => seed.split(' '), [seed]);
  const [step, setStep] = useState<'warn' | 'show' | 'check'>('warn');
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const picks = useMemo(() => {
    const idx = new Set<number>();
    const rnd = crypto.getRandomValues(new Uint32Array(16));
    for (let i = 0; idx.size < 3 && i < rnd.length; i++) idx.add(rnd[i] % words.length);
    return Array.from(idx).sort((a, b) => a - b);
  }, [words]);

  if (step === 'warn')
    return (
      <div class="content">
        <div class="eyebrow">Backup</div>
        <h2>Write down your recovery phrase</h2>
        <div class="notice warn">
          The next screen shows 25 words. They are the only way to recover your VEY if this phone is lost,
          broken or reset.
        </div>
        <ul class="muted">
          <li>Write them on paper, in order. Keep the paper somewhere safe.</li>
          <li>Do not take a screenshot or store them in a cloud or notes app.</li>
          <li>Anyone who sees these words can take your funds. Nobody from Veylorah will ever ask for them.</li>
          <li>The app shows them only now. After you confirm, they cannot be shown again.</li>
        </ul>
        <button class="btn" onClick={() => setStep('show')}>I am ready to write them down</button>
      </div>
    );

  if (step === 'show')
    return (
      <div class="content">
        <div class="eyebrow">Recovery phrase</div>
        <h2>Write these 25 words down</h2>
        <div class="seedgrid" data-secret="true">
          {words.map((w, i) => (
            <div key={i}><b>{i + 1}</b>{w}</div>
          ))}
        </div>
        <button class="btn" onClick={() => setStep('check')}>I have written them down</button>
      </div>
    );

  const check = async () => {
    for (const i of picks)
      if ((answers[i] ?? '').trim().toLowerCase() !== words[i]) {
        setError('That does not match. Check your written copy.');
        return;
      }
    await ctl.confirmSeedBackup();
  };

  return (
    <div class="content">
      <div class="eyebrow">Check</div>
      <h2>Confirm your backup</h2>
      <p class="muted small">Type the words with these numbers from your written copy.</p>
      {picks.map((i) => (
        <div key={i}>
          <label for={`w${i}`}>Word {i + 1}</label>
          <input id={`w${i}`} autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck={false}
            value={answers[i] ?? ''} onInput={(e) => setAnswers({ ...answers, [i]: e.currentTarget.value })} />
        </div>
      ))}
      {error && <p class="error">{error}</p>}
      <button class="btn" onClick={() => void check()}>Confirm backup</button>
      <button class="btn quiet" onClick={() => { setError(''); setStep('show'); }}>Show the words again</button>
    </div>
  );
}

export function Lock({ ctl }: { ctl: Controller }) {
  const snap = ctl.get();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(ctl.lockRemainingMs());

  useEffect(() => {
    const t = setInterval(() => setRemaining(ctl.lockRemainingMs()), 500);
    return () => clearInterval(t);
  }, [ctl, snap.lock]);

  const bio = async () => {
    setBusy(true);
    try {
      await ctl.unlockWithBiometric();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (snap.biometricEnabled) void bio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (pin: string) => {
    setBusy(true);
    setError('');
    try {
      if (!(await ctl.unlockWithPin(pin))) setError('Wrong PIN.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const wait = remaining > 0 ? `Too many wrong attempts. Try again in ${Math.ceil(remaining / 1000)} s.` : '';

  return (
    <div class="content">
      <div class="center">
        <img class="logo" src="./mark.png" alt="Veylorah" width="84" height="84" />
      </div>
      <PinPad
        title="Enter your PIN"
        error={wait || error}
        disabled={busy || remaining > 0}
        onDone={(p) => void submit(p)}
        extra={snap.biometricEnabled ? { label: 'Biometrics', onPress: () => void bio() } : undefined}
      />
    </div>
  );
}
