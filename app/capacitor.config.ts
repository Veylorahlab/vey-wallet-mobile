import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'uk.co.veylorah.wallet',
  appName: 'VEY Wallet',
  webDir: 'dist',
  backgroundColor: '#07191b',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'never',
    webContentsDebuggingEnabled: false,
  },
  server: {
    // Local bundle only. No navigation to remote origins.
    androidScheme: 'https',
    allowNavigation: [],
  },
};

export default config;
