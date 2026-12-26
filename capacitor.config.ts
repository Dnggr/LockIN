import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.lockin.app',
  appName: 'LockIN',
  webDir: 'dist',
  server: { androidScheme: 'https', hostname: 'localhost', errorPath: 'old-webview.html' },
  // What the build and Tailwind need. An older one would show a blank screen: errorPath is shown instead.
  android: { minWebViewVersion: 111 },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
    LocalNotifications: { smallIcon: 'ic_stat_lockin', iconColor: '#6366F1' },
  },
}

export default config
