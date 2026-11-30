import { existsSync } from 'node:fs'
import { vi } from 'vitest'

/*
  Server code under test reads its settings through serverEnv() (lib/env.ts), and Vitest doesn't load
  .env.local. Load it when present: `npm run env:local` writes it, locally and in CI's db job.
  Variables already set in the environment win.
*/
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

/*
  The server code under test imports 'server-only', which throws outside React's server build. Every database test
  runs server code, so it is stubbed here for all of them (some files also stub it themselves).
*/
vi.mock('server-only', () => ({}))
