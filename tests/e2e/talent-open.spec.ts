import { test } from '@playwright/test'

/*
  Run 2 of the e2e job (dev-2 D2-16): TALENT_FORM_OPEN=true with the final consent fixtures copied in (A-7). On /ar,
  a new person with a non-university address (e2e-<time>@gmail.test, so there is no email-domain gate) signs in,
  completes the profile, fills every field in talentFields, ticks consent and submits → the success screen shows the
  English name typed → /ar/account shows t('ar', 'talent.status.submitted', …).

  Marked fixme until the form exists: the talent form is dev-1's D1-17, on A-11 (talentFields, the consent files and
  TALENT_FORM_OPEN). Today /talent renders no form in either state. Whoever merges D1-17 replaces this with the journey.
*/

test.fixme('join the talent base with a non-university address', { tag: '@talent-open' }, async () => {})
