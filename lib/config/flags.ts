import { consentIsFinal } from '@/lib/talent/consent'

export const LIBRARY_REQUIRES_SIGN_IN = process.env.LIBRARY_REQUIRES_SIGN_IN === 'true'

/** HR-8: whatever the setting says, the talent form stays closed until the consent text is final in both languages */
export const TALENT_FORM_OPEN = process.env.TALENT_FORM_OPEN === 'true' && consentIsFinal
