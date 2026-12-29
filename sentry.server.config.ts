import * as Sentry from '@sentry/nextjs'
import { sentryPrivacy } from '@/lib/monitoring/scrub'

// Sentry in the Node.js runtime: pages, actions, routes and proxy.ts (A-15). Loaded by instrumentation.ts.
Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, tracesSampleRate: 0.1, ...sentryPrivacy })
