import * as Sentry from '@sentry/nextjs'
import { sentryPrivacy } from '@/lib/monitoring/scrub'

// Sentry in the edge runtime (A-15). Nothing runs there today; a route that moves there is covered. Loaded by
// instrumentation.ts.
Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, tracesSampleRate: 0.1, ...sentryPrivacy })
