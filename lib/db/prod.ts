// The whole module is server-only: it reads the service key and next/headers.
import 'server-only'
import { createBrowserClient, createServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { cookies, headers } from 'next/headers'
import { visitorFetch } from '@/lib/auth/visitor'
import { serverEnv } from '@/lib/env'

// Cookie-bound session client for server components, server actions and route handlers. Its requests to Supabase Auth
// carry the visitor's address (lib/auth/visitor.ts).
export async function supabaseProdServer(): Promise<SupabaseClient> {
  const env = serverEnv()
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()])
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: { fetch: visitorFetch(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, requestHeaders) },
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options)
        } catch {
          // Server components cannot set cookies; the session refresh happens in middleware/actions.
        }
      },
    },
  })
}

export function supabaseProdBrowser(): SupabaseClient {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
}

// Service key: bypasses RLS. Outbox, admin, cron and the sign-in limit only.
export function supabaseProdService(): SupabaseClient {
  const env = serverEnv()
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
}
