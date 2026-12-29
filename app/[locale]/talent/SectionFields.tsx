import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { Icon } from '@/components/ui/Icon'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'
import { choseOther, isAsked, otherKey, type TalentField, type TalentSection } from '@/lib/talent/fields'

/** what the form holds: text as typed, one code, or several */
export type Values = Record<string, string | string[]>

export const labelClass = 'mb-2 block text-small font-semibold text-deep'
export const hintClass = 'mb-2 text-small text-muted'
const fieldClass =
  'block min-h-12 w-full border-[1.5px] border-field bg-white px-3.5 py-2.5 text-body text-text transition-colors hover:border-teal focus:border-teal aria-[invalid=true]:border-danger'
const choiceClass =
  'flex min-h-12 cursor-pointer items-center gap-3 border-[1.5px] border-field bg-white px-4 py-2 text-body text-deep transition-colors hover:border-teal has-checked:border-teal has-checked:bg-teal-50'

/** a field's own error, beside it: text and an icon, never colour alone */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 text-small font-semibold text-danger">
      <Icon icon={CircleAlert} size={16} className="mt-1 shrink-0" />
      {children}
    </p>
  )
}

/** the ids that tie a control to its hint and its error; focus goes to controlId when the field has a problem */
export type Ids = { control: (key: string) => string; hint: (key: string) => string; error: (key: string) => string }

type Props = {
  locale: Locale
  section: TalentSection
  values: Values
  ids: Ids
  /** a field's problem in the page's language, if it has one */
  problem: (key: string) => string | null
  onChange: (key: string, value: string | string[]) => void
}

/**
 * One section's questions (A-28), in the form's order: a control for each by its kind. Choices are radio buttons or
 * checkboxes in a fieldset, the long lists dropdowns, and "other" opens a text field. A question that depends on another
 * answer (onlyWhen) shows only with it.
 */
export function SectionFields({ locale, section, values, ids, problem, onChange }: Props) {
  /** the attributes every control of one answer shares */
  const about = (key: string, required: boolean, hinted = false) => ({
    name: key,
    required,
    'aria-invalid': problem(key) ? (true as const) : undefined,
    'aria-describedby': [hinted && ids.hint(key), problem(key) && ids.error(key)].filter(Boolean).join(' ') || undefined,
  })
  const error = (key: string) => {
    const text = problem(key)
    return text ? <FieldError id={ids.error(key)}>{text}</FieldError> : null
  }
  const text = (key: string) => {
    const value = values[key]
    return typeof value === 'string' ? value : ''
  }

  const single = (f: TalentField) => {
    const common = { id: ids.control(f.key), ...about(f.key, f.required, !!f.hintKey), value: text(f.key), className: fieldClass }
    const change = (event: { target: { value: string } }) => onChange(f.key, event.target.value)
    switch (f.kind) {
      case 'single':
        return (
          <select {...common} onChange={change}>
            <option value="">{t(locale, 'talent.choose')}</option>
            {f.options!.map((option) => (
              <option key={option.code} value={option.code}>
                {t(locale, option.labelKey)}
              </option>
            ))}
          </select>
        )
      case 'textarea':
        return <textarea {...common} onChange={change} rows={6} dir="auto" className={`${fieldClass} min-h-36`} />
      // a text input, not type="number": Arabic digits are accepted (lib/talent/fields.ts)
      case 'number':
        return <input {...common} onChange={change} type="text" inputMode="decimal" dir="ltr" autoComplete="off" />
      case 'url':
        return <input {...common} onChange={change} type="url" inputMode="url" dir="ltr" autoComplete="off" />
      case 'text':
        return f.key === 'phone' ? <input {...common} onChange={change} type="tel" dir="ltr" autoComplete="tel" /> : <input {...common} onChange={change} type="text" dir="auto" autoComplete="off" />
      // no question uses these yet: write the control together with the first one that does
      case 'multi':
      case 'date':
      case 'scale':
        throw new Error(`talent field ${f.key}: no single control for kind ${f.kind}`)
    }
  }

  const choices = (f: TalentField) => {
    const multi = f.kind === 'multi'
    const chosen = [values[f.key] ?? []].flat().filter(Boolean)
    // focus lands on the chosen radio button, or on the first option
    const target = (!multi && chosen[0]) || f.options![0].code
    const toggle = (code: string) => onChange(f.key, chosen.includes(code) ? chosen.filter((c) => c !== code) : [...chosen, code])
    const other = otherKey(f.key)
    return (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          {f.options!.map((option) => (
            <label key={option.code} className={choiceClass}>
              <input
                {...about(f.key, f.required && !multi, !!f.hintKey)}
                id={option.code === target ? ids.control(f.key) : undefined}
                type={multi ? 'checkbox' : 'radio'}
                value={option.code}
                checked={chosen.includes(option.code)}
                onChange={() => (multi ? toggle(option.code) : onChange(f.key, option.code))}
                className="size-4 shrink-0 accent-teal"
              />
              <span>{t(locale, option.labelKey)}</span>
            </label>
          ))}
        </div>
        {error(f.key)}
        {choseOther(f, chosen) && (
          <div className="mt-4">
            <label htmlFor={ids.control(other)} className={labelClass}>
              {t(locale, 'talent.other.label')}
            </label>
            <input id={ids.control(other)} {...about(other, true)} value={text(other)} onChange={(event) => onChange(other, event.target.value)} type="text" dir="auto" autoComplete="off" className={fieldClass} />
            {error(other)}
          </div>
        )}
      </>
    )
  }

  return section.fields.filter((f) => isAsked(f, values)).map((f) => {
    const name = (
      <>
        {t(locale, f.labelKey)}
        {!f.required && <span className="font-normal text-muted"> ({t(locale, 'talent.optional')})</span>}
      </>
    )
    const hint = f.hintKey && (
      <p id={ids.hint(f.key)} className={hintClass}>
        {t(locale, f.hintKey)}
      </p>
    )
    if (f.kind === 'multi' || (f.kind === 'single' && f.control !== 'dropdown')) {
      return (
        <fieldset key={f.key} data-question={f.key} className="min-w-0">
          <legend className={labelClass}>{name}</legend>
          {hint}
          {choices(f)}
        </fieldset>
      )
    }
    return (
      <div key={f.key} data-question={f.key}>
        <label htmlFor={ids.control(f.key)} className={labelClass}>
          {name}
        </label>
        {hint}
        {single(f)}
        {error(f.key)}
      </div>
    )
  })
}
