import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Paths without /ar or /en are redirected to Arabic by proxy.ts (dev-2 D2-4), not here.
const nextConfig: NextConfig = {
  /* config options here */
  // the languages the site shows (lib/i18n/site-locales.ts), built in so client components see it too
  env: { SITE_LOCALES: process.env.SITE_LOCALES || "ar" },
  cacheComponents: true,
  partialPrefetching: true,
  // lib/talent/consent.ts and lib/privacy/text.ts read these on the server, so they must be deployed with the routes that use them
  outputFileTracingIncludes: { "/**": ["./content/talent-consent/*.md", "./content/privacy/*.md"] },
  // app/global-not-found.tsx: the 404 page for addresses that match no route, now that the root
  // layout sits under app/[locale] (Next docs: not-found, "global-not-found.js")
  experimental: { globalNotFound: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Sentry (A-15). With SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT set (only by main.yml's production build), the
// build uploads its source maps and then deletes the browser's; without them it makes none, so no visitor can download
// them.
export default withSentryConfig(nextConfig, {
  // a failed upload shows in the build log; without a token there is nothing to say
  silent: !process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
});
