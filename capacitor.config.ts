import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.lockin.app',
  appName: 'LockIN',
  webDir: 'dist',
  server: { androidScheme: 'https', hostname: 'localhost' },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
    LocalNotifications: { smallIcon: 'ic_stat_lockin', iconColor: '#6366F1' },
  },
}

export default config
