import { defineConfig, devices } from '@playwright/test'

/** Screenshot tour: `npm run tour`. Seeds a realistic account against the emulators and photographs every screen. */
export default defineConfig({
  testDir: 'tests/tour',
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // A machine with its own Chromium (no `playwright install`) points here.
    launchOptions: { executablePath: process.env.PW_CHROMIUM || undefined },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite preview --outDir dist-e2e --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
