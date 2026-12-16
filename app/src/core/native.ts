// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import { registerPlugin } from '@capacitor/core';
import type { CoreResponse, CoreTransport } from './types';

interface VeyCorePlugin {
  call(options: { request: string }): Promise<{ response: string }>;
  walletDir(): Promise<{ path: string }>;
}

const VeyCore = registerPlugin<VeyCorePlugin>('VeyCore');

/** The wallet library compiled into the app (android/, ios/ plugin "VeyCore"). */
export class NativeTransport implements CoreTransport {
  async call(request: Record<string, unknown>): Promise<CoreResponse> {
    const { response } = await VeyCore.call({ request: JSON.stringify(request) });
    return JSON.parse(response) as CoreResponse;
  }

  async walletDir(): Promise<string> {
    return (await VeyCore.walletDir()).path;
  }
}
