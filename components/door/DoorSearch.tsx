'use client'
import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { Check } from 'lucide-react'
import { markAttended, searchPeople, unmarkAttended, type DoorPerson } from '@/app/door/actions'
import { Bdi } from '@/components/Bdi'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/Buttons'
import { Tag } from '@/components/ui/Tag'
import type { MarkResult, UnmarkResult } from '@/lib/attendance/mark'
import { normalise } from '@/lib/i18n/fold'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

/** the most door_search answers with */
const MOST = 20

/** what each answer says, and what it means for the person's row: attended or not, 'gone' from the list, or as it was */
const ANSWER: Record<MarkResult | UnmarkResult, { key: Parameters<typeof t>[1]; ok: boolean; now: boolean | 'gone' | null }> = {
  marked: { key: 'admin.registrations.result.marked', ok: true, now: true },
  already: { key: 'admin.registrations.result.already', ok: true, now: true },
  unmarked: { key: 'admin.registrations.result.unmarked', ok: true, now: false },
  not_marked: { key: 'admin.registrations.result.notMarked', ok: true, now: false },
  not_registered: { key: 'admin.registrations.result.notRegistered', ok: false, now: 'gone' },
  not_found: { key: 'admin.registrations.result.notFound', ok: false, now: 'gone' },
  not_open: { key: 'admin.registrations.result.notOpen', ok: false, now: null },
  own: { key: 'admin.registrations.result.own', ok: false, now: null },
}

/**
 * The door team's search (spec §7.13): a name, the registered people who have it, and the attendance mark with its undo.
 * Nobody is listed before a search, and names are all there is. The server decides every mark.
 */
export function DoorSearch({ eventId }: { eventId: number }) {
  const id = useId()
  const [name, setName] = useState('')
  const [people, setPeople] = useState<DoorPerson[] | null>(null)
  const [undoing, setUndoing] = useState<DoorPerson | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  /** set the moment a request starts, so a second tap before the re-render sends nothing */
  const busy = useRef(false)

  function run(action: () => Promise<void>, failed: string) {
    if (busy.current) return
    busy.current = true
    setMessage(null)
    startTransition(async () => {
      try {
        await action()
      } catch (error) {
        // signed out, or no longer in the team: Next's redirect goes on
        unstable_rethrow(error)
        setMessage({ ok: false, text: failed })
      } finally {
        busy.current = false
        setUndoing(null)
      }
    })
  }

  const search = (event: FormEvent) => {
    event.preventDefault()
    if (normalise(name).length < 2) {
      setPeople(null)
      setMessage({ ok: false, text: t('ar', 'admin.door.search.short') })
      return
    }
    run(async () => {
      const found = await searchPeople(eventId, name)
      setPeople(found)
      if (found.length === 0) setMessage({ ok: false, text: t('ar', 'admin.registrations.noMatch') })
      if (found.length >= MOST) setMessage({ ok: true, text: t('ar', 'admin.door.search.more', { n: fmtNum(MOST, 'ar') }) })
    }, t('ar', 'admin.door.search.failed'))
  }

  const change = (person: DoorPerson, action: (id: number) => Promise<{ result: MarkResult | UnmarkResult }>) =>
    run(async () => {
      const { key, ok, now } = ANSWER[(await action(person.id)).result]
      setMessage({ ok, text: t('ar', key) })
      if (now === null) return
      setPeople((all) => all && all.flatMap((p) => (p.id !== person.id ? [p] : now === 'gone' ? [] : [{ ...p, attended: now }])))
    }, t('ar', 'admin.registrations.result.failed'))

  return (
    <section className="mt-8 max-w-2xl">
      <form onSubmit={search} role="search">
        <label htmlFor={`${id}-name`} className="mb-2 block text-small font-semibold text-deep">
          {t('ar', 'admin.door.search.label')}
        </label>
        <div className="flex flex-wrap gap-3">
          <input
            id={`${id}-name`}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            dir="auto"
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-describedby={`${id}-hint`}
            className="block min-h-12 min-w-0 flex-1 basis-56 border-[1.5px] border-field bg-white px-4 py-2.5 text-body text-text"
          />
          <Button type="submit" disabled={pending}>
            {t('ar', 'admin.door.search.submit')}
          </Button>
        </div>
        <p id={`${id}-hint`} className="mt-2 text-small text-muted">
          {t('ar', 'admin.door.search.hint')}
        </p>
      </form>
      <p role="status" className={message ? `mt-4 text-small font-semibold ${message.ok ? 'text-success' : 'text-danger'}` : 'sr-only'}>
        {message?.text}
      </p>
      {people && people.length > 0 && (
        <ul className="mt-4 divide-y divide-line border border-line bg-white">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1 basis-40 font-semibold break-words text-deep">
                <Bdi>{person.name}</Bdi>
              </span>
              {person.attended ? (
                <>
                  <Tag tone="ok" icon={Check}>
                    {t('ar', 'admin.door.attended')}
                  </Tag>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setUndoing(person)} aria-label={t('ar', 'admin.registrations.undoFor', { name: person.name })}>
                    {t('ar', 'admin.registrations.undo')}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => change(person, markAttended)} aria-label={t('ar', 'admin.registrations.markFor', { name: person.name })}>
                  {t('ar', 'admin.registrations.mark')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={undoing !== null}
        title={t('ar', 'admin.registrations.undoTitle', { name: undoing?.name ?? '' })}
        body={t('ar', 'admin.registrations.undoBody')}
        confirmLabel={t('ar', 'admin.registrations.undoYes')}
        cancelLabel={t('ar', 'admin.registrations.undoKeep')}
        onConfirm={() => undoing && change(undoing, unmarkAttended)}
        onCancel={() => setUndoing(null)}
        busy={pending}
      />
    </section>
  )
}
