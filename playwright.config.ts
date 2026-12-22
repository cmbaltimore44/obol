import { defineConfig } from '@playwright/test'

const env = { VITE_SUPABASE_URL: 'http://localhost:54399', VITE_SUPABASE_PUBLISHABLE_KEY: 'test' }
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 6,
  timeout: 40_000,
  expect: { timeout: 7_000 },
  use: {
    actionTimeout: 7_000,
    baseURL: 'http://localhost:4199',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    timezoneId: 'Europe/London',
  },
  webServer: [
    { command: 'node e2e/fake-supabase.ts', url: 'http://localhost:54399/health' },
    { command: 'npx vite build --outDir test-results/.app --emptyOutDir && npx vite preview --outDir test-results/.app --port 4199 --strictPort', url: 'http://localhost:4199', env },
  ],
})
