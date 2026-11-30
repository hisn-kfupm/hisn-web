import { describe, expect, it } from 'vitest'
import { eventText } from '@/lib/events/text'
import type { PublicEvent } from '@/lib/events/types'

const event: PublicEvent = {
  id: 1,
  title: 'يوم الطائرات المسيّرة',
  description: 'وصف الفعالية بالعربية',
  titleEn: null,
  descriptionEn: null,
  departmentCode: null,
  startsAt: '2026-12-01T15:00:00Z',
  endsAt: '2026-12-01T17:00:00Z',
  format: 'in_person',
  location: null,
  presenter: null,
  capacity: null,
  registrationClosesAt: '2026-12-01T12:00:00Z',
  status: 'published',
  imageUrl: null,
  recordingUrl: null,
}

/* dev-1 D1-8: English event text with an Arabic fallback, field by field */
describe('eventText', () => {
  it('on an English page without English text: the Arabic title, marked Arabic', () => {
    const text = eventText(event, 'en')
    expect(text.title).toBe('يوم الطائرات المسيّرة')
    expect(text.titleLang).toBe('ar')
  })

  it('on an English page with an English title: that title, marked English', () => {
    const text = eventText({ ...event, titleEn: 'Drone Day' }, 'en')
    expect(text.title).toBe('Drone Day')
    expect(text.titleLang).toBe('en')
  })

  it('on the Arabic page: always the Arabic text', () => {
    const text = eventText({ ...event, titleEn: 'Drone Day', descriptionEn: 'About it' }, 'ar')
    expect(text).toEqual({ title: 'يوم الطائرات المسيّرة', description: 'وصف الفعالية بالعربية', titleLang: 'ar', descriptionLang: 'ar' })
  })

  it('each field falls back on its own', () => {
    const text = eventText({ ...event, titleEn: 'Drone Day', descriptionEn: null }, 'en')
    expect(text.titleLang).toBe('en')
    expect(text.description).toBe('وصف الفعالية بالعربية')
    expect(text.descriptionLang).toBe('ar')
  })

  it('treats empty English text as missing', () => {
    expect(eventText({ ...event, titleEn: '', descriptionEn: '   ' }, 'en')).toMatchObject({ titleLang: 'ar', descriptionLang: 'ar' })
  })
})
