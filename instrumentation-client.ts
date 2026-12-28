import * as Sentry from '@sentry/nextjs'
import { sentryPrivacy } from '@/lib/monitoring/scrub'

// Sentry in the browser (A-15). Turbopack ignores sentry.client.config.ts. Without a DSN nothing is sent.
Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, tracesSampleRate: 0.1, ...sentryPrivacy })

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
