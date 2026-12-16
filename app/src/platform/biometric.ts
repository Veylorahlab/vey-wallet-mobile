// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

export interface Biometric {
  available(): Promise<boolean>;
  /** Resolves true when the user was verified, false when cancelled or failed. */
  verify(reason: string): Promise<boolean>;
}

export const noBiometric: Biometric = {
  available: async () => false,
  verify: async () => false,
};

export async function nativeBiometric(): Promise<Biometric> {
  const { BiometricAuth } = await import('@aparajita/capacitor-biometric-auth');
  return {
    async available() {
      try {
        return (await BiometricAuth.checkBiometry()).isAvailable;
      } catch {
        return false;
      }
    },
    async verify(reason: string) {
      try {
        await BiometricAuth.authenticate({
          reason,
          cancelTitle: 'Use PIN',
          allowDeviceCredential: false,
          androidTitle: 'Unlock VEY Wallet',
          androidConfirmationRequired: false,
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
