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

export default nextConfig;
