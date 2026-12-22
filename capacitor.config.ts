import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.lockin.app',
  appName: 'LockIN',
  webDir: 'dist',
  server: { androidScheme: 'https', hostname: 'localhost' },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
}

export default config
