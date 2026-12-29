'use client'
import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { addVolunteer, removeVolunteer } from '@/app/admin/door-team/actions'
import { Bdi } from '@/components/Bdi'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/Buttons'
import { t, type StringKey } from '@/lib/i18n/t'

export type Volunteer = { id: string; name: string; email: string }
type Result = Awaited<ReturnType<typeof addVolunteer>>['result'] | Awaited<ReturnType<typeof removeVolunteer>>['result']

const ANSWER: Record<Result, { ok: boolean; key: StringKey }> = {
  added: { ok: true, key: 'admin.doorTeam.result.added' },
  already: { ok: true, key: 'admin.doorTeam.result.already' },
  removed: { ok: true, key: 'admin.doorTeam.result.removed' },
  // someone else removed them first
  not_found: { ok: true, key: 'admin.doorTeam.result.removed' },
  no_account: { ok: false, key: 'admin.doorTeam.result.no_account' },
  invalid: { ok: false, key: 'admin.doorTeam.result.invalid' },
}

/** Adding a volunteer by email, the team, and removing one, which asks first (spec §7.13). The list is read again after each answer. */
export function DoorTeam({ volunteers }: { volunteers: Volunteer[] }) {
  const id = useId()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [removing, setRemoving] = useState<Volunteer | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; key: StringKey } | null>(null)
  const [pending, startTransition] = useTransition()
  /** set the moment a request starts, so a second tap before the re-render sends nothing */
  const busy = useRef(false)

  function run(action: () => Promise<{ result: Result }>) {
    if (busy.current) return
    busy.current = true
    setMessage(null)
    startTransition(async () => {
      try {
        const { result } = await action()
        setMessage(ANSWER[result])
        if (result === 'added') setEmail('')
        router.refresh()
      } catch (error) {
        unstable_rethrow(error)
        setMessage({ ok: false, key: 'admin.registrations.result.failed' })
      } finally {
        busy.current = false
        setRemoving(null)
      }
    })
  }

  const add = (event: FormEvent) => {
    event.preventDefault()
    run(() => addVolunteer(email))
  }

  return (
    <section className="mt-8 max-w-2xl">
      <form onSubmit={add} noValidate>
        <label htmlFor={`${id}-email`} className="mb-2 block text-small font-semibold text-deep">
          {t('ar', 'admin.doorTeam.email')}
        </label>
        <div className="flex flex-wrap gap-3">
          <input
            id={`${id}-email`}
            type="email"
            dir="ltr"
            autoComplete="off"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-describedby={`${id}-hint`}
            className="block min-h-12 min-w-0 flex-1 basis-56 border-[1.5px] border-field bg-white px-4 py-2.5 text-body text-text"
          />
          <Button type="submit" disabled={pending}>
            {t('ar', 'admin.doorTeam.add')}
          </Button>
        </div>
        <p id={`${id}-hint`} className="mt-2 text-small text-muted">
          {t('ar', 'admin.doorTeam.emailHint')}
        </p>
      </form>
      <p role="status" className={message ? `mt-4 text-small font-semibold ${message.ok ? 'text-success' : 'text-danger'}` : 'sr-only'}>
        {message && t('ar', message.key)}
      </p>
      {volunteers.length === 0 ? (
        <p className="mt-6 border border-line bg-white px-4 py-6 text-muted">{t('ar', 'admin.doorTeam.none')}</p>
      ) : (
        <ul className="mt-6 divide-y divide-line border border-line bg-white">
          {volunteers.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1 basis-56">
                <span className="block font-semibold break-words text-deep">
                  <Bdi>{person.name}</Bdi>
                </span>
                <span className="block text-small break-all text-muted">
                  <Bdi lang="en">{person.email}</Bdi>
                </span>
              </span>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRemoving(person)} aria-label={t('ar', 'admin.doorTeam.removeFor', { name: person.name })}>
                {t('ar', 'admin.doorTeam.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('ar', 'admin.doorTeam.removeTitle', { name: removing?.name ?? '' })}
        body={t('ar', 'admin.doorTeam.removeBody')}
        confirmLabel={t('ar', 'admin.doorTeam.removeYes')}
        cancelLabel={t('ar', 'admin.doorTeam.keep')}
        onConfirm={() => removing && run(() => removeVolunteer(removing.id))}
        onCancel={() => setRemoving(null)}
        busy={pending}
      />
    </section>
  )
}
