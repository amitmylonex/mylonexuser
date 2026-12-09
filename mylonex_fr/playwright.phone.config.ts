import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/phone', timeout: 45000, expect: { timeout: 10000 }, workers: 1,
  use: { baseURL: 'http://127.0.0.1:5179', channel: 'chrome', headless: true },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5179', url: 'http://127.0.0.1:5179', reuseExistingServer: false,
    env: { VITE_API_URL: 'http://127.0.0.1:5180', VITE_SUPABASE_URL: 'https://phone-test.invalid', VITE_SUPABASE_PUBLISHABLE_KEY: 'fixture-public-key' },
  },
})
