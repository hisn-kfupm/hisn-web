import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/*
  The client for public reads (dev-1 D1-8): published and cancelled events, recordings, seats left.
  Anon key, no cookies: pages that cache with 'use cache' (the homepage) can read through it, and
  row-level security limits it to what any visitor may see (never a draft or the meeting link).
  Only the two public values, like proxy.ts, so a missing server secret can't break public pages.

  Without them it is null and the public queries answer with nothing. That is CI's `next build`,
  which prerenders pages with no database; every deployment has them (proxy.ts needs them on every
  request).
*/
let client: SupabaseClient | null | undefined

export function supabaseProdPublic(): SupabaseClient | null {
  if (client !== undefined) return client
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }) : null
  return client
}
