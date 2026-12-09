import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bhajansankara.app',
  appName: 'Bhajan Sankara',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
  },
};

export default config;
