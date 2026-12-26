/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { licensesPlugin } from './scripts/licensesPlugin.ts'
import { offlinePlugin } from './scripts/offlinePlugin.ts'

const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: './',
  resolve: { alias: { re2js: resolve(import.meta.dirname, 'src/stubs/re2js.ts') } },
  // Two pages: the app, and the tiny global quick-capture window (it must not load the app).
  build: { rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), capture: resolve(import.meta.dirname, 'capture.html') } } },
  plugins: [react(), tailwindcss(), licensesPlugin(), offlinePlugin(resolve(import.meta.dirname, 'public'))],
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    // Fixed demo values: tests must pass on a fresh clone and never use the real project in .env.local.
    env: {
      VITE_USE_EMULATOR: 'true',
      VITE_FIREBASE_API_KEY: 'demo-api-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'demo-lockin.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'demo-lockin',
      VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
    },
  },
})
