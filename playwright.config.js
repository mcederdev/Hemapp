// Riktiga klick i en riktig webbläsare mot en påhittad databas: `npm run e2e`. Når aldrig den riktiga databasen.
import { defineConfig } from '@playwright/test'

const URL = 'http://localhost:4173'
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 40000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: URL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'sv-SE', timezoneId: 'Europe/Stockholm', serviceWorkers: 'block',
    actionTimeout: 6000, trace: 'on-first-retry', launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}
  },
  webServer: {
    command: 'npx vite build --outDir node_modules/.e2e && npx vite preview --outDir node_modules/.e2e --port 4173 --strictPort',
    url: URL, reuseExistingServer: !process.env.CI, timeout: 120000,
    env: { VITE_SUPABASE_URL: 'https://demo.supabase.co', VITE_SUPABASE_ANON_KEY: 'demo' }
  }
})
