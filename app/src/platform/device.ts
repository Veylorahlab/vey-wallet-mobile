// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

/** Clipboard and share, with web fallbacks for the demo build. */
export const platform = {
  async copy(text: string): Promise<void> {
    if (isNative) {
      const { Clipboard } = await import('@capacitor/clipboard');
      await Clipboard.write({ string: text });
    } else await navigator.clipboard?.writeText(text).catch(() => undefined);
  },
  async paste(): Promise<string> {
    try {
      if (isNative) {
        const { Clipboard } = await import('@capacitor/clipboard');
        return (await Clipboard.read()).value ?? '';
      }
      return (await navigator.clipboard?.readText()) ?? '';
    } catch {
      return '';
    }
  },
  async share(text: string): Promise<void> {
    try {
      if (isNative) {
        const { Share } = await import('@capacitor/share');
        await Share.share({ text });
      } else if (navigator.share) await navigator.share({ text });
      else await this.copy(text);
    } catch {
      // the user closed the share sheet
    }
  },
  /** Reports when the app moves between foreground and background. */
  async onActiveChange(fn: (active: boolean) => void): Promise<void> {
    if (!isNative) return;
    const { App } = await import('@capacitor/app');
    await App.addListener('appStateChange', (s) => fn(s.isActive));
  },
};
