import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests/pwa',
  timeout: 45_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3211', headless: true },
  webServer: [
    { command: 'node tests/pwa/preview.mjs', url: 'http://127.0.0.1:3211', reuseExistingServer: false, timeout: 15_000 },
    { command: 'node .output/server/index.mjs', url: 'http://127.0.0.1:3212/login', reuseExistingServer: false, timeout: 15_000,
      env: { NITRO_HOST: '127.0.0.1', NITRO_PORT: '3212', NUXT_PUBLIC_SUPABASE_URL: 'https://qa.supabase.co', NUXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only' } },
  ],
  reporter: 'list',
})
