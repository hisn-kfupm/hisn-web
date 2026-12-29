import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Fragment } from 'react'
import type { Metadata } from 'next'
import { Bdi } from '@/components/Bdi'
import { PageHead } from '@/components/brand/PageHead'
import { CreditsList } from '@/components/credits/CreditsList'
import { CONTACT_EMAIL } from '@/lib/config/contact'
import { TALENT_RETENTION_MONTHS } from '@/lib/config/retention'
import { parseCredits } from '@/lib/data/credits'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { fmtNum } from '@/lib/i18n/number'
import { alternatesFor } from '@/lib/i18n/alternates'
import { localeOf } from '@/lib/i18n/page-locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { PRIVACY_SECTIONS, privacyArabic, type PrivacyBlock, type PrivacySection } from '@/lib/privacy/text'

/*
  /privacy (dev-1 D1-6, A-30; spec §7.10). The binding Arabic text is content/privacy/v1.ar.md. The English translation
  isn't written yet, so /en (hidden at launch) still says that each section is being prepared. The retention sentence
  follows TALENT_RETENTION_MONTHS (two years; null would mean undecided).
*/

/*
  The stand-in photos' credits, the page's last section while the photos are in use (CC BY and CC BY-SA ask for the credit
  to stay with the site). They are not part of the policy, so the contents menu leaves them out. Remove them once every
  photo is Hisn's own. Read once, when the module loads. The path is spelled out (it is CREDITS_FILE in lib/data/credits)
  so the file tracer includes only this file, not the whole project.
*/
const credits = parseCredits(readFileSync(join(process.cwd(), 'public', 'images', 'stand-in', 'CREDITS.md'), 'utf8'))

type Params = Promise<{ locale: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = await localeOf(params)
  return { title: t(locale, 'privacy.title'), alternates: alternatesFor('/privacy', locale) }
}

export default async function PrivacyPage({ params }: { params: Params }) {
  const locale = await localeOf(params)
  return (
    <>
      <PageHead locale={locale} crumbs={[{ href: localePath(locale, '/'), label: t(locale, 'crumbs.home') }, { label: t(locale, 'privacy.title') }]} kicker={t(locale, 'privacy.kicker')} title={t(locale, 'privacy.title')}>
        <p className="mt-5 max-w-[36em] text-body text-on-dark">{t(locale, 'privacy.intro')}</p>
      </PageHead>

      <div className="bg-page py-14 lg:py-20">
        <div className="wrap grid gap-10 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <nav aria-label={t(locale, 'privacy.index')} className="lg:sticky lg:top-[calc(var(--header-h)+2rem)] lg:self-start">
            <p className="text-label text-muted">{t(locale, 'privacy.index')}</p>
            <ol className="m-0 mt-4 list-none border-s-2 border-line p-0">
              {PRIVACY_SECTIONS.map((s) => (
                <li key={s}>
                  <a href={`#privacy-${s}`} className="-ms-0.5 block border-s-2 border-transparent py-2 ps-4 text-deep no-underline hover:border-teal hover:text-teal">
                    {t(locale, `privacy.${s}.title` as StringKey)}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <article className="max-w-[44em]">
            {PRIVACY_SECTIONS.map((s) => (
              <section key={s} id={`privacy-${s}`} aria-labelledby={`privacy-${s}-title`} className="scroll-mt-[calc(var(--header-h)+1.5rem)] border-t border-line py-8 first:border-t-0 first:pt-0">
                <h2 id={`privacy-${s}-title`} className="text-h2 text-deep">
                  {t(locale, `privacy.${s}.title` as StringKey)}
                </h2>
                <div className="mt-4 text-[1.0625rem] leading-[1.9]">
                  <SectionBody section={s} locale={locale} />
                </div>
              </section>
            ))}
            {/* proxy.ts sends the old /credits page here */}
            <section id="privacy-credits" aria-labelledby="privacy-credits-title" className="scroll-mt-[calc(var(--header-h)+1.5rem)] border-t border-line pt-8">
              <h2 id="privacy-credits-title" className="text-h3 text-deep">
                {t(locale, 'credits.title')}
              </h2>
              <p className="mt-2 mb-4 text-small text-muted">{t(locale, 'credits.intro')}</p>
              <CreditsList locale={locale} credits={credits} />
            </section>
          </article>
        </div>
      </div>
    </>
  )
}

function SectionBody({ section, locale }: { section: PrivacySection; locale: Locale }) {
  const text = locale === 'ar' ? <Blocks blocks={privacyArabic[section]} /> : null
  if (section === 'retention') {
    return (
      <>
        <p>{TALENT_RETENTION_MONTHS === null ? t(locale, 'privacy.retention.unset') : t(locale, 'privacy.retention.set', { months: fmtNum(TALENT_RETENTION_MONTHS, locale) })}</p>
        {text}
      </>
    )
  }
  if (section === 'contact') {
    return (
      <>
        {text}
        <p className="mt-4 first:mt-0">
          {t(locale, 'privacy.contact.body')}{' '}
          <ContactLink />
        </p>
      </>
    )
  }
  return text ?? <p className="text-muted">{t(locale, 'privacy.pending')}</p>
}

function Blocks({ blocks }: { blocks: PrivacyBlock[] }) {
  return blocks.map((block, i) => {
    if (block.kind === 'heading') {
      return (
        <h3 key={i} className="mt-8 text-h3 text-deep first:mt-0">
          {block.text}
        </h3>
      )
    }
    if (block.kind === 'list') {
      return (
        <ul key={i} className="mt-4 list-disc space-y-2 ps-6 first:mt-0">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )
    }
    return (
      <p key={i} className="mt-4 first:mt-0">
        {withContact(block.text)}
      </p>
    )
  })
}

function ContactLink() {
  return (
    <Bdi lang="en">
      <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-teal">
        {CONTACT_EMAIL}
      </a>
    </Bdi>
  )
}

/** a paragraph with the contact address, wherever it names it, as an isolated link */
function withContact(text: string) {
  return text.split(CONTACT_EMAIL).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <ContactLink />}
      {part}
    </Fragment>
  ))
}
