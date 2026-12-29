'use client'
import { useId, useState, useTransition } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { Ban, Check, CircleAlert, CircleCheck, Clock } from 'lucide-react'
import { markAttended, unmarkAttended } from '@/app/admin/attendance-actions'
import { Bdi } from '@/components/Bdi'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { Tag } from '@/components/ui/Tag'
import type { AttendedVia, EventRegistration, RegistrationStatus } from '@/lib/admin/registrations'
import { normalise } from '@/lib/i18n/fold'
import { fmtNum } from '@/lib/i18n/number'
import { t, type StringKey } from '@/lib/i18n/t'

type Props = {
  /** in the order to show (readRegistrations) */
  rows: EventRegistration[]
  /** whether marking is open for this event (attendanceOpen) */
  canMark: boolean
}

const COLUMNS: StringKey[] = [
  'admin.export.col.name',
  'admin.export.col.email',
  'admin.export.col.major',
  'admin.export.col.level',
  'admin.export.col.gender',
  'admin.export.col.status',
  'admin.export.col.registeredAt',
  'admin.export.col.waitlistPosition',
  'admin.registrations.col.attendance',
]

const STATUS: Record<RegistrationStatus, { key: StringKey; tone: 'ok' | 'warning' | 'muted'; icon: typeof Check }> = {
  registered: { key: 'admin.export.status.registered', tone: 'ok', icon: Check },
  waitlisted: { key: 'admin.export.status.waitlisted', tone: 'warning', icon: Clock },
  cancelled: { key: 'admin.export.status.cancelled', tone: 'muted', icon: Ban },
}

const VIA: Record<AttendedVia, StringKey> = {
  door: 'admin.registrations.via.door',
  online: 'admin.registrations.via.online',
  manual: 'admin.registrations.via.manual',
}

type Answer = Awaited<ReturnType<typeof markAttended>>['result'] | Awaited<ReturnType<typeof unmarkAttended>>['result']

const ANSWER: Record<Answer, { ok: boolean; key: StringKey }> = {
  marked: { ok: true, key: 'admin.registrations.result.marked' },
  unmarked: { ok: true, key: 'admin.registrations.result.unmarked' },
  already: { ok: true, key: 'admin.registrations.result.already' },
  not_marked: { ok: true, key: 'admin.registrations.result.notMarked' },
  not_registered: { ok: false, key: 'admin.registrations.result.notRegistered' },
  not_open: { ok: false, key: 'admin.registrations.result.notOpen' },
  // only a volunteer gets it
  own: { ok: false, key: 'admin.registrations.result.own' },
  not_found: { ok: false, key: 'admin.registrations.result.notFound' },
}
const FAILED = { ok: false, key: 'admin.registrations.result.failed' } as const

const cell = 'px-4 py-3 align-middle'
const short = `${cell} whitespace-nowrap`
/** the name stays in view while the table scrolls sideways, so the button is never pressed for the wrong person */
const pinned = 'sticky start-0 z-10 min-w-32 border-e border-line'

/**
 * One event's registrations with the attendance mark (A-23; spec §7.12). The mark button shows only
 * for registered people while marking is open; undo asks first and shows on any mark, however it was
 * made. The server decides: after every answer the page is read again, so the list shows what is saved.
 */
export function RegistrationsTable({ rows, canMark }: Props) {
  const id = useId()
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [undoing, setUndoing] = useState<EventRegistration | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; key: StringKey } | null>(null)
  const [pending, startTransition] = useTransition()

  function run(action: () => Promise<{ result: Answer }>) {
    setMessage(null)
    startTransition(async () => {
      let next: { ok: boolean; key: StringKey } = FAILED
      let answered = false
      try {
        next = ANSWER[(await action()).result]
        answered = true
      } catch (error) {
        unstable_rethrow(error)
      }
      // a new transition: updates after an await are outside the first one, and this way the buttons
      // stay disabled until the fresh rows are on the page
      startTransition(() => {
        setMessage(next)
        setUndoing(null)
        if (answered) router.refresh()
      })
    })
  }

  const registered = rows.filter((r) => r.status === 'registered')
  const attended = registered.filter((r) => r.attended)
  const q = normalise(query)
  const shown = q ? rows.filter((r) => normalise(r.name).includes(q) || r.email.toLowerCase().includes(q)) : rows

  return (
    <section aria-labelledby={`${id}-count`} className="mt-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p id={`${id}-count`} className="text-h3 text-deep">
            {t('ar', 'admin.registrations.attended', { n: fmtNum(attended.length, 'ar'), total: fmtNum(registered.length, 'ar') })}
          </p>
          {!canMark && <p className="mt-1 text-small text-muted">{t('ar', 'admin.registrations.notOpen')}</p>}
        </div>
        {rows.length > 0 && (
          <div className="w-full sm:w-80">
            <label htmlFor={`${id}-search`} className="mb-2 block text-small font-semibold text-deep">
              {t('ar', 'admin.registrations.search')}
            </label>
            <input
              id={`${id}-search`}
              type="search"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="block min-h-12 w-full border-[1.5px] border-field bg-white px-4 py-2.5 text-body text-text"
            />
          </div>
        )}
      </div>
      <div aria-live="polite">
        {message && (
          <p className={`mb-4 flex items-start gap-1.5 text-small font-semibold ${message.ok ? 'text-success' : 'text-danger'}`}>
            <Icon icon={message.ok ? CircleCheck : CircleAlert} size={18} className="mt-0.5 shrink-0" />
            {t('ar', message.key)}
          </p>
        )}
        {shown.length === 0 && (
          <p className="border border-line bg-white px-4 py-6 text-muted">
            {t('ar', rows.length === 0 ? 'admin.registrations.none' : 'admin.registrations.noMatch')}
          </p>
        )}
      </div>
      {shown.length > 0 && (
        // as on the events list: the table scrolls sideways, by keyboard too
        <div role="region" aria-labelledby={`${id}-count`} tabIndex={0} className="relative overflow-x-auto border border-line bg-white">
          <table aria-labelledby={`${id}-count`} className="w-full min-w-[80rem] border-collapse text-start text-small">
            <thead className="bg-box text-label whitespace-nowrap text-muted">
              <tr>
                {COLUMNS.map((key, i) => (
                  <th key={key} scope="col" className={`${cell} text-start ${i === 0 ? `${pinned} bg-box` : ''}`}>
                    {t('ar', key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  canMark={canMark}
                  pending={pending}
                  onMark={() => run(() => markAttended(row.id))}
                  onUndo={() => setUndoing(row)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={undoing !== null}
        title={t('ar', 'admin.registrations.undoTitle', { name: undoing?.name ?? '' })}
        body={t('ar', 'admin.registrations.undoBody')}
        confirmLabel={t('ar', 'admin.registrations.undoYes')}
        cancelLabel={t('ar', 'admin.registrations.undoKeep')}
        onConfirm={() => undoing && run(() => unmarkAttended(undoing.id))}
        onCancel={() => setUndoing(null)}
        busy={pending}
      />
    </section>
  )
}

type RowProps = { row: EventRegistration; canMark: boolean; pending: boolean; onMark: () => void; onUndo: () => void }

function Row({ row, canMark, pending, onMark, onUndo }: RowProps) {
  const look = STATUS[row.status]
  return (
    <tr className="border-t border-line">
      <th scope="row" className={`${cell} ${pinned} bg-white text-start text-body font-semibold text-deep`}>
        <Bdi>{row.name}</Bdi>
      </th>
      <td className={short}>
        <Bdi lang="en">{row.email}</Bdi>
      </td>
      <td className={cell}>
        <Bdi>{row.major}</Bdi>
      </td>
      <td className={short}>{row.level}</td>
      <td className={short}>{row.gender}</td>
      <td className={short}>
        <Tag tone={look.tone} icon={look.icon}>
          {t('ar', look.key)}
        </Tag>
      </td>
      <td className={short}>{row.registeredAt}</td>
      <td className={cell}>{row.waitlistPosition !== null && fmtNum(row.waitlistPosition, 'ar')}</td>
      <td className={short}>
        {row.attended ? (
          <div className="flex items-center gap-4">
            <span>
              <span className="block font-semibold text-deep">{t('ar', VIA[row.attended.via])}</span>
              <span className="text-muted">{row.attended.at}</span>
            </span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={onUndo} aria-label={t('ar', 'admin.registrations.undoFor', { name: row.name })}>
              {t('ar', 'admin.registrations.undo')}
            </Button>
          </div>
        ) : (
          row.status === 'registered' &&
          canMark && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={onMark} aria-label={t('ar', 'admin.registrations.markFor', { name: row.name })}>
              {t('ar', 'admin.registrations.mark')}
            </Button>
          )
        )}
      </td>
    </tr>
  )
}
