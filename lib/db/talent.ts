// HR-1. The only read allowed is readOwnTalentEntry, for the signed-in person's own id. Never add .select(), another read or a read policy.
import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export type TalentRow = {
  user_id: string; kind: 'submission' | 'withdrawal';
  email?: string; full_name_ar?: string; major_code?: string; major_other?: string | null;
  academic_level_code?: string; gender?: 'male' | 'female';
  answers?: Record<string, unknown>; fields_version?: string; consent?: boolean; consent_version?: string;
  consent_locale?: 'ar' | 'en'; cv_path?: string | null
}

let supabaseTalent: SupabaseClient | undefined

function talentClient(): SupabaseClient {
  supabaseTalent ??= createClient(process.env.TALENT_SUPABASE_URL!, process.env.TALENT_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  })
  return supabaseTalent
}

export async function insertTalentEntry(row: TalentRow): Promise<void> {
  const { error } = await talentClient().from('talent_entries').insert(row)
  if (error) throw error
}

/** A one-time link for uploading one PDF to `path` (spec §8.9); it can't replace a file. Never log the link. */
export async function createCvUpload(path: string): Promise<{ url: string }> {
  const { data, error } = await talentClient().storage.from('talent-cvs').createSignedUploadUrl(path)
  if (error) throw error
  return { url: data.signedUrl }
}

/**
 * That person's latest answers, or null: nothing sent, or withdrawn. `userId` only ever comes from the verified
 * session, and the result goes only to that person. Never log or cache it.
 */
export async function readOwnTalentEntry(userId: string): Promise<{ answers: unknown; fields_version: string; cv_path: string | null } | null> {
  const { data, error } = await talentClient().rpc('own_talent_entry', { p_user_id: userId })
  if (error) throw error
  return data
}
