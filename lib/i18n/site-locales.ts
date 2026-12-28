import { DEFAULT_LOCALE, LOCALES, type Locale } from './locale'

/*
  The languages the site shows, from SITE_LOCALES: "ar" (the default: Hisn launches in Arabic) or "ar,en". LOCALES
  stays the list of languages the code knows, and what the database holds. While English is hidden, proxy.ts sends
  /en to /ar, and the language switcher, hreflang, sign-in, emails and check:content follow siteLocales().

  next.config.ts builds the value into the code, client components included, so a change needs a new build.
  Read the variable as `process.env.SITE_LOCALES`, written out in full: that text is what the build replaces.
*/

/** Arabic, and every other language SITE_LOCALES names. A name the site doesn't know is ignored. */
export function siteLocales(): Locale[] {
  const named = (process.env.SITE_LOCALES ?? '').split(',').map((name) => name.trim())
  return LOCALES.filter((locale) => locale === DEFAULT_LOCALE || named.includes(locale))
}

/** a language from outside (an address, a form, a database row) if the site shows it, otherwise Arabic */
export function siteLocale(x: unknown): Locale {
  return siteLocales().find((locale) => locale === x) ?? DEFAULT_LOCALE
}
