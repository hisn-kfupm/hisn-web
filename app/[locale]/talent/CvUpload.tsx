import { Bdi } from '@/components/Bdi'
import { buttonClass } from '@/components/ui/button'
import { Button } from '@/components/ui/Buttons'
import type { Locale } from '@/lib/i18n/locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { cvProblem } from '@/lib/talent/cv'
import { FieldError, hintClass, labelClass, type Ids } from './SectionFields'

/** what is wrong with a chosen file, or null: its type and size, then its first bytes (spec §8.9) */
export async function fileProblem(file: File): Promise<StringKey | null> {
  const early = cvProblem(file)
  if (early) return early
  try {
    return cvProblem(file, new Uint8Array(await file.slice(0, 5).arrayBuffer()))
  } catch {
    return 'talent.error.cv.unreadable' // moved, deleted or changed since it was chosen
  }
}

/**
 * Sends the file straight to storage through its one-time link. Resolves only when the server has accepted it, and
 * rejects on anything else. XMLHttpRequest because fetch can't report upload progress. Never log the link.
 */
export function putCv(url: string, file: File, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    const fail = () => reject(new Error('CV upload failed'))
    request.open('PUT', url)
    request.setRequestHeader('Content-Type', 'application/pdf')
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : fail())
    request.onerror = fail
    request.onabort = fail
    request.ontimeout = fail
    request.send(file)
  })
}

type Props = {
  locale: Locale
  ids: Ids
  /** the chosen file; it is sent only when the form is */
  file: File | null
  /** the person's last submission has a CV, which stays unless a new file is chosen */
  hasCv: boolean
  problem: string | null
  /** a file, or null to take the choice back */
  onChoose: (file: File | null) => void
}

/** The CV question (A-28): one PDF. The one on file is mentioned, never shown (HR-1). */
export function CvUpload({ locale, ids, file, hasCv, problem, onChoose }: Props) {
  const id = ids.control('cv')
  return (
    <div data-question="cv">
      <p id={`${id}-label`} className={labelClass}>
        {t(locale, 'talent.cv.label')}
      </p>
      <p id={ids.hint('cv')} className={hintClass}>
        {t(locale, 'talent.cv.hint')}
      </p>
      {hasCv && <p className="mb-3 border-s-4 border-mint bg-page px-4 py-3 text-small text-deep">{t(locale, 'talent.cv.onFile')}</p>}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {/* the browser's own control speaks the browser's language: it is hidden from sight, and its label is the button */}
        <input
          id={id}
          type="file"
          accept="application/pdf,.pdf"
          required={!hasCv}
          aria-labelledby={`${id}-label ${id}-choose`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={[ids.hint('cv'), problem && ids.error('cv')].filter(Boolean).join(' ')}
          onChange={(event) => {
            const chosen = event.target.files?.[0]
            // cancelling the picker keeps the last choice; emptied, so choosing the same file again counts
            if (chosen) onChoose(chosen)
            event.target.value = ''
          }}
          className="peer sr-only"
        />
        <label id={`${id}-choose`} htmlFor={id} className={buttonClass({ variant: 'secondary', className: 'cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal' })}>
          {t(locale, hasCv ? 'talent.cv.replace' : 'talent.cv.choose')}
        </label>
        {(file || (hasCv && problem)) && (
          <Button variant="ghost" onClick={() => onChoose(null)}>
            {t(locale, 'talent.cv.remove')}
          </Button>
        )}
      </div>
      <p role="status" className="mt-2 text-small break-words text-deep">
        {file && (
          <>
            {t(locale, 'talent.cv.chosen')} <Bdi>{file.name}</Bdi>
          </>
        )}
      </p>
      {problem && <FieldError id={ids.error('cv')}>{problem}</FieldError>}
    </div>
  )
}
