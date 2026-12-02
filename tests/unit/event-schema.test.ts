import { describe, expect, it } from 'vitest'
import { eventErrors, eventInputFromRow, eventSchema, riyadhLocalToUtc, utcToRiyadhLocal, type EventInput, type EventRow } from '@/lib/admin/event-schema'

/* dev-1 D1-14 (spec §7.11): the admin event form's validation and its Riyadh wall time */

const valid: EventInput = {
  title: 'يوم الطائرات المسيّرة',
  description: 'لقاء مع مهندسي الأنظمة غير المأهولة.',
  titleEn: null,
  descriptionEn: null,
  departmentCode: 'SYSTEMS_INTEGRATION',
  startsAtLocal: '2026-12-01T18:00',
  endsAtLocal: '2026-12-01T20:00',
  format: 'in_person',
  location: 'مبنى ٢٢، القاعة ١',
  meetingUrl: null,
  presenter: null,
  capacity: 40,
  registrationClosesAtLocal: null,
  imageUrl: null,
  recordingUrl: null,
}

/** the errors for an input, by field; {} when it parses */
function errorsOf(input: unknown) {
  const result = eventSchema.safeParse(input)
  return result.success ? {} : eventErrors(result.error)
}

describe('riyadhLocalToUtc', () => {
  it('turns Riyadh wall time into UTC (UTC+3, no daylight saving)', () => {
    expect(riyadhLocalToUtc('2026-11-18T18:00')).toBe('2026-11-18T15:00:00.000Z')
  })

  it('crosses midnight back into the previous UTC day', () => {
    expect(riyadhLocalToUtc('2026-12-01T01:30')).toBe('2026-11-30T22:30:00.000Z')
  })

  it('throws on a date that does not exist', () => {
    expect(() => riyadhLocalToUtc('2026-02-30T10:00')).toThrow(RangeError)
    expect(() => riyadhLocalToUtc('2026-11-18 18:00')).toThrow(RangeError)
  })
})

describe('utcToRiyadhLocal', () => {
  it('gives the wall time the form shows, from either timestamp shape', () => {
    expect(utcToRiyadhLocal('2026-11-30T22:30:00.000Z')).toBe('2026-12-01T01:30')
    expect(utcToRiyadhLocal('2026-11-18T15:00:00+00:00')).toBe('2026-11-18T18:00')
  })
})

describe('eventSchema', () => {
  it('a valid in-person input parses with no errors', () => {
    expect(errorsOf(valid)).toEqual({})
  })

  it('ends before it starts: an error on endsAtLocal', () => {
    expect(errorsOf({ ...valid, startsAtLocal: '2026-11-18T18:00', endsAtLocal: '2026-11-18T17:00' })).toEqual({
      endsAtLocal: 'admin.error.endsAt',
    })
    expect(errorsOf({ ...valid, endsAtLocal: valid.startsAtLocal })).toHaveProperty('endsAtLocal')
  })

  it('online without a meeting link: an error on meetingUrl', () => {
    expect(errorsOf({ ...valid, format: 'online', meetingUrl: null })).toEqual({ meetingUrl: 'admin.error.meetingUrl' })
  })

  it('in person without a location: an error on location', () => {
    expect(errorsOf({ ...valid, location: '' })).toEqual({ location: 'admin.error.location' })
    expect(errorsOf({ ...valid, location: '   ' })).toHaveProperty('location')
  })

  it('a recording link that is not YouTube: an error on recordingUrl', () => {
    expect(errorsOf({ ...valid, recordingUrl: 'https://vimeo.com/1' })).toEqual({ recordingUrl: 'admin.error.recordingUrl' })
    expect(errorsOf({ ...valid, recordingUrl: 'https://youtu.be/dQw4w9WgXcQ' })).toEqual({})
  })

  it('capacity below 1 or not a whole number: an error on capacity; empty means no limit', () => {
    expect(errorsOf({ ...valid, capacity: 0 })).toEqual({ capacity: 'admin.error.capacity' })
    expect(errorsOf({ ...valid, capacity: 2.5 })).toHaveProperty('capacity')
    expect(errorsOf({ ...valid, capacity: Number.NaN })).toEqual({ capacity: 'admin.error.capacity' })
    expect(errorsOf({ ...valid, capacity: null })).toEqual({})
  })

  it('a department that is not in departments.json: an error on departmentCode', () => {
    expect(errorsOf({ ...valid, departmentCode: 'DEPT_1' })).toEqual({ departmentCode: 'admin.error.department' })
    expect(errorsOf({ ...valid, departmentCode: null })).toEqual({})
  })

  it('empty English text parses and becomes null', () => {
    const result = eventSchema.safeParse({ ...valid, titleEn: '', descriptionEn: '  ' })
    expect(result.success).toBe(true)
    expect(result.data?.titleEn).toBeNull()
    expect(result.data?.descriptionEn).toBeNull()
  })

  it('keeps English text that is there', () => {
    expect(eventSchema.parse({ ...valid, titleEn: 'Drone Day' }).titleEn).toBe('Drone Day')
  })

  it('needs an Arabic title and description', () => {
    expect(errorsOf({ ...valid, title: ' ', description: '' })).toEqual({
      title: 'admin.error.title',
      description: 'admin.error.description',
    })
  })

  it('shows every problem at once, not only the first', () => {
    expect(errorsOf({ ...valid, title: '', format: 'online', endsAtLocal: '2026-12-01T17:00' })).toEqual({
      title: 'admin.error.title',
      endsAtLocal: 'admin.error.endsAt',
      meetingUrl: 'admin.error.meetingUrl',
    })
  })

  it('still checks across fields when another field has the wrong type', () => {
    // a server action can be called with anything; zod skips an object's checks after a type error unless told not to
    expect(errorsOf({ ...valid, presenter: 5, format: 'online', endsAtLocal: '2026-12-01T17:00' })).toEqual({
      presenter: 'admin.error.invalid',
      endsAtLocal: 'admin.error.endsAt',
      meetingUrl: 'admin.error.meetingUrl',
    })
  })

  it('links must be web addresses', () => {
    expect(errorsOf({ ...valid, format: 'online', meetingUrl: 'javascript:alert(1)' })).toEqual({ meetingUrl: 'admin.error.meetingUrl' })
    expect(errorsOf({ ...valid, imageUrl: 'ftp://example.com/a.jpg' })).toEqual({ imageUrl: 'admin.error.imageUrl' })
    expect(errorsOf({ ...valid, imageUrl: 'https://example.com/a.jpg' })).toEqual({})
  })

  it('wall times must be real: a date that does not exist is an error on that field', () => {
    expect(errorsOf({ ...valid, startsAtLocal: '2026-02-30T18:00' })).toEqual({ startsAtLocal: 'admin.error.startsAt' })
    expect(errorsOf({ ...valid, registrationClosesAtLocal: 'soon' })).toEqual({ registrationClosesAtLocal: 'admin.error.closesAt' })
  })

  it('trims text and drops the meeting link of an in-person event', () => {
    const event = eventSchema.parse({ ...valid, title: '  يوم الطائرات  ', presenter: ' ', meetingUrl: 'https://meet.example/1' })
    expect(event.title).toBe('يوم الطائرات')
    expect(event.presenter).toBeNull()
    expect(event.meetingUrl).toBeNull()
  })

  it('anything that is not an event object: one error for the form', () => {
    expect(errorsOf(null)).toEqual({ form: 'admin.error.invalid' })
  })
})

describe('eventInputFromRow', () => {
  const row: EventRow = {
    id: 5,
    title: valid.title,
    description: valid.description,
    title_en: 'Drone Day',
    description_en: null,
    department_code: 'SYSTEMS_INTEGRATION',
    starts_at: '2026-12-01T15:00:00+00:00',
    ends_at: '2026-12-01T17:00:00+00:00',
    format: 'online',
    location: null,
    presenter: null,
    capacity: 40,
    registration_closes_at: '2026-12-01T15:00:00+00:00',
    image_url: null,
    recording_url: null,
  }

  it('shows a stored event in Riyadh wall time, with its meeting link', () => {
    expect(eventInputFromRow(row, 'https://meet.example/1')).toMatchObject({
      id: 5,
      titleEn: 'Drone Day',
      startsAtLocal: '2026-12-01T18:00',
      endsAtLocal: '2026-12-01T20:00',
      meetingUrl: 'https://meet.example/1',
    })
  })

  it('a registration that closes when the event starts shows empty; an earlier close shows its time', () => {
    expect(eventInputFromRow(row, null).registrationClosesAtLocal).toBeNull()
    expect(eventInputFromRow({ ...row, registration_closes_at: '2026-11-30T20:59:00+00:00' }, null).registrationClosesAtLocal).toBe('2026-11-30T23:59')
  })

  it('what it shows parses as it is', () => {
    expect(errorsOf(eventInputFromRow(row, 'https://meet.example/1'))).toEqual({})
  })
})
