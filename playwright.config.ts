import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

/*
  A-7 (owner decision): only where the specs live, so `playwright test` doesn't pick up the Vitest files in
  tests/unit. D2-16 adds webServer, baseURL and workers to this file.

  The journeys (dev-2 D2-16) run against a production build and local Supabase (`supabase start`,
  `npm run db:reset`, `npm run env:local`). .env.local gives the specs MAIL_CATCHER_URL and the database settings
  that tests/db/helpers.ts reads; a variable already set (CI's run 2 sets SITE_LOCALES=ar,en, run 3 TALENT_FORM_OPEN=true) is kept.
*/
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export default defineConfig({
  testDir: 'tests/e2e',
  // a test.only left in a spec would make both CI runs pass with one test
  forbidOnly: !!process.env.CI,
  // one at a time: the journeys share the seeded events and the mail catcher
  workers: 1,
  // a journey waits for up to three emails
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // the engine of an iPhone's mail apps, for the emails only
    { name: 'webkit', testMatch: 'email-width.spec.ts', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'npm run build && npm start',
    port: 3000,
    // the production build comes first, and takes a few minutes on a CI runner
    timeout: 600_000,
  },
})
