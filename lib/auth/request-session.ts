import { cache } from 'react'
import { getSession } from '@/lib/auth/session'

/**
 * getSession(), at most once per request: the header and the home page's talent button both need the visitor, and each
 * getUser() is a call to Supabase Auth. React's cache() lasts for one request, so no one sees another person's session.
 */
export const requestSession = cache(() => getSession())
