// dev-1 D1-14: saveEvent against local Supabase (`supabase start`, then `npm run db:reset`), signed in as the
// seed admin. supabaseProdServer() is swapped for a client signed in through the API as the admin, so the admin
// policies (A-4) and set_event_capacity (D2-10) run for real; requireAdmin is covered by tests/unit/admin-guard.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { utcToRiyadhLocal, type EventInput } from '@/lib/admin/event-schema'

const admin = vi.hoisted(() => ({ client: null as unknown as SupabaseClient }))

vi.mock('@/lib/db/prod', async () => {
  const helpers = await import('@/tests/db/helpers')
  const { SEED: seed } = await import('@/tests/fixtures/seed')
  admin.client = helpers.clientAs(seed.admin)
  return { supabaseProdServer: async () => admin.client }
})
vi.mock('@/lib/admin/require-admin', () => ({ requireAdmin: async () => ({ userId: '00000000-0000-4000-8000-0000000000a1' }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const { saveEvent } = await import('@/app/admin/actions')

let db: pg.Client
beforeAll(async () => {
  db = await pgAdmin()
})
afterAll(async () => {
  await db.end()
})

/** a new event (A-6's helper) with whole-minute times, so the form's wall time round-trips exactly */
async function event(opts: Parameters<typeof createEvent>[0] = {}): Promise<number> {
  const id = await createEvent(opts)
  await db.query(
    `update events set starts_at = date_trunc('minute', starts_at), ends_at = date_trunc('minute', ends_at),
       registration_closes_at = date_trunc('minute', registration_closes_at) where id = $1`,
    [id],
  )
  return id
}

/** the form's input for an event as stored: saving it unchanged changes nothing */
async function inputFor(id: number): Promise<EventInput> {
  const { rows } = await db.query(
    `select e.*, p.meeting_url from events e left join event_private p on p.event_id = e.id where e.id = $1`,
    [id],
  )
  const row = rows[0]
  return {
    id,
    title: row.title,
    description: row.description,
    titleEn: row.title_en,
    descriptionEn: row.description_en,
    departmentCode: row.department_code,
    startsAtLocal: utcToRiyadhLocal(row.starts_at.toISOString()),
    endsAtLocal: utcToRiyadhLocal(row.ends_at.toISOString()),
    format: row.format,
    location: row.location,
    meetingUrl: row.meeting_url,
    presenter: row.presenter,
    capacity: row.capacity,
    registrationClosesAtLocal: utcToRiyadhLocal(row.registration_closes_at.toISOString()),
    imageUrl: row.image_url,
    recordingUrl: row.recording_url,
  }
}

async function statusOf(eventId: number, userId: string): Promise<string> {
  const { rows } = await db.query('select status from registrations where event_id = $1 and user_id = $2', [eventId, userId])
  return rows[0].status
}

const newOnline: EventInput = {
  title: 'ورشة الأمن السيبراني',
  description: 'ورشة عن بُعد. «مؤقت»',
  titleEn: null,
  descriptionEn: null,
  departmentCode: 'CYBERSECURITY',
  startsAtLocal: '2027-01-10T18:00',
  endsAtLocal: '2027-01-10T20:00',
  format: 'online',
  location: null,
  meetingUrl: 'https://meet.example/d1-14',
  presenter: null,
  capacity: 50,
  registrationClosesAtLocal: null,
  imageUrl: null,
  recordingUrl: null,
}

describe('saveEvent (as the seed admin)', () => {
  it('creates an online event with its meeting link in event_private, which a non-admin cannot read', async () => {
    const result = await saveEvent(newOnline)
    if (!result.ok) throw new Error(`save failed: ${JSON.stringify(result.errors)}`)
    const { rows } = await db.query('select meeting_url from event_private where event_id = $1', [result.id])
    expect(rows).toEqual([{ meeting_url: 'https://meet.example/d1-14' }])
    const stored = await db.query('select status, starts_at, capacity from events where id = $1', [result.id])
    expect(stored.rows[0]).toMatchObject({ status: 'draft', capacity: 50 })
    expect(stored.rows[0].starts_at.toISOString()).toBe('2027-01-10T15:00:00.000Z')

    const someone = clientAs(await createUser())
    const { data, error } = await someone.from('event_private').select('meeting_url').eq('event_id', result.id)
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('raising the capacity from 2 to 3 promotes the waitlisted person', async () => {
    const id = await event({ capacity: 2 })
    const [a, b, c] = await Promise.all([createUser(), createUser(), createUser()])
    await addRegistration(a.id, id)
    await addRegistration(b.id, id)
    await addRegistration(c.id, id, 'waitlisted')
    expect(await saveEvent({ ...(await inputFor(id)), capacity: 3 })).toEqual({ ok: true, id })
    expect(await statusOf(id, c.id)).toBe('registered')
  })

  /* Registration closed with a seat free and someone waiting, then opened again by moving its closing time later */
  const closed = async (capacity: number) => {
    const id = await event({ capacity })
    const people = await Promise.all([createUser(), createUser(), createUser(), createUser()])
    await db.query("update events set registration_closes_at = date_trunc('minute', now() - interval '1 hour') where id = $1", [id])
    return { id, people }
  }
  const reopen = async (id: number) => {
    const input = await inputFor(id)
    return { ...input, registrationClosesAtLocal: input.startsAtLocal }
  }

  it('moving the closing time later gives the free seats to the people waiting, in order, before anyone new', async () => {
    const { id, people } = await closed(2)
    const [seated, first, second, newcomer] = people
    await addRegistration(seated.id, id)
    await addRegistration(first.id, id, 'waitlisted')
    await addRegistration(second.id, id, 'waitlisted')
    expect(await saveEvent(await reopen(id))).toEqual({ ok: true, id })
    expect(await statusOf(id, first.id)).toBe('registered')
    expect(await statusOf(id, second.id)).toBe('waitlisted')
    expect((await clientAs(newcomer).rpc('register_for_event', { p_event_id: id })).data).toBe('full')
    // told like any other promotion
    const { rows } = await db.query("select kind, email from email_deliveries where event_id = $1 and kind = 'promoted'", [id])
    expect(rows).toEqual([{ kind: 'promoted', email: first.email }])
  })

  it('a newcomer registering while the closing time is being saved waits for it, then finds the seat taken', async () => {
    const { id, people } = await closed(1)
    const [, waiting, newcomer] = people
    await addRegistration(waiting.id, id, 'waitlisted')
    const saving = await pgAdmin()
    try {
      await saving.query('begin')
      await saving.query('update events set registration_closes_at = starts_at where id = $1', [id])
      let answered = false
      const register = Promise.resolve(clientAs(newcomer).rpc('register_for_event', { p_event_id: id })).then((answer) => {
        answered = true
        return answer.data
      })
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(answered).toBe(false)
      await saving.query('commit')
      expect(await register).toBe('full')
      expect(await statusOf(id, waiting.id)).toBe('registered')
    } finally {
      await saving.end()
    }
  })

  it('opening registration again while lowering the capacity promotes up to the new capacity only', async () => {
    const { id, people } = await closed(3)
    const [a, b, c] = people
    await addRegistration(a.id, id)
    await addRegistration(b.id, id)
    await addRegistration(c.id, id, 'waitlisted')
    expect(await saveEvent({ ...(await reopen(id)), capacity: 2 })).toEqual({ ok: true, id })
    expect(await statusOf(id, c.id)).toBe('waitlisted')
  })

  it('opening registration again while raising the capacity fills the new seats too', async () => {
    const { id, people } = await closed(1)
    const [a, b, c] = people
    await addRegistration(a.id, id)
    await addRegistration(b.id, id, 'waitlisted')
    await addRegistration(c.id, id, 'waitlisted')
    expect(await saveEvent({ ...(await reopen(id)), capacity: 3 })).toEqual({ ok: true, id })
    expect([await statusOf(id, b.id), await statusOf(id, c.id)]).toEqual(['registered', 'registered'])
  })

  it('lowering the capacity below the registered people warns and keeps everyone registered', async () => {
    const id = await event({ capacity: 3 })
    const people = await Promise.all([createUser(), createUser(), createUser()])
    for (const person of people) await addRegistration(person.id, id)
    const result = await saveEvent({ ...(await inputFor(id)), capacity: 2 })
    expect(result.ok && result.capacityWarning).toEqual({ registered: 3, capacity: 2 })
    for (const person of people) expect(await statusOf(id, person.id)).toBe('registered')
  })

  it('moving the start of an event with someone registered reports a time change', async () => {
    const id = await event({ capacity: 10 })
    await addRegistration((await createUser()).id, id)
    const input = await inputFor(id)
    const startsAtLocal = utcToRiyadhLocal(new Date(Date.parse(`${input.startsAtLocal}:00+03:00`) + 30 * 60_000).toISOString())
    const result = await saveEvent({ ...input, startsAtLocal })
    expect(result.ok && result.changedFieldsWithRegistrants).toEqual(['time'])
  })

  it('an unchanged capacity makes no set_event_capacity call', async () => {
    const id = await event({ capacity: 10 })
    const rpc = vi.spyOn(admin.client, 'rpc')
    try {
      expect(await saveEvent({ ...(await inputFor(id)), title: 'عنوان جديد' })).toEqual({ ok: true, id })
      expect(rpc.mock.calls.filter(([name]) => name === 'set_event_capacity')).toEqual([])
    } finally {
      rpc.mockRestore()
    }
    const { rows } = await db.query('select title, capacity from events where id = $1', [id])
    expect(rows[0]).toEqual({ title: 'عنوان جديد', capacity: 10 })
  })

  it('saves the English title, and clears it again', async () => {
    const id = await event()
    await saveEvent({ ...(await inputFor(id)), titleEn: 'Drone Day', descriptionEn: null })
    let { rows } = await db.query('select title_en, description_en from events where id = $1', [id])
    expect(rows[0]).toEqual({ title_en: 'Drone Day', description_en: null })

    await saveEvent({ ...(await inputFor(id)), titleEn: null })
    ;({ rows } = await db.query('select title_en from events where id = $1', [id]))
    expect(rows[0].title_en).toBeNull()
  })

  it('switching an online event to in person removes its meeting link', async () => {
    const id = await event({ format: 'online' })
    await saveEvent({ ...(await inputFor(id)), format: 'in_person', location: 'مبنى ٢٢' })
    const { rows } = await db.query('select count(*)::int as n from event_private where event_id = $1', [id])
    expect(rows[0].n).toBe(0)
  })
})
