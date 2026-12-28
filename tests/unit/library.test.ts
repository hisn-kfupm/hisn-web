import { describe, expect, it, vi } from 'vitest'
// the library reads the talent flag's module, which loads the consent text on the server (A-11)
vi.mock('server-only', () => ({}))
// the library reads the real session (D2-4) when it requires signing in; signed out here
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => null) }))
import { libraryDepartment } from '@/components/library/LibraryBody'
import { departments } from '@/lib/data/labels'

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }))

/* dev-1 D1-12: ?d=<CODE> filters by a department code; anything else means no filter */
describe('library filter', () => {
  it('accepts a department code from the data file', () => {
    expect(libraryDepartment(departments[2].code)).toBe(departments[2].code)
  })

  it('ignores unknown codes, empty values and slugs', () => {
    expect(libraryDepartment('DEPT_99')).toBeNull()
    expect(libraryDepartment('')).toBeNull()
    expect(libraryDepartment(undefined)).toBeNull()
    expect(libraryDepartment(departments[0].slug)).toBeNull()
  })

  it('uses the first value when the parameter repeats', () => {
    expect(libraryDepartment([departments[1].code, departments[3].code])).toBe(departments[1].code)
  })
})
