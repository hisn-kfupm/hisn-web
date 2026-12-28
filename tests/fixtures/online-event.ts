import type { PublicEvent } from '@/lib/events/types'

/** A-26: a published online event, 18:00–20:00 in Riyadh, and moments around it */
export const ONLINE: PublicEvent = {
  id: 41,
  title: 'لقاء عن بُعد',
  description: 'وصف',
  titleEn: 'An online meeting',
  descriptionEn: null,
  departmentCode: null,
  startsAt: '2027-01-10T15:00:00.000Z',
  endsAt: '2027-01-10T17:00:00.000Z',
  format: 'online',
  location: null,
  presenter: null,
  capacity: null,
  registrationClosesAt: '2027-01-10T15:00:00.000Z',
  status: 'published',
  imageUrl: null,
  recordingUrl: null,
}

export const BEFORE = new Date('2027-01-10T14:59:59.000Z')
export const DURING = new Date('2027-01-10T16:00:20.000Z')
export const AFTER = new Date('2027-01-10T17:00:00.000Z')
