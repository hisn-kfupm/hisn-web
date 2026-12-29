# Abdulaziz — Tasks for حصن Phase 2

**Feature-complete:** Wed 25 Nov 2026 · **Launch:** Mon 30 Nov 2026 · **Deadline:** Tue 1 Dec 2026
**Your dates:** Thu 12 Nov – Mon 30 Nov
> **27 Dec 2026 (spec revision 2.4):** the dates above and in the tasks have passed. Launch waits until every talent task is done; you set the date. Every remaining task is yours. Follow "Talent and attendance: build order" below.

**References:** Spec `docs/superpowers/specs/2026-11-10-hisn-phase2-design.md` (§ numbers below). Plan `docs/superpowers/plans/2026-11-12-hisn-phase2.md` (T numbers below).

## Summary

**You own:** accounts, access and production settings; the database clients and environment schema; the production schema, row-level security, seed data and test helpers; the CI database jobs and the deploy pipeline; the teaser data migration; everything in قاعدة المواهب (schema, CV files, fields, actions, form, email, export and purge scripts) and event attendance (door, online, manual); the end-to-end tests (D2-16, from Abdullah); the admin CSV exports; the Resend bounce and complaint webhook; Sentry; and the rehearsal and launch.

**You need from others before you can start:**

| You need | From | Expected |
|---|---|---|
| Bare app and npm scripts | Abdulrahman (D1-1) | Thu 12 Nov (evening) |
| Data files and `labels.ts` | Abdulrahman (D1-2) | Fri 13 Nov |
| Basic CI workflow `pr.yml` | Abdulrahman (D1-4) | Sun 15 Nov |
| Sign-in on a preview (for the real-inbox test) | Abdullah (D2-5) | Mon 16 Nov |
| `reportError` signature | Abdullah (D2-5) | Mon 16 Nov |
| `requireAdmin` | Abdulrahman (D1-13) | Tue 24 Nov |
| Content shape, one department, hero quote and image | Marketing | Thu 12 Nov |
| Final copy for all six departments | Marketing | Thu 19 Nov |
| Talent consent text, covering the CV and attended events | Founder | no date yet; blocks A-30 and launch |

**Waiting on you:**
- **Both, Thu 12 morning, before anything else:** the GitHub repo (A-1).
- **Abdulrahman:** six department codes/slugs/icons and the majors list by **Fri 13 Nov noon**; `supabaseProdServer` (A-2, Fri 13); tables and seed (A-3 to A-6, Sat 14 – Tue 17); `newsletter_signup` (A-5, Mon 16); talent action and fields (A-11, Mon 23); locale columns, English event fields and `newsletter_signup(p_locale)` (A-19, date set by you).
- **Abdullah:** `lib/env.ts`, clients and `supabase/config.toml` (A-2, Fri 13); tables (A-3, Sat 14); RLS, `is_admin()` and SQL test helpers (A-4, Sun 15); seed, `tests/fixtures/seed.ts`, `tests/db/helpers.ts` (A-6, Tue 17); CI `e2e` job (A-7, Thu 19); `profiles.locale`, `email_deliveries.locale`, `signups.locale` and the bilingual sign-in code email (A-19, date set by you).
- **Both:** PR reviews every day.

**Daily review window:** 21:00–22:30. Review every PR opened before 20:00 the same day. Merges to `main` deploy to the private production address (after A-8).

### Talent and attendance: build order

Decisions of 27 Dec 2026 (spec revisions 2.4 and 2.5, §7.7, §7.12, §8.9, §10.7). All tasks are yours.

| Order | Task | New or changed | Needs first |
|---|---|---|---|
| 1 | D2-16 · finish PR #54 without its skipped talent test (`docs/tasks/dev-2.md`) | changed | – |
| 2 | A-20 · Spec 2.4 and task files | new | – |
| 3 | A-21 · Dialog fix from #56 | new | – |
| 4 | A-22 · Attendance database and codes | new | A-20 |
| 5 | A-31 · Profile: دبلوم and the form's majors | new | A-20 |
| 6 | A-10 · Talent schema and CV bucket | changed | A-20, A-31 |
| 7 | A-23 · Registrations list with "mark attended" | new | A-22 |
| 8 | A-24 · Door scanner | new | A-22, A-23 |
| 9 | A-25 · Personal QR on the account page and in emails | new | A-22 |
| 10 | A-26 · Online QR screen, short code and attendance page | new | A-22, A-25 |
| 11 | A-11 · Talent fields, consent, flags and server actions | changed | A-10, A-22 |
| 12 | A-27 · "Your talent form is open" email | new | A-11, A-22 |
| 13 | A-18 · Bounce and complaint webhook | changed | – |
| 14 | A-28 · Final talent form (replaces D1-17; then close #56) | new | A-11, A-21 |
| 15 | A-12 · Talent export with CVs | changed | A-10, A-11, A-22 |
| 16 | A-13 · Talent purge with CVs | changed | A-10, A-12 |
| 17 | A-29 · Full journey test | new | 1, A-23, A-26, A-27, A-28 |
| 18 | A-30 · Final consent and privacy text | changed (was "Floating") | everything above, A-15, the founder's text |

Then launch (A-17).

### Rules for every task

- Write the listed tests first, see them fail, implement, see them pass, open a PR. You review your own PRs at the next window, after a second look at anything security-related (A-4, A-5, A-10, A-11). The second look is an independent review session, separate from the one that wrote the code; not Abdulrahman or Abdullah.
- All constraints in plan "Global Constraints" apply.
- **Arabic and English at launch** (spec revision 2.3, D-1 = Yes): every interface string is a key in both `lib/i18n/ar.json` and `lib/i18n/en.json` (identical keys; CI fails if they differ), read with `t(locale, key, vars)`. Developers draft the English; you approve it (unapproved English keeps «مؤقت»). Public pages live under `/ar` and `/en`. **The admin area stays Arabic only** (`/admin`, `t('ar', …)`).
- Production and talent credentials never go into the repo, GitHub repository secrets or Vercel preview env. They live in Vercel production env, the GitHub `production` environment, or your `.env.owner.local` (git-ignored).
- Migrations: `supabase migration new <name>` → `supabase/migrations/<timestamp>_<name>.sql`. Talent migrations live in `talent/migrations/NNNN_<name>.sql` and you apply them to `hisn-talent` by hand.
- Branch name: `abdulaziz/<task-id>-<slug>`, task id zero-padded to two digits (e.g. `abdulaziz/A-04-rls-core`). PR title: `<task-id> · <what it does>` (e.g. `A-04 · RLS for profiles, events, registrations`).
- **⇄** marks a task you may do out of order or in parallel.

---

## A-1 · Accounts, access and production settings (plan T0)

**Date:** Thu 12 Nov.

**Build:** Owner-only setup in dashboards; no code.

**Files:** none.

**Interfaces:** the settings below.
- [ ] **First thing Thursday morning:** create the private GitHub repo `hisn-web` (empty), add Abdulrahman and Abdullah as collaborators, and tell Abdulrahman to push the bare app straight to `main` (D1-1). Turn on branch protection (below) right after that first push. Then Abdullah and you clone it.
- [ ] Supabase organizations (spec §5.1): **Hisn Dev** (you + Abdulrahman + Abdullah) with `hisn-dev`; **Hisn Prod** (you only, Pro) with `hisn-prod`; **Hisn Talent** (you only, Pro) with `hisn-talent`.
- [ ] Supabase Auth on `hisn-dev` and `hisn-prod`: Email provider on; OTP length `6`; OTP expiry `600` s; custom SMTP = Resend (`smtp.resend.com`, port `465`, user `resend`, password = Resend API key; sender `noreply@hisn-sa.org`, name `حصن`). "Confirm signup" and "Magic Link" templates both show `{{ .Token }}` (Arabic text, **no link**). Site URL = the Vercel production address; redirect URLs include `https://*-<team>.vercel.app/**`.
- [ ] Vercel: new project for phase 2 linked to the GitHub repo. Developers have the **Developer** role without Full Production Deployment or Environment Variable Manager. Settings → Git → turn off automatic production deployments from `main` (A-8 deploys through GitHub Actions).
- [ ] Vercel preview env: `hisn-dev` URL and keys, `TALENT_SUPABASE_URL`/`TALENT_SUPABASE_ANON_KEY` = `hisn-dev` values, `TOKEN_SECRET` (dev), `EMAIL_TRANSPORT=resend`, `RESEND_API_KEY` (a second key), `EMAIL_ALLOWLIST` (the three team emails), `SITE_URL` (`https://$VERCEL_URL` is fine), `CRON_SECRET` (dev).
- [ ] GitHub: branch protection on `main`: PR required, your review required, required checks (`checks` now; `db` and `e2e` added in A-7), no force pushes. Create environment `production`, deployment branches = `main` only, required reviewer = you.
- [ ] Resend: hisn-sa.org status. If not verified: add the SPF and DKIM records in Cloudflare now (DNS only, not proxied). Add DMARC: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:Contact@Hisn-sa.org`.
- [ ] Sentry: project `hisn-web` (Next.js); invite Abdulrahman and Abdullah.
- [ ] Send Abdulrahman by **Fri 13 Nov noon**: the six departments as `{ code, slug, icon }` (codes `UPPER_SNAKE`, Latin slugs, Lucide icon names) and the majors list as `{ code, ar, en }` (general fields seeded from KFUPM's programs, `OTHER` last), plus the teaser's colour hex values.
- [ ] Post the confirmation for each item in the WhatsApp group.

**Needs first:** nothing.

**Blocks:** everyone (the repo, Thu 12 morning); Abdulrahman (D1-2 data files), Abdullah (D2-5 preview sign-in), A-7/A-8.

**Tests to write:** none.

**Done when:** every box above is checked and posted.

---

## A-2 · Environment schema, database clients and Supabase config (plan T4)

**Date:** Fri 13 Nov.

**Build:** The validated server environment, the three production clients, the isolated talent client, and the local Supabase configuration (OTP settings, mail-catcher SMTP port, Arabic code templates).

**Files:**
- `supabase/config.toml` (`supabase init`), `supabase/templates/otp.html`
- `lib/env.ts`, `lib/db/prod.ts`, `lib/db/talent.ts`
- Modify `.env.example`
- `tests/unit/talent-isolation.test.ts`, `tests/unit/env.test.ts`

**Interfaces — produces:**
```ts
// lib/env.ts ('server-only')
export type ServerEnv = {
  NEXT_PUBLIC_SUPABASE_URL: string; NEXT_PUBLIC_SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string;
  TOKEN_SECRET: string;                       // min 32 chars
  EMAIL_TRANSPORT: 'resend' | 'smtp'; RESEND_API_KEY?: string; SMTP_HOST?: string; SMTP_PORT?: number;
  SITE_URL: string; CRON_SECRET: string; EMAIL_ALLOWLIST?: string; NEXT_PUBLIC_SENTRY_DSN?: string;
  RESEND_WEBHOOK_SECRET?: string              // required by A-18's route; absent locally until then
}
export function serverEnv(): ServerEnv   // zod-parsed once, cached; throws listing missing names
// The talent variables are deliberately NOT here. Only lib/db/talent.ts reads them.

// lib/db/prod.ts
export async function supabaseProdServer(): Promise<SupabaseClient>   // @supabase/ssr createServerClient with await cookies()
export function supabaseProdBrowser(): SupabaseClient                  // createBrowserClient
export function supabaseProdService(): SupabaseClient                  // 'server-only'; service key; auth.persistSession false

// lib/db/talent.ts ('server-only')
export type TalentRow = {
  user_id: string; kind: 'submission' | 'withdrawal';
  email?: string; full_name_ar?: string; major_code?: string; major_other?: string | null;
  academic_level_code?: string; gender?: 'male' | 'female';
  answers?: Record<string, unknown>; fields_version?: string; consent?: boolean; consent_version?: string
}
export async function insertTalentEntry(row: TalentRow): Promise<void>
// createClient(process.env.TALENT_SUPABASE_URL!, process.env.TALENT_SUPABASE_ANON_KEY!, { auth: { persistSession: false } })
// const { error } = await client.from('talent_entries').insert(row)   ← no .select(), ever
// if (error) throw error
```
- Comment at the top of `lib/db/talent.ts`: `// Write-only by design (HR-1). Reading talent data from the site is forbidden. Never add .select() or a read policy.`
- `supabase/config.toml`: `[auth.email] otp_length = 6`, `otp_expiry = 600`; `[inbucket] smtp_port = 54325` (uncommented); `[auth.email.template.confirmation]` and `[auth.email.template.magic_link]` with `content_path = "./supabase/templates/otp.html"` and an Arabic subject; `otp.html` shows `{{ .Token }}` and no link.
- `.env.example` adds: `TALENT_SUPABASE_URL`, `TALENT_SUPABASE_ANON_KEY` (locally = the local URL and anon key), `SUPABASE_JWT_SECRET`, `SUPABASE_DB_URL`, `MAIL_CATCHER_URL`, `TALENT_FORM_OPEN=false`, `LIBRARY_REQUIRES_SIGN_IN=false`, `EMAIL_TRANSPORT=smtp`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=54325`, `SITE_URL=http://localhost:3000`.

**Needs first:** D1-1.

**Blocks:** Abdulrahman (all database reads), Abdullah (D2-1 local setup, D2-4 onwards).

**Tests to write:**
- `talent-isolation.test.ts`:
  - Search every `.ts`/`.tsx` file under `app/`, `components/`, `lib/` for imports of `lib/db/talent`; the only importer is `app/talent/actions.ts` (passes trivially until A-11 adds it).
  - Search every file except `lib/db/talent.ts` for `TALENT_SUPABASE_`; no matches.
  - `insertTalentEntry({ user_id: 'u', kind: 'withdrawal' })` with a mocked client: `insert` called once with that row; `select` never called.
  - Mocked `insert` returning `{ error: { message: 'denied' } }` → `insertTalentEntry` rejects with `'denied'`.
- `env.test.ts`: with `TOKEN_SECRET='short'` → `serverEnv()` throws, and the message contains `TOKEN_SECRET`.

**Done when:** `npm run typecheck && npm test -- tests/unit/talent-isolation.test.ts tests/unit/env.test.ts` passes and `supabase start` runs with the new config.

---

## A-3 · Core production tables (plan T3)

**Date:** Fri 13 Nov (afternoon) – Sat 14 Nov.

**Build:** Every `hisn-prod` table from spec §9.1, including `event_private`, with checks, indexes, `updated_at` triggers, and row-level security **enabled** on every table. Policies come in A-4/A-5; until then, nothing is readable through the API.

**Files:**
- `supabase/migrations/<timestamp>_core.sql`
- `supabase/tests/schema.test.sql`

**Interfaces — produces (exact names):**
- `profiles(id uuid pk references auth.users on delete cascade, email text not null, full_name_ar text not null check (char_length(full_name_ar) between 2 and 100), major_code text not null check (major_code in (<majors codes>)), major_other text, academic_level_code text not null check (academic_level_code in ('BACHELOR','MASTER','PHD')), gender text not null check (gender in ('male','female')), announcements_opt_in boolean not null default false, announcements_updated_at timestamptz not null default now(), is_admin boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`, plus check `profiles_major_other_chk`: `(major_code = 'OTHER' and major_other is not null and char_length(trim(major_other)) between 2 and 80) or (major_code <> 'OTHER' and major_other is null)`. The `major_other is not null` is required: without it, `OTHER` with a null `major_other` evaluates to null, and a null check passes.
- `events(id bigint generated always as identity pk, title text not null, description text not null, department_code text check (department_code in (<department codes>)), starts_at timestamptz not null, ends_at timestamptz not null, format text not null check (format in ('in_person','online')), location text, presenter text, capacity int check (capacity > 0), registration_closes_at timestamptz not null, status text not null default 'draft' check (status in ('draft','published','cancelled')), image_url text, recording_url text, announcement_started_at timestamptz, created_at, updated_at)`, check `ends_at > starts_at`, check `format <> 'in_person' or location is not null`.
- `event_private(event_id bigint pk references events on delete cascade, meeting_url text not null)`.
- `registrations(id bigint identity pk, event_id bigint not null references events, user_id uuid not null references profiles, status text not null check (status in ('registered','waitlisted','cancelled')), waitlisted_at timestamptz, promoted_at timestamptz, registration_version int not null default 1, created_at timestamptz not null default now(), cancelled_at timestamptz, unique (event_id, user_id))`; index `(event_id, status)`. `registration_version` goes up by 1 each time a cancelled row is reused (D2-9, D2-10); cancel links carry it, so an old link can't cancel a newer registration.
- `signups(id bigint identity pk, email text not null, source text not null check (source in ('teaser','footer','import')), created_at)`; unique index on `lower(trim(email))`.
- `email_unsubscribes(email text pk check (email = lower(trim(email))), source text not null check (source in ('link','header','profile','bounce','complaint')), created_at)`. Every writer stores the normalized email; the check makes a raw value impossible.
- `email_deliveries(id bigint identity pk, event_id bigint references events, registration_id bigint references registrations, kind text not null check (kind in ('announcement','confirmation','promoted','waitlist_joined','cancel_confirmation','event_cancelled','event_changed')), email text not null, status text not null default 'queued' check (status in ('queued','sent','failed','skipped')), provider_message_id text, batch_key text, error text, created_at timestamptz not null default now(), attempted_at timestamptz)`; indexes `(status, created_at)` and `(event_id, kind, status)`.
- `talent_submission_log(user_id uuid pk references profiles on delete cascade, submitted_at timestamptz, withdrawn_at timestamptz)`.
- Trigger function `set_updated_at()` on `profiles` and `events`.
- `alter table … enable row level security` on all eight tables.
- Major and department codes are copied from `data/*.json` exactly (A-8's test enforces this).

**Needs first:** A-2, D1-2.

**Blocks:** everyone's database work.

**Tests to write** (`supabase/tests/schema.test.sql`, as `postgres`):
- `has_table` for all eight tables.
- A profile with `major_code = 'OTHER'` and `major_other = null` → `throws_ok(…, '23514')`.
- A profile with `major_code = '<first non-OTHER code>'` and `major_other = 'x'` → `throws_ok(…, '23514')`.
- `gender = 'x'` → `23514`; `academic_level_code = 'NOPE'` → `23514`.
- An event with `ends_at = starts_at` → `23514`; `capacity = 0` → `23514`; in-person with `location = null` → `23514`.
- Two registrations with the same `(event_id, user_id)` → `throws_ok(…, '23505')`.
- `email_deliveries.status = 'bogus'` → `23514`.
- Signups `'Ali@x.com'` then `' ali@x.com'` → `23505`.
- Updating an event bumps `updated_at`.
- A new registration row has `registration_version = 1`.

**Done when:** `supabase db reset && supabase test db` passes.

---

## A-4 · Row-level security: profiles, events, registrations + test helpers (plan T3)

**Date:** Sun 15 Nov.

**Build:** The `is_admin()` helper, policies and column privileges for `profiles`, `events`, `event_private` and `registrations`, and the `tests` schema of SQL helpers everyone's pgTAP tests use.

**Files:**
- `supabase/migrations/<timestamp>_rls_core.sql`
- `supabase/seed.sql` (create it with the `tests` schema only; A-6 adds data)
- `supabase/tests/rls_core.test.sql`

**Interfaces — produces:**
```sql
public.is_admin() returns boolean  -- language sql stable security definer set search_path = public
  -- select coalesce((select is_admin from profiles where id = auth.uid()), false); grant to anon, authenticated
```
- **profiles:** `revoke insert, update on profiles from authenticated, anon`; `grant insert (id, email, full_name_ar, major_code, major_other, academic_level_code, gender, announcements_opt_in, announcements_updated_at) on profiles to authenticated`; `grant update (full_name_ar, major_code, major_other, academic_level_code, gender, announcements_opt_in, announcements_updated_at) on profiles to authenticated`. Policies: insert `with check (id = auth.uid() and email = auth.jwt() ->> 'email')`; select `using (id = auth.uid() or is_admin())`; update `using (id = auth.uid()) with check (id = auth.uid())`.
- **events:** select `using (status in ('published','cancelled') or is_admin())` for `anon, authenticated`; insert/update/delete `using/with check (is_admin())` for `authenticated`.
- **event_private:** all operations `using/with check (is_admin())` for `authenticated`; nothing for `anon`.
- **registrations:** select `using (user_id = auth.uid() or is_admin())`; **no** insert/update/delete policies (writes only through Abdullah's functions).
- **`tests` schema (in `seed.sql`; never in a migration).** The data helpers below are `security definer`, owned by `postgres`, with `set search_path = public, auth`, so they work **while a test is logged in** as anon or as a user (otherwise row-level security would block them: `profiles` insert requires `id = auth.uid()`, and `registrations` has no insert policy at all).
```sql
-- Data helpers: SECURITY DEFINER, owner postgres, set search_path = public, auth
tests.create_user(p_email text, p_with_profile boolean default true, p_is_admin boolean default false) returns uuid
  -- inserts auth.users (id, email); if p_with_profile inserts profiles with defaults
  -- (full_name_ar 'مستخدم تجريبي', major_code <first code>, academic_level_code 'BACHELOR', gender 'male')
tests.create_event(p_capacity int default null, p_status text default 'published', p_starts_in interval default '7 days',
                   p_closes_in interval default null, p_format text default 'in_person') returns bigint
  -- ends_at = starts_at + 2 hours; registration_closes_at = now() + coalesce(p_closes_in, p_starts_in);
  -- location 'قاعة 1' when in_person; online also inserts event_private (id, 'https://meet.example/' || id)
tests.add_registration(p_user uuid, p_event bigint, p_status text default 'registered') returns bigint
  -- waitlisted rows get waitlisted_at = clock_timestamp()
tests._user_email(p_user uuid) returns text  -- select email from auth.users where id = p_user

-- Role helpers: SECURITY INVOKER (must not be definer). Postgres refuses to change "role" inside a
-- security-definer function ("cannot set parameter role within security-definer function").
tests.login_as(p_user uuid) returns void     -- v := tests._user_email(p_user); then set_config('role','authenticated',true)
                                             -- and request.jwt.claims {sub, email: v, role} (works while already logged in)
tests.login_anon() returns void              -- role 'anon', claims {"role":"anon"}
tests.logout() returns void                  -- role 'postgres' (allowed because the session user is postgres)
-- grant usage on schema tests and execute on all its functions to anon, authenticated
```

**Needs first:** A-3.

**Blocks:** Abdullah (D2-6 onwards), Abdulrahman (D1-8, D1-13).

**Tests to write** (`supabase/tests/rls_core.test.sql`):
- As a user, inserting own profile with `is_admin = true` → `throws_ok(…, '42501')`.
- As a user, inserting a profile whose `email` differs from the JWT email → `throws_ok(…, '42501')`.
- As a user, `update profiles set is_admin = true where id = <self>` → `42501`.
- As a user, `update profiles set email = 'x@y.com' where id = <self>` → `42501`.
- As user A, `select count(*) from profiles where id = <B>` → `0`.
- As admin, `select count(*) from profiles` → all rows.
- As anon, `select * from event_private` → `0` rows. As a non-admin user → `0` rows. As admin → the row exists.
- As anon, a draft event → `0` rows; published and cancelled → visible.
- As admin, a draft event → visible.
- As user A, `select count(*) from registrations` → only A's rows. As admin → all.
- As a non-admin user, `insert into events …` → `42501`. As admin → succeeds.
- As a user, `insert into registrations …` directly → `42501`.
- After `tests.login_as(A)`: `tests.create_user('helper@test.local')` → `lives_ok`; `tests.add_registration(A, <event>)` → `lives_ok`; `tests.login_as(B)` → `lives_ok` and `auth.uid() = B`.

**Done when:** `supabase db reset && supabase test db` passes.

---

## A-5 · Row-level security: signups, email tables, talent log + newsletter function (plan T3)

**Date:** Mon 16 Nov.

**Build:** Access rules for the remaining tables, and the newsletter function, which becomes the **only** way into `signups` (the footer calls it; the teaser keeps its own project until it retires at launch, A-9). It rejects malformed addresses so they never reach the announcement audience.

**Files:**
- `supabase/migrations/<timestamp>_rls_rest.sql`
- `supabase/tests/rls_rest.test.sql`

**Interfaces — produces:**
- **signups:** `revoke all on signups from anon, authenticated`; **no** policies, so the site's keys never insert directly. The teaser is not switched over: on launch day the owner copies its signups in once, through a direct database connection (A-9).
- **email_unsubscribes**, **email_deliveries:** no policies (server only, through the service key).
- **talent_submission_log:** select `using (user_id = auth.uid())` for `authenticated` — **no admin clause**; no write policies (server writes through the service key).
```sql
newsletter_signup(p_email text, p_source text default 'footer') returns void
  -- security definer set search_path = public; grant execute to anon, authenticated
  -- v := lower(trim(p_email));
  -- if v is null or char_length(v) > 254 or v !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'
  --   then raise exception 'invalid_email' using errcode = '22023';
  -- if p_source not in ('teaser','footer') then raise exception 'invalid_source' using errcode = '22023';
  -- insert into signups (email, source) values (v, p_source) on conflict ((lower(trim(email)))) do nothing;
  -- Nothing else. No delete from email_unsubscribes, no update to profiles (spec §10.2).
```
- **Why it only inserts:** the function is granted to `anon` and accepts any address, so it cannot prove the caller owns the email. If it removed unsubscribes or set `announcements_opt_in`, anyone could type someone else's address into the footer and reverse that person's explicit unsubscribe. A signed-in person opts back in only through `saveProfile` (D2-6), whose `account` context removes the unsubscribe row.

**Needs first:** A-4.

**Blocks:** Abdulrahman (D1-6), Abdullah (D2-6, D2-13).

**Tests to write** (`supabase/tests/rls_rest.test.sql`):
- As anon, `insert into signups …` → `throws_ok(…, '42501')`; `select` from `signups` → `throws_ok(…, '42501')`.
- As postgres, `'Ali@x.com'` then `'ali@x.com '` → `23505`.
- `newsletter_signup(' Ali@x.com')` with an existing unsubscribe row for `ali@x.com` → exactly 1 `signups` row for `ali@x.com`; the unsubscribe row is **still present**. Calling it again → no error, still 1 row, unsubscribe row still present. (That this email is then absent from `announcement_audience()` is asserted in D2-13's `tests/db/audience.test.ts`, because that function is created in D2-13, after this migration.)
- As anon and as a user: `select` from `email_unsubscribes` and `email_deliveries` → `0` rows.
- As user A, `talent_submission_log` → only A's row. As admin → `0` rows.
- As anon: `newsletter_signup('not-an-email')` → `throws_ok(…, '22023')`; `newsletter_signup('a@b')` → `22023`; `newsletter_signup('a@b.com', 'evil')` → `22023`; `newsletter_signup('ok@x.com', 'teaser')` → `lives_ok`, and the row has `source = 'teaser'`.
- A profile `p@x.com` with `announcements_opt_in = false` → after `newsletter_signup('P@x.com')` it is still `false`, and `announcements_updated_at` is unchanged.
- As postgres, `insert into email_unsubscribes (email, source) values ('A@X.com', 'link')` → `throws_ok(…, '23514')`.

**Done when:** `supabase db reset && supabase test db` passes.

---

## A-19 · Locale migration and bilingual sign-in email (spec revision 2.3, D-1 = Yes)

**Date:** set by you. Added on Sun 22 Nov with the decision that Hisn launches in Arabic and English. A-2 to A-5 are merged or in review, so their sections stay as they are; everything English needs from the database comes in this extra migration.

**Build:** The columns and function change that English at launch needs (the person's email language, optional English event text, the language of each newsletter signup and of each queued email), and the sign-in code email in both languages.

**Files:**
- `supabase/migrations/<timestamp>_locale.sql` (`supabase migration new locale`)
- `supabase/tests/locale.test.sql`
- Modify `supabase/templates/otp.html` and the two `subject` lines in `supabase/config.toml` (A-2's files)

**Interfaces — produces:**
```sql
alter table profiles add column locale text not null default 'ar' check (locale in ('ar','en'));
  -- the person's email language: the page locale at their first profile save (D2-6), editable on /account (D1-16)
grant insert (locale), update (locale) on profiles to authenticated;   -- A-4 grants profile columns one by one
alter table events add column title_en text, add column description_en text;
  -- optional; on /en a missing value falls back to the Arabic text (lib/events/text.ts)
alter table signups add column locale text not null default 'ar' check (locale in ('ar','en'));
  -- the page language at signup; teaser and imported rows get 'ar'
alter table email_deliveries add column locale text not null default 'ar' check (locale in ('ar','en'));
  -- the language the email is rendered in, set when the row is queued (D2-9, D2-10, D2-14)

drop function newsletter_signup(text, text);
newsletter_signup(p_email text, p_source text default 'footer', p_locale text default 'ar') returns void
  -- security definer set search_path = public; grant execute to anon, authenticated
  -- exactly A-5's body, plus, after the source check:
  -- if p_locale is null or p_locale not in ('ar','en') then raise exception 'invalid_locale' using errcode = '22023';
  -- insert into signups (email, source, locale) values (v, p_source, p_locale) on conflict ((lower(trim(email)))) do nothing;
  -- Still only inserts: an existing signup keeps its locale, and nothing else changes (spec §10.2).
```
- **Why drop and create:** `create or replace` can't add a parameter, and keeping both versions would make a two-argument call ambiguous. The change is backward compatible: every existing call, positional or named (the teaser's `p_email`, `p_source` in A-9), still resolves and gets `'ar'`.
- **Sign-in code email** (Supabase Auth reads the person's language from user metadata, which D2-5 sets on first sign-in and D2-6's `saveProfile` keeps equal to `profiles.locale`):
  - `otp.html`: `{{ if eq .Data.locale "en" }}` an English block (`lang="en" dir="ltr"`) `{{ else }}` the existing Arabic block `{{ end }}`. Both show `{{ .Token }}` and no link.
  - Both subjects: `{{ if eq .Data.locale "en" }}{{ .Token }} — your Hisn sign-in code{{ else }}{{ .Token }} — رمز الدخول إلى حصن{{ end }}`.
  - Apply the same template and subjects to Auth on `hisn-dev` and `hisn-prod` (the A-1 settings).

**Needs first:** A-5.

**Blocks:** A-6 (seed locales and English event text); Abdulrahman (D1-6, D1-8 to D1-12, D1-14, D1-16); Abdullah (D2-5, D2-6, D2-8, D2-9, D2-10, D2-13, D2-14).

**Tests to write** (`supabase/tests/locale.test.sql`, as `postgres` unless stated):
- A profile inserted without `locale` has `locale = 'ar'`; `locale = 'fr'` → `throws_ok(…, '23514')`.
- After `tests.login_as(<user without profile>)`: inserting own profile with `locale = 'en'` → `lives_ok`. After `tests.login_as(<user with profile>)`: `update profiles set locale = 'en' where id = <self>` → `lives_ok`; `update profiles set is_admin = true …` and `set email = …` still → `42501`.
- An event with `title_en` and `description_en` null → `lives_ok`; an event with both set → `lives_ok`.
- An `email_deliveries` row inserted without `locale` has `'ar'`; `locale = 'fr'` → `23514`.
- A `signups` row inserted without `locale` has `'ar'`.
- As anon: `newsletter_signup('en@x.com', 'footer', 'en')` → the row has `locale = 'en'`; `newsletter_signup('ar@x.com')` → `'ar'`; `newsletter_signup(p_email => 'n@x.com', p_source => 'teaser')` → `lives_ok`, `locale = 'ar'`; `newsletter_signup('a@x.com', 'footer', 'fr')` and `newsletter_signup('a@x.com', 'footer', null)` → `throws_ok(…, '22023', 'invalid_locale')`.
- `newsletter_signup('en@x.com', 'footer', 'ar')` again → no error, still one row, `locale` still `'en'`.
- A-4's and A-5's pgTAP files pass unchanged.

**Done when:** `supabase db reset && supabase test db` passes, and in the local mail catcher a sign-in code requested with `signInWithOtp({ email, options: { data: { locale: 'en' } } })` arrives in English, and one requested with `locale: 'ar'` arrives in Arabic, each with a 6-digit code and no link.

---

## A-6 · Seed data, test fixtures and database test helpers (plan T3, T6)

**Date:** Tue 17 Nov.

**Build:** Realistic fake data covering every event state, a fixture file with the seed ids for tests, and the Vitest helpers for database tests. Also run the real-inbox sign-in test.

**Files:**
- Modify `supabase/seed.sql` (data after the `tests` schema)
- `tests/fixtures/seed.ts`
- `tests/db/helpers.ts`
- `tests/db/seed.test.ts`

**Interfaces — produces:**
```ts
// tests/fixtures/seed.ts
export const SEED = {
  admin: { id: '00000000-0000-4000-8000-0000000000a1', email: 'admin@test.local' },
  user: (n: number) => ({ id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2,'0')}`, email: `u${String(n).padStart(2,'0')}@test.local` }), // n = 1..30
  events: { open: 101, fullWithWaitlist: 102, unlimited: 103, draft: 104, cancelled: 105,
            pastWithRecording: 106, pastNoRecording: 107, closed: 108, almostFull: 109, onlineOpen: 110 },
} as const

// tests/db/helpers.ts — env from `supabase status` (SUPABASE_DB_URL, SUPABASE_JWT_SECRET, NEXT_PUBLIC_SUPABASE_URL/ANON_KEY)
export async function pgAdmin(): Promise<pg.Client>                     // connected as postgres
export function clientAs(user: { id: string; email: string }): SupabaseClient
  // JWT { sub, email, role: 'authenticated', aud: 'authenticated', exp: now + 3600 } signed HS256 with SUPABASE_JWT_SECRET
export function anonClient(): SupabaseClient
export async function createUser(opts?: { withProfile?: boolean; isAdmin?: boolean; email?: string }): Promise<{ id: string; email: string }>
export async function createEvent(opts?: { capacity?: number | null; status?: 'draft' | 'published' | 'cancelled';
  startsIn?: string; closesIn?: string | null; format?: 'in_person' | 'online' }): Promise<number>   // intervals like '7 days'
export async function addRegistration(userId: string, eventId: number,
  status?: 'registered' | 'waitlisted' | 'cancelled'): Promise<number>
```
Seed contents (all times relative to `now()` so the seed never goes stale):

| id | status | when | format | dept | capacity | rows |
|---|---|---|---|---|---|---|
| 101 open | published | +7 days | in_person | 1st | 30 | 5 registered |
| 102 fullWithWaitlist | published | +10 days | online | 2nd | 10 | 10 registered, 3 waitlisted |
| 103 unlimited | published | +14 days | in_person | 3rd | null | 2 registered |
| 104 draft | draft | +5 days | in_person | 1st | 20 | — |
| 105 cancelled | cancelled | +6 days | in_person | 2nd | 20 | 2 registered |
| 106 pastWithRecording | published | −7 days | in_person | 1st | 30 | `recording_url = 'https://youtu.be/dQw4w9WgXcQ'` |
| 107 pastNoRecording | published | −3 days | online | 4th | 30 | — |
| 108 closed | published | +2 days, closes −1 hour | in_person | 5th | 30 | 1 registered |
| 109 almostFull | published | +3 days | in_person | 4th | 30 | 25 registered |
| 110 onlineOpen | published | +4 days | online | 6th | 50 | — |

Online events get `event_private` rows `https://meet.example/<id>`. Users: admin + `u01`–`u30`; majors cycle through all codes, with `u10`, `u20`, `u30` = `OTHER` (`major_other` `'Mechanical Engineering'`, `'Physics'`, `'Law'`); levels cycle `BACHELOR`, `MASTER`, `PHD`; gender alternates `male`/`female`; `announcements_opt_in = true` for odd numbers. Signups: `s01@signup.test` … `s10@signup.test` plus `u02@test.local`. Unsubscribes: `u03@test.local` (`link`), `s02@signup.test` (`header`), `nobody@test.local` (`profile`). Event ids are inserted with `overriding system value`, then the identity sequence is reset past 1000.

Languages (columns from A-19): users whose number is divisible by 4 (`u04`, `u08`, … `u28`) have `locale = 'en'`; everyone else, including the admin, `'ar'`. Events 101, 102 and 110 have `title_en` and `description_en`; the others have none, so `/en` shows their Arabic fallback. Signup `s05@signup.test` has `locale = 'en'`; the other signups `'ar'`.

**Real-inbox test (same day):** on Abdullah's preview, request a sign-in code to your Gmail and to your `@kfupm.edu.sa` address. Record for each: seconds to arrive, inbox or junk, and whether the Arabic subject displays correctly. Repeat once from `/en/sign-in` with a new address and check the English subject and body (A-19). Post the results in the WhatsApp group.

**Needs first:** A-5, A-19; D2-5 on a preview for the inbox test.

**Blocks:** Abdulrahman (D1-8 onwards), Abdullah (D2-6 onwards).

**Tests to write** (`tests/db/seed.test.ts`):
- `clientAs(SEED.admin)` selects event `SEED.events.draft` → 1 row; `anonClient()` → 0 rows.
- Event 102 has exactly 10 `registered` and 3 `waitlisted` rows.
- `createEvent({ capacity: 1 })` returns an id > 1000; `addRegistration` on it returns an id.
- `SEED.user(4)` has `locale = 'en'` and `SEED.user(1)` has `'ar'`; event 101 has a `title_en`, event 103 has none.

**Done when:** `npm run db:reset && npm run test:db -- tests/db/seed.test.ts` passes, and the inbox results are posted.

---

## A-7 · CI database, script and E2E jobs (plan T2)

**Date:** Wed 18 Nov – Thu 19 Nov (two days: includes setting up Supabase inside GitHub Actions).

**Build:** Extend Abdulrahman's PR workflow so every pull request starts a throwaway Supabase, applies all migrations on the seed, and runs pgTAP, database, script and end-to-end tests. Also a script that writes `.env.local` from `supabase status`, used by CI and by developers.

**Files:**
- Modify `.github/workflows/pr.yml` (add jobs `db` and `e2e`)
- `scripts/ci/apply-talent.sh`, `scripts/ci/write-env.sh`
- `tests/fixtures/talent-consent-final.ar.md` (two short Arabic paragraphs, no «مؤقت») and `tests/fixtures/talent-consent-final.en.md` (their English translation, including a sentence that the Arabic text prevails; no «مؤقت»)
- Modify `package.json`: `db:reset` → `supabase db reset && bash scripts/ci/apply-talent.sh`; add `env:local` → `bash scripts/ci/write-env.sh`

**Interfaces — produces:**
- `apply-talent.sh`: for each `talent/migrations/*.sql` in name order, then `talent/seed.sql` if present: `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f <file>`. Exits 0 when the folder is empty.
- `write-env.sh`: writes `.env.local` from `supabase status -o env --override-name api.url=NEXT_PUBLIC_SUPABASE_URL --override-name auth.anon_key=NEXT_PUBLIC_SUPABASE_ANON_KEY --override-name auth.service_role_key=SUPABASE_SERVICE_ROLE_KEY --override-name auth.jwt_secret=SUPABASE_JWT_SECRET --override-name db.url=SUPABASE_DB_URL`, then appends `TALENT_SUPABASE_URL`/`TALENT_SUPABASE_ANON_KEY` (= the same local values), `TOKEN_SECRET=local-test-secret-0123456789abcdef0123`, `CRON_SECRET=local-cron`, `EMAIL_TRANSPORT=smtp`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=54325`, `SITE_URL=http://localhost:3000`, `MAIL_CATCHER_URL=http://127.0.0.1:54324`, `TALENT_FORM_OPEN=false`.
- Job `db`: `supabase/setup-cli@v1` → `supabase start` → `npm run db:reset` → `npm run env:local` → `supabase test db` → `npm run test:db` → `npm run test:scripts`.
- Job `e2e`: same start + reset + env → `npx playwright install --with-deps chromium webkit`, then two runs in sequence:
  - **Run 1 (talent form closed):** `npm run test:e2e -- --grep-invert @talent-open --pass-with-no-tests` (uses `TALENT_FORM_OPEN=false` from `.env.local`).
  - **Run 2 (talent form open):** `cp tests/fixtures/talent-consent-final.ar.md content/talent-consent/v1.ar.md && cp tests/fixtures/talent-consent-final.en.md content/talent-consent/v1.en.md` (both are needed: the form opens only when both are final, A-11) → `TALENT_FORM_OPEN=true npm run test:e2e -- --grep @talent-open --pass-with-no-tests`. Playwright's `webServer` rebuilds the app, so the copied consent is compiled in. The copy exists only inside the CI job; it is never committed. (The process environment wins over `.env.local`.)
  - Which spec belongs to which run is set in D2-16 (`talent-closed.spec.ts` → run 1, `talent-open.spec.ts` → run 2).
- Add `db` and `e2e` to the required checks on `main`.
- Until this merges, PRs with database tests include pasted local output of `supabase test db` in the description.

**Needs first:** D1-4, A-6.

**Blocks:** Abdullah (D2-16 runs in the `e2e` job).

**Tests to write:** none in code. Verification below.

**Done when:** a throwaway PR containing a deliberately broken migration (`select * from nope;`) fails in job `db` when its migrations are applied. On a fresh runner `supabase start` applies every migration itself, so the job stops at `supabase start`, before `npm run db:reset`. After reverting, all three jobs pass.

---

## A-8 · Deploy pipeline and code-consistency test (plan T2)

**Date:** Fri 20 Nov.

**Build:** On merge to `main`: migrate `hisn-dev`, then (in the `production` environment) migrate `hisn-prod`, then deploy production. A failed migration stops the deploy. Also a test that fails if the database's allowed codes drift from the data files.

**Files:**
- `.github/workflows/main.yml`
- `tests/unit/codes-match.test.ts`

**Interfaces — produces:**
- `main.yml`, `on: push: branches: [main]`:
  - job `migrate-dev`: `supabase link --project-ref ${{ secrets.DEV_PROJECT_REF }}` + `supabase db push` (secrets `SUPABASE_ACCESS_TOKEN`, `DEV_DB_PASSWORD`).
  - job `migrate-prod` (`needs: migrate-dev`, `environment: production`): same with `PROD_PROJECT_REF`, `PROD_DB_PASSWORD`.
  - job `deploy` (`needs: migrate-prod`, `environment: production`): `vercel pull --yes --environment=production --token=$VERCEL_TOKEN` → `vercel build --prod` → `vercel deploy --prebuilt --prod --token=$VERCEL_TOKEN`.
- Vercel production env (set by you): `hisn-prod` URL and keys, `TALENT_SUPABASE_URL` + `TALENT_SUPABASE_ANON_KEY` = **`hisn-talent`** URL and anon key (set after A-10 is applied there), a fresh `TOKEN_SECRET`, `EMAIL_TRANSPORT=resend`, `RESEND_API_KEY` (production key), `SITE_URL` = the private production address, `CRON_SECRET`, `TALENT_FORM_OPEN=false`, `LIBRARY_REQUIRES_SIGN_IN=false`, `NEXT_PUBLIC_SENTRY_DSN`, and `RESEND_WEBHOOK_SECRET` (added in A-18).
- Lower the Cloudflare TTL on the hisn-sa.org records to 60 s today, a day before the rehearsal (A-16, Sat 21).
- `codes-match.test.ts`: for `major_code`, `academic_level_code`, `department_code`, take the **last** `<column> in ( … )` list found across `supabase/migrations/*.sql` (by filename order), and separately across `talent/migrations/*.sql` for `major_code` and `academic_level_code`; each set must equal the codes in `data/*.json`.

**Needs first:** A-7.

**Blocks:** production deploys for everyone.

**Tests to write:**
- `codes-match.test.ts` passes on the real files.
- The same comparison on a temporary fixture migration with one extra code → fails, and the message names the extra code.

**Done when:** `npm test -- tests/unit/codes-match.test.ts` passes, and the next merge to `main` shows `migrate-dev` → `migrate-prod` → `deploy` green with the private production address updated.

---

## A-9 · Teaser data migration (plan T5)

**Date:** Mon 30 Nov (launch day), right before the domain switch in A-17. Runbook and script ready before then.

**Build:** Copy the teaser's signups into `hisn-prod` once, right before the domain switch, after freezing the old project so nothing arrives after the count. The teaser itself is **not** changed (owner decision, 27 Nov): it keeps writing to the old project until hisn-sa.org moves, and it retires with the switch.

**Files:**
- `scripts/launch/teaser-signups.sql` (the copy, run in one transaction on `hisn-prod`)
- `tests/db/teaser-signups.test.ts`
- `docs/runbooks/A-09-teaser-migration.md` (the launch-day steps)

**Interfaces:** `signups (email, source = 'import', created_at)`. Imported rows get `locale = 'ar'` from the column default (A-19).
- Addresses are normalized with `lower(trim(email))`. Malformed ones (the same check as `newsletter_signup`) are dropped and listed on the owner's terminal only. Case-duplicates keep the earliest original `created_at` (owner decisions, 27 Nov). An address already in `hisn-prod` stays as it is.
- The script needs the temp table `teaser_signups (email, created_at)` loaded from the old project, and `teaser.expected_rows` set to the old project's count. It fails, and writes nothing, unless the rows loaded equal that count and every valid address ends up in `signups`. Running it twice inserts nothing new.
- [ ] Launch day, following the runbook: save the old project's insert policy (for rollback), drop it (freeze), count the old rows, copy (`rollback` rehearsal, then `commit`), then switch the domain.
- [ ] After the switch: a submission on the teaser's `*.vercel.app` address fails. Rollback re-creates the saved policy.

**Needs first:** A-8 (`hisn-prod` migrated).

**Blocks:** A-17 (the switch).

**Tests to write** (`tests/db/teaser-signups.test.ts`, fake rows, every test rolls back):
- Normalized, one row per address, `source = 'import'`, `locale = 'ar'`, the earliest original time kept; summary `total, malformed, duplicates, unique_valid, inserted, already_in_prod`.
- Malformed addresses (`not-an-email`, `x@y`, null) are dropped, never stored, and listed.
- An address already in `hisn-prod` keeps its row.
- A loaded count different from `teaser.expected_rows` → error; no `teaser.expected_rows` → error.
- A second run inserts nothing.

**Done when:** `npm run db:reset && npm run test:db -- tests/db/teaser-signups.test.ts` passes. On launch day the `commit` run ends with `COMMIT`, its summary has `total` = the old count and `inserted + already_in_prod = unique_valid`, and a teaser submission after the freeze fails.

---

## A-16 · Domain switch rehearsal (plan T24)

**Date:** Sat 21 Nov (afternoon). It needs only the deployed new project (A-8) and the TTL lowered on Fri 20.

**Build:** Rehearse the switch and the rollback on a subdomain and time every step.

**Files:** `docs/launch-runbook.md`.

- [ ] Check whether Vercel gives a different DNS target for the new project than for the teaser project.
- [ ] In Cloudflare, `rehearsal.hisn-sa.org` CNAME → teaser project (DNS only). Add it to the teaser Vercel project; wait for SSL.
- [ ] Switch: remove from teaser project → add to new project → update the CNAME if the target differs → wait for SSL. Record minutes per step.
- [ ] Rollback: the reverse. Record minutes per step.
- [ ] Write the timed steps into `docs/launch-runbook.md`.

**Needs first:** A-8.

**Blocks:** A-17.

**Tests to write:** none.

**Done when:** `docs/launch-runbook.md` lists every step with measured minutes for switch and rollback.

---

## A-10 · Talent schema and CV bucket (plan T19)

**Changed 27 Dec:** adds `cv_path` and the private CV bucket (spec §8.9), and the one read function for people editing their own answers (spec §9.2). Major and degree codes are those of A-31.

**Build:** The `hisn-talent` table with insert-only access for the site's key, checks for submissions and withdrawals, the private export view, the upload-only bucket for CV files, and fake talent seed data for local, CI and `hisn-dev`.

**Files:**
- `talent/migrations/0001_talent.sql`, `talent/migrations/0002_cv_bucket.sql`, `talent/migrations/0003_own_entry.sql`
- `talent/seed.sql`
- `supabase/tests/talent.test.sql`, `tests/db/talent-cv.test.ts`

**Interfaces — produces:**
- `talent_entries(id bigint identity pk, user_id uuid not null, kind text not null check (kind in ('submission','withdrawal')), email text, full_name_ar text, major_code text check (major_code in (<majors codes>)), major_other text, academic_level_code text check (academic_level_code in ('DIPLOMA','BACHELOR','MASTER','PHD')), gender text check (gender in ('male','female')), answers jsonb, cv_path text, fields_version text, consent boolean, consent_version text, consent_locale text check (consent_locale in ('ar','en')), consented_at timestamptz not null default now(), created_at timestamptz not null default now())`.
- Check `talent_kind_shape`:
  - `kind = 'submission'` → `email, full_name_ar, major_code, academic_level_code, gender, answers, fields_version, consent_version` not null, `consent = true`, `jsonb_typeof(answers) = 'object'`, `pg_column_size(answers) < 20000`, and the same `major_other` rule as `profiles_major_other_chk`: `(major_code = 'OTHER' and major_other is not null and char_length(trim(major_other)) between 2 and 80) or (major_code <> 'OTHER' and major_other is null)` (the `is not null` is required; without it a null `major_other` passes).
  - `kind = 'withdrawal'` → `email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path, fields_version, consent, consent_version` all null.
  - `cv_path` is null or matches `user_id::text || '/<uuid>.pdf'`: nobody's row can point at someone else's file. Whether a submission must have a CV is decided by the fields (A-11), not here.
  - Also in `talent_kind_shape`: `consent_locale` is not null for a submission and null for a withdrawal. It records which language's consent text the person agreed on (`ar` or `en`). The Arabic text is binding; the English text is a translation that says the Arabic prevails (spec revision 2.3).
- **Bucket** `talent-cvs` (`0002_cv_bucket.sql`, an insert into `storage.buckets`): `public = false`, `file_size_limit = 5242880`, `allowed_mime_types = '{application/pdf}'`.
- **One policy** on `storage.objects`: `talent_cv_insert`, `for insert to anon with check (bucket_id = 'talent-cvs' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$')`. No select, update or delete policy, ever (HR-1).
- First prove, locally, that `createSignedUploadUrl` and the upload to that link work for `anon` with the insert policy alone. If they need a read policy, stop and decide again; don't add one.
- Index `(user_id, created_at desc)`.
- Access: `enable row level security`; `revoke all on talent_entries from anon, authenticated, public`; `grant insert on talent_entries to anon`; `grant usage on sequence talent_entries_id_seq to anon`; policy `talent_insert` `for insert to anon with check (true)`. **No select, update or delete for anyone but the owner's direct connection**, apart from the function below.
- `own_talent_entry(p_user_id uuid) returns jsonb` (`0003_own_entry.sql`): `stable`, `security definer`, `set search_path = ''`. Takes that person's latest row (`created_at desc, id desc`); a submission → `{ "answers", "fields_version", "cv_path" }`; a withdrawal or no row → null. `revoke execute … from public, authenticated; grant execute … to anon`. It returns nothing else and never more than one person. The database can't check who is asking: the server action passes the id from the verified session (A-11), and the key is never sent to a browser.
- `create schema private; revoke all on schema private from public, anon, authenticated;`
- View `private.talent_export`: `select distinct on (user_id) * from talent_entries order by user_id, created_at desc, id desc` wrapped so that rows whose latest `kind = 'withdrawal'` are excluded. Columns: `user_id, email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path, fields_version, consent_version, consent_locale, consented_at, created_at`.
- `talent/seed.sql` (fake data, never applied to `hisn-talent`): `SEED.user(1)` two submissions (older and newer), `SEED.user(2)` submission then withdrawal, `SEED.user(3)` one submission; matching `talent_submission_log` rows. Submissions of `SEED.user(1)` and `SEED.user(2)` have `consent_locale = 'ar'`; `SEED.user(3)`'s has `'en'`.
- After review: apply every file in `talent/migrations` to `hisn-talent` yourself, in order (`psql "<hisn-talent connection string>" -v ON_ERROR_STOP=1 -f talent/migrations/0001_talent.sql`, then `0002_cv_bucket.sql`, `0003_own_entry.sql` and `0004_major_text.sql`), then set its URL and anon key in Vercel production env.
- **The production talent key** (`TALENT_SUPABASE_ANON_KEY`, production only) is stored in Vercel as **Sensitive**, so nobody can read it back there, and only you hold it. Never share it or use it anywhere else: with `own_talent_entry`, whoever has it and a person's account id can read that person's answers. Previews use `hisn-dev`'s own key. If it may have leaked, replace it in Supabase and Vercel the same day.

**Needs first:** A-7 (`apply-talent.sh`), A-31 (codes).

**Blocks:** A-11, A-12, A-13, A-28.

**Tests to write** (`supabase/tests/talent.test.sql`):
- As anon, inserting a valid submission → `lives_ok`.
- As anon, `select * from talent_entries` → `throws_ok(…, '42501')`.
- As anon, `select * from private.talent_export` → `throws_ok(…, '42501')`.
- A submission with `consent = false` → `23514`; with `consent_version = null` → `23514`.
- A withdrawal with `answers = '{}'` → `23514`.
- A submission with `answers = '[]'` → `23514`.
- A submission with `consent_locale = null` → `23514`; with `consent_locale = 'fr'` → `23514`; with `'en'` → `lives_ok`. A withdrawal with `consent_locale = 'ar'` → `23514`.
- As postgres, `private.talent_export` returns exactly one row for `SEED.user(1)` (the newer submission), none for `SEED.user(2)`, one for `SEED.user(3)`.
- As anon, `own_talent_entry`: `SEED.user(1)` → the newer submission's answers; `SEED.user(2)` (withdrawn) → null; an unknown id → null; the result's keys are exactly `answers`, `cv_path`, `fields_version`. As authenticated → `42501`.
- A submission whose `cv_path` is in another user's folder → `23514`; a withdrawal with a `cv_path` → `23514`.
- `tests/db/talent-cv.test.ts`, with the anon key: a signed link for `<uuid>/<uuid>.pdf` accepts a small PDF; a file over 5 MB → refused; `image/png` → refused; a path outside the pattern → refused; then download, list, replace and delete of the uploaded file → all refused or empty, and the file is still there (checked with the service key).

**Done when:** `npm run db:reset && supabase test db && npm run test:db -- tests/db/talent-cv.test.ts` passes.

---

## A-11 · Talent fields, consent, flags and server actions (plan T19)

**Changed 27 Dec:** the provisional seven fields are replaced by the Google Form's questions; attendance, the CV upload and editing one's own old answers are added.

**Build:** The single module that defines the talent sections and fields, the versioned consent text in Arabic (binding) and English (a translation that says the Arabic prevails), the open/closed flag that can never open without final consent in both languages, the CV upload link, and the load, submit and withdraw actions in the order spec §8.6 fixes.

**Field list:** at the end of this task: the form's exact content, then each question's key, kind, option codes and `exportHeader`. If a question needs a kind that isn't below, add the kind here first.

Rules for the list:
- Same wording, options, order and sections as the form. No question added, merged or reworded. Two changes, approved by the owner: the first line of the intro, and no section for programs (its remaining question, 7, ends section ١, and the later sections are numbered ٢ to ٧).
- Left out: email, Arabic name, gender, major (question 18), degree (from the profile, HR-2); "which programs did you attend" and "event name" (recorded automatically); "can we contact you" (the announcements subscription); the CV question becomes the upload.

**Files:**
- `lib/talent/fields.ts`, `lib/talent/consent.ts`, `lib/talent/cv.ts`
- `content/talent-consent/v1.ar.md` and `content/talent-consent/v1.en.md` (placeholders containing «مؤقت»; the English one includes the sentence that the Arabic text prevails)
- Modify `lib/db/talent.ts`: add `consent_locale?: 'ar' | 'en'` and `cv_path?: string | null` to `TalentRow`, `createCvUpload` and `readOwnTalentEntry`. The insert stays exactly as it is. The comment at the top becomes: `// HR-1. The only read allowed is readOwnTalentEntry, for the signed-in person's own id. Never add .select(), another read or a read policy.`
- Modify `lib/config/flags.ts`
- `app/talent/actions.ts`
- `tests/unit/talent-fields.test.ts`, `tests/unit/talent-flags.test.ts`, `tests/db/talent-action.test.ts`
- Modify `tests/unit/talent-isolation.test.ts`: still one importer and no `.select()`; the only `rpc` name in `lib/db/talent.ts` is `own_talent_entry`

**Interfaces — produces:**
```ts
// lib/talent/fields.ts
export const FIELDS_VERSION = 'final-2'
export type Branch = 'student' | 'graduate'                    // graduate = graduates and employees
export type TalentOption = { code: string; labelKey: StringKey; exportLabel: string }   // codes append-only after launch
export type TalentField = {
  key: string; labelKey: StringKey; hintKey?: StringKey; exportHeader: string;
  kind: 'text' | 'textarea' | 'number' | 'date' | 'url' | 'single' | 'multi' | 'scale'; required: boolean;
  options?: TalentOption[]; allowOther?: boolean;              // single and multi; "other" adds free text
  onlyWhen?: { field: string; codes: string[] };               // asked, and required, only for these answers of another question
  control?: 'dropdown';                                        // single only; without it, radio buttons
  rules?: { min?: number; max?: number; minLength?: number; maxLength?: number; minItems?: number; maxItems?: number; pattern?: RegExp;
            maxByField?: { field: string; max: Record<string, number> } }   // gpa: { field: 'gpa_scale', max: { '4': 4, '5': 5, '100': 100 } }
}
export type TalentSection = { key: string; titleKey: StringKey; descriptionKey?: StringKey; branch?: Branch; fields: TalentField[] }
export const talentSections: TalentSection[]                   // in the form's order; no branch = everyone
export const BRANCH_FIELD: string                              // key of the question that picks the branch
export function branchOf(answers: Record<string, unknown>): Branch | null
export function sectionsFor(branch: Branch | null): TalentSection[]
export const talentAnswersSchema: z.ZodType<Record<string, unknown>>
// built from talentSections: checks the shared sections and the chosen branch's; strips unknown keys, the other branch's answers, and gpa when gpa_scale is NA
export function answersForEditing(stored: unknown): Record<string, unknown>
// old answers made ready for the form: unknown keys and options that no longer exist are dropped, the rest is kept

// lib/talent/cv.ts (used by the browser and the server)
export const CV_REQUIRED = true                                 // a new CV, or the one already on file
export const CV_MAX_BYTES = 5_242_880
export function cvProblem(file: { size: number; type: string }, firstBytes?: Uint8Array): 'talent.error.cv.size' | 'talent.error.cv.type' | null
// firstBytes given → must start with '%PDF-'

// lib/talent/consent.ts ('server-only')
export const CONSENT_VERSION = 'v1'
export const consentIsFinal: boolean       // false while EITHER v1.ar.md or v1.en.md contains «مؤقت»
export function consentHtml(locale: Locale): string   // that language's file: paragraphs split on blank lines, HTML-escaped, wrapped in <p>

// lib/config/flags.ts (add)
export const TALENT_FORM_OPEN = process.env.TALENT_FORM_OPEN === 'true' && consentIsFinal

// lib/db/talent.ts (add)
export async function createCvUpload(path: string): Promise<{ url: string }>   // one-time link, no overwrite; never logged
export async function readOwnTalentEntry(userId: string): Promise<{ answers: unknown; fields_version: string; cv_path: string | null } | null>
// rpc('own_talent_entry'); userId only ever comes from the verified session; never logged or cached

// app/talent/actions.ts ('use server') — the ONLY importer of lib/db/talent
type Refused = 'closed' | 'needs_profile' | 'not_attended' | 'invalid' | 'failed'
export async function loadOwnTalent(): Promise<
  { ok: true; entry: { answers: Record<string, unknown>; hasCv: boolean } | null } | { ok: false; reason: Refused }>
export async function startCvUpload(file: { size: number; type: string }): Promise<
  { ok: true; path: string; url: string } | { ok: false; reason: Refused; errors?: FieldErrors }>
export async function submitTalent(answers: unknown, cvPath: string | null, consent: boolean, locale: Locale): Promise<
  { ok: true } | { ok: false; reason: Refused; errors?: FieldErrors }>
export async function withdrawTalent(): Promise<{ ok: boolean }>
```
Every label, option and error key exists in both `ar.json` and `en.json`; the key-parity test enforces it.

`loadOwnTalent`, `startCvUpload` and `submitTalent` begin with the same checks, in this order:
1. `!TALENT_FORM_OPEN` → `closed`.
2. `getSession()`; none → `throw new Error('unauthenticated')`.
3. The caller's profile, with `supabaseProdServer()`; none → `needs_profile`. There is **no email-domain check**.
4. `rpc('has_attended')` with the caller's own session; not `true` → `not_attended` (HR-9). An error → report → `failed`, never "attended".

`loadOwnTalent` takes no arguments, so nobody can ask for someone else's answers. Then: `readOwnTalentEntry(session user id)`; null → `entry: null`; otherwise `answersForEditing(answers)` and `hasCv` (never the path); error → report without the data → `failed`.

`startCvUpload`, then: `cvProblem(file)` → `invalid` with `errors.cv`; path `<user id>/<crypto.randomUUID()>.pdf`; `createCvUpload(path)`; error → report without the link → `failed`.

`submitTalent`, then:
5. `!isLocale(locale)` → `invalid`; `consent !== true` → `invalid` with `errors.consent = 'talent.error.consent'`; `talentAnswersSchema` fails → `invalid` with `errors`; `cvPath` given but not `<the caller's id>/<uuid>.pdf` → `invalid` with `errors.cv`. `cvPath` null → use the `cv_path` from `readOwnTalentEntry(session user id)`; none there → `invalid` with `errors.cv`; the read fails → report → `failed`, nothing inserted.
6. `insertTalentEntry({ user_id, kind: 'submission', email, full_name_ar, major_code, major_other, academic_level_code, gender` — **all from the profile** `, answers: parsed, cv_path: <the new path, or the one kept>, fields_version: FIELDS_VERSION, consent: true, consent_version: CONSENT_VERSION, consent_locale: locale })`; error → `reportError(err, { level: 'error', tags: { area: 'talent' } })` → `failed`.
7. **Then** upsert `talent_submission_log { user_id, submitted_at: now, withdrawn_at: null }` with `supabaseProdService()`; error → report → `failed`.
8. `revalidatePath` for `/ar/account`, `/en/account`, `/ar/talent` and `/en/talent` → `{ ok: true }`.

The site can't check that the file arrived (HR-1): the form submits only after the upload succeeded, and the export flags a missing file.

`withdrawTalent` (allowed even when the form is closed or an attendance mark was undone): session required; `insertTalentEntry({ user_id, kind: 'withdrawal' })` **first** (no `consent_locale`), then upsert the log `withdrawn_at = now`; revalidate the same four paths; any error → `{ ok: false }`.

**Needs first:** A-10, A-22.

**Blocks:** A-12, A-27, A-28.

**Tests to write:**
- `talent-fields.test.ts`: valid student answers and valid graduate answers parse; each required field missing in its own branch fails; the other branch's answers are stripped; an unknown option code fails; "other" without text fails; unknown keys (`email`) are stripped; the sections, keys and option codes match the table above exactly, in order; no field key is a profile field (HR-2); no two fields share an `exportHeader`; `gpa` 4.1 on scale `4` fails, 4.1 on scale `5` passes, 101 on scale `100` fails, any `gpa` with `NA` is stripped; 6 skills and 4 sector interests fail; `answersForEditing` drops an unknown option and keeps the rest.
- `cvProblem`: 5,242,880 bytes passes, one more fails; `image/png` fails; first bytes `PK` with type `application/pdf` fails.
- `talent-flags.test.ts`: env `TALENT_FORM_OPEN='true'` with the placeholder consent files → `false`; with only one of the two files final → `false`; with both fixtures → `true`. `consentHtml('en')` returns the English file's paragraphs, `consentHtml('ar')` the Arabic file's.
- `tests/db/talent-action.test.ts` (flag forced open via `vi.mock('@/lib/config/flags')`):
  - flag closed → `closed` from both actions; nothing inserted, no link made.
  - no profile → `needs_profile`; profile but no attendance → `not_attended` from both actions; nothing inserted, no link made.
  - attended, profile email `someone@gmail.com` → `{ ok: true }` (no domain gate).
  - `answers` containing `email: 'attacker@x.com'` → the row's `email` is the profile's and its `answers` has no `email`.
  - a `cvPath` in another user's folder → `invalid`; `insertTalentEntry` not called.
  - `cvPath` null with no earlier submission, or after a withdrawal → `invalid` with `errors.cv`; with an earlier submission → the new row has the earlier `cv_path`.
  - `loadOwnTalent`: flag closed → `closed`; not attended → `not_attended`; no submission → `entry: null`; two submissions → the newer one's answers and `hasCv: true`, with no path in the result; after a withdrawal → `entry: null`; a second person's session never gets the first person's answers; a failed read → `failed`, and the report contains no answers.
  - call order: `insertTalentEntry` before the log upsert; `insertTalentEntry` rejects → `failed` and **no** log row.
  - `locale` `'en'` / `'ar'` stored as `consent_locale`; `'fr'` → `invalid`.
  - `withdrawTalent` → a `withdrawal` row, then `withdrawn_at`; also works with no attendance mark.

**Done when:** `npm test -- tests/unit/talent-fields.test.ts tests/unit/talent-flags.test.ts tests/unit/talent-isolation.test.ts && npm run test:db -- tests/db/talent-action.test.ts` passes.

### Talent form — exact field list (from the Google Form «قاعدة مواهب حصن»)

Source: screenshots of the live Google Form, 27 Dec 2026. Copy every label, help text and option **exactly** as written below (Arabic).
`*` = required. Decisions from A-20 and spec revision 2.5 apply (see notes in brackets).

#### Intro text (top of the form)

قاعدة مواهب حصن مفتوحة لكل من حضر فعالية من فعاليات حصن ومهتم بقطاع الصناعات الدفاعية: طلاب، وخريجين، وموظفين، وخبراء.

نرجع للقاعدة كل ما طلبت جهة كفاءات أو توفرت فرصة، ونرشّح لها الأنسب: وظائف بدوام كامل أو جزئي، وتدريب صيفي وتعاوني، وفرص بحثية، وغيرها حسب اهتمامك.

التسجيل ياخذ قرابة ١٠ دقائق. جهّز سيرتك الذاتية (PDF) ورابط حسابك في LinkedIn قبل ما تبدأ.
تقدر ترجع تعدّل بياناتك في أي وقت من نفس الرابط.

#### Page 1 — Email
- عنوان بريد إلكتروني * — **[A-20: removed, taken from the account]**

#### Section ١. البيانات الشخصية
1. الاسم الكامل بالعربي * — short text — **[A-20: from profile]**
2. الاسم الكامل بالإنجليزي * — short text — **[asked: the profile has no English name]**
3. الجنس * — radio: ذكر / أنثى — **[A-20: from profile]**
4. الجنسية * — help: «بعض الفرص في القطاع مخصصة للسعوديين» — radio: سعودي / غير سعودي
5. رقم الجوال * — help: «مثال: 0551234567» — short text
6. مدينة الإقامة الحالية * — dropdown:
   الرياض، جدة، مكة المكرمة، المدينة المنورة، الدمام، الخبر، الظهران، الأحساء، الجبيل، القطيف، حفر الباطن، الخرج، الطائف، ينبع، تبوك، أبها، خميس مشيط، القصيم، حائل، جازان، نجران، الباحة، الجوف، عرعر، مدينة أخرى داخل المملكة، خارج المملكة
6a. اكتب مدينتك * — short text — **[only for «مدينة أخرى داخل المملكة» and «خارج المملكة»; added 29 Dec 2026]**
7. كيف عرفت عن قاعدة المواهب؟ * — radio: حسابات حصن / خلال فعالية من فعاليات حصن / صديق أو زميل / الجامعة أو جهة العمل / أخرى: (text) — **[moved here from the form's section ٢, 27 Dec 2026]**

#### Section ٢. وضعك الحالي
8. وضعك الحالي * — radio: طالب دبلوم أو بكالوريوس / طالب دراسات عليا / خريج يبحث عن فرصة / موظف / صاحب عمل أو مستقل / متقاعد
   - The first two → branch «للطلاب». All others → branch «للخريجين والمهنيين».

##### Branch: ٢. وضعك الحالي: للطلاب
9. هل أنهيت التدريب الصيفي أو التعاوني؟ * — radio: لا، وأبحث عن تدريب / نعم، أنهيته / خطتي الدراسية ما فيها تدريب
10. متى تقدر تبدأ التدريب؟ * — dropdown: ربيع 2027، صيف 2027، خريف 2027، ربيع 2028، صيف 2028، خريف 2028 أو بعده، ما أبحث عن تدريب

##### Branch: ٢. وضعك الحالي: للخريجين والمهنيين
11. المسمى الوظيفي الحالي أو الأخير * — help: «بالإنجليزي إذا أمكن، مثال: Systems Engineer. وإذا ما اشتغلت قبل، اكتب: لا يوجد» — short text
12. جهة العمل الحالية أو الأخيرة * — help: «وإذا ما اشتغلت قبل، اكتب: لا يوجد» — short text
13. قطاع جهة العمل * — radio: شركة في قطاع الصناعات الدفاعية / جهة عسكرية أو أمنية / جهة حكومية أخرى / شركة في قطاع آخر / جهة أكاديمية أو بحثية / لا يوجد
14. المستوى المهني * — radio: حديث تخرج / مبتدئ (Junior) / متوسط (Mid-level) / أول أو خبير (Senior / Expert) / قيادي أو إداري (Manager فأعلى)

#### Section ٣. التعليم
Section help: «للطلاب: بيانات الدرجة اللي تدرسها حاليًا. ولغيرهم: بيانات أعلى درجة حصلت عليها.»
15. أعلى درجة علمية * — radio: دبلوم / بكالوريوس / ماجستير / دكتوراه — **[from profile, never asked; A-31 adds دبلوم to the profile]**
16. الجامعة * — dropdown:
    جامعة الملك فهد للبترول والمعادن، جامعة الملك سعود، جامعة الملك عبدالعزيز، جامعة الملك عبدالله للعلوم والتقنية (كاوست)، جامعة الإمام عبدالرحمن بن فيصل، جامعة الإمام محمد بن سعود الإسلامية، جامعة الأميرة نورة بنت عبدالرحمن، جامعة الأمير سطام بن عبدالعزيز، جامعة الملك فيصل، جامعة القصيم، جامعة أم القرى، جامعة طيبة، جامعة الملك خالد، جامعة الطائف، جامعة جدة، جامعة تبوك، جامعة حائل، جامعة جازان، جامعة نجران، جامعة الباحة، جامعة الجوف، جامعة الحدود الشمالية، جامعة حفر الباطن، جامعة المجمعة، جامعة شقراء، جامعة بيشة، الجامعة السعودية الإلكترونية، جامعة الأمير سلطان، جامعة الفيصل، جامعة الأمير محمد بن فهد، جامعة عفت، جامعة دار الحكمة، الكليات والمعاهد التقنية، كليات الهيئة الملكية بالجبيل وينبع، جامعة خارج المملكة، أخرى
17. اسم الجامعة * — short text — **[only for «أخرى» and «جامعة خارج المملكة»; changed 29 Dec 2026: it was always shown, and optional]**
18. مجال التخصص * — help: «اختر الأقرب لتخصصك، واكتب اسمه بالضبط في السؤال اللي بعده» — dropdown — **[from profile, never asked; A-31 gives the profile this list]**:
    الهندسة الكهربائية والإلكترونية، هندسة الاتصالات، الهندسة الميكانيكية، هندسة الطيران والفضاء، هندسة الحاسب، هندسة التحكم والأجهزة، الهندسة الصناعية وهندسة النظم، الهندسة الكيميائية، هندسة المواد، الهندسة المدنية، العمارة والتصميم الداخلي، هندسة أخرى، علوم الحاسب، هندسة البرمجيات، الأمن السيبراني، الذكاء الاصطناعي وعلوم البيانات، نظم وتقنية المعلومات، الجغرافيا ونظم المعلومات الجغرافية، العلوم (فيزياء، كيمياء، رياضيات، إحصاء)، إدارة الأعمال، إدارة المشاريع، سلاسل الإمداد واللوجستيات، المالية والمحاسبة، الموارد البشرية، التسويق والإعلام، القانون، اللغات والترجمة، العلوم العسكرية والأمنية، أخرى
19. اسم التخصص بالضبط * — help: «مثال: هندسة الطيران، Software Engineering» — short text — **[asked, with this help text]**
20. سنة التخرج أو التخرج المتوقع * — dropdown, newest first: 2032 down to 2000, then «قبل 2000»
21. المعدل التراكمي من * — help: «اختر «لا ينطبق» إذا ما تبي تذكر معدلك أو ما عندك معدل» — radio: 4 / 5 / 100 / لا ينطبق
22. المعدل التراكمي — help: «رقم فقط، مثال: 3.45. واتركه فاضي إذا اخترت «لا ينطبق»» — number, optional (must fit the chosen scale)

#### Section ٤. الخبرات والمهارات
23. سنوات الخبرة العملية * — help: «بعد التخرج، وبدون احتساب التدريب الصيفي والتعاوني» — radio: لا يوجد / أقل من سنة / من 1 إلى 3 سنوات / من 3 إلى 5 سنوات / من 5 إلى 10 سنوات / أكثر من 10 سنوات
24. خبرتك في القطاع الدفاعي أو العسكري * — radio: لا يوجد / تدريب فقط / عمل أقل من 3 سنوات / عمل 3 سنوات فأكثر
25. أقوى مجالات مهاراتك * — help: «اختر أقوى ٥ مجالات عندك فقط، عشان نرشحك بدقة» — checkboxes, **max 5**:
    تصميم الدوائر والإلكترونيات، الأنظمة المدمجة، الاتصالات والترددات الراديوية والرادار، الاستشعار ومعالجة الإشارات، التحكم والأتمتة، التصميم الميكانيكي والمحاكاة، التصنيع والجودة، الطيران والأنظمة الجوية، الصيانة والإصلاح والعَمرة (MRO)، المواد والكيمياء، البرمجة وتطوير البرمجيات، الذكاء الاصطناعي وتحليل البيانات، الأمن السيبراني، الشبكات والبنية التقنية، نظم المعلومات الجغرافية، هندسة النظم، إدارة المشاريع، سلاسل الإمداد والمشتريات، المالية والمحاسبة، الشؤون القانونية والعقود، الموارد البشرية، التسويق وصناعة المحتوى، الترجمة
26. البرامج والأدوات اللي تتقنها * — help: «بالإنجليزي، وافصل بينها بفاصلة. مثال: MATLAB, SolidWorks, Python, ANSYS, ArcGIS, SAP» — short text
27. الشهادات المهنية — help: «اختياري، بالإنجليزي وافصل بينها بفاصلة. مثال: PMP, CCNA, Security+» — short text, optional
28. مستواك في اللغة الإنجليزية * — radio: مبتدئ / متوسط / متقدم / بطلاقة
29. اختبار اللغة الإنجليزية * — radio: ما عندي اختبار / IELTS / TOEFL / STEP / اختبار آخر
30. درجة الاختبار — help: «رقم فقط، مثال: 6.5» — number, optional
31. لغات أخرى تتقنها — help: «اختياري» — short text, optional
32. أبرز خبراتك * — help: «الوظائف والتدريب والمشاريع والأنشطة. اذكر لكل خبرة: الجهة، ودورك، والمدة، في سطر واحد» — paragraph
33. أبرز مشروع اشتغلت عليه — help: «اختياري: وش كانت المشكلة، ووش دورك، ووش النتيجة؟» — paragraph, optional

#### Section ٥. اهتماماتك المهنية
34. نوع الفرص اللي تبحث عنها * — help: «اختر كل اللي يهمك» — checkboxes: دوام كامل (Full time) / دوام جزئي (Part time) / تدريب صيفي (Internship) / تدريب تعاوني (Co-op) / فرص بحثية (Research) / أخرى: (text)
35. المجالات اللي تهمك في القطاع * — help: «اختر ٣ كحد أقصى» — checkboxes, **max 3**:
    الأنظمة غير المأهولة والذاتية، الإلكترونيات الدفاعية والرادار، الطيران والفضاء، الأنظمة البرية، الأنظمة البحرية، الأمن السيبراني، البرمجيات والذكاء الاصطناعي، الاتصالات، الصيانة والإصلاح والعمرة، الإمداد وسلاسل التوريد، التصنيع والمواد، الأعمال والإدارة، البحث والتطوير
36. نوع الجهات اللي تفضّل تشتغل فيها * — checkboxes: جهات حكومية / شركات وطنية / شركات عالمية / شركات ناشئة / جهات بحثية وأكاديمية / ما عندي تفضيل
37. متى تقدر تبدأ العمل؟ * — help: «للوظائف بدوام كامل أو جزئي» — radio: فورًا / خلال شهر / خلال 3 أشهر / خلال 6 أشهر / بعد أكثر من 6 أشهر / ما أبحث عن وظيفة حاليًا
38. المدن اللي تقبل تشتغل فيها * — help: «اختر «أي مدينة في المملكة» إذا ما عندك مانع» — checkboxes:
    أي مدينة في المملكة، الرياض، جدة، مكة المكرمة، المدينة المنورة، الدمام، الخبر، الظهران، الأحساء، الجبيل، القطيف، حفر الباطن، الخرج، الطائف، ينبع، تبوك، أبها، خميس مشيط، القصيم، حائل، جازان، نجران، الباحة، الجوف، عرعر
39. وش هدفك المهني في القطاع؟ — help: «اختياري، في سطرين: وين تشوف نفسك، ووش الدور اللي تطمح له» — paragraph, optional

#### Section ٦. السيرة الذاتية والروابط
40. رابط حسابك في LinkedIn * — help: «مثال: https://www.linkedin.com/in/your-name» — URL
41. رابط أعمالك — help: «اختياري: GitHub أو Portfolio أو Behance» — URL, optional
42. المرفقات * — help: «ارفع ملفاتك مباشرة هنا، ولا ترسل روابط Google Drive» — **[A-20: CV upload, PDF only, max 5 MB, private storage. REQUIRED on the website (optional in the Google Form)]**

#### Section ٧. الموافقة
43. الموافقة على استخدام البيانات * — text:
    بياناتك محفوظة عند حصن، والفرز وتحليل البيانات يصير من طرفنا. ما نشارك القاعدة كاملة مع أي جهة، نشارك ملفك فقط إذا ترشّحت لفرصة تناسبك، لأغراض التدريب والتوظيف والفرص البحثية. وتقدر تطلب حذف بياناتك في أي وقت.
    ويشمل ملفك سيرتك الذاتية والفعاليات اللي حضرتها مع حصن.  ← **new line, approved**
    Checkbox: أوافق على حفظ بياناتي في قاعدة مواهب حصن، ومشاركة ملفي مع الجهات عند ترشيحي لفرصة تناسبني
44. توافق نتواصل معك بخصوص فعاليات حصن وبرامجها؟ * — نعم / لا — **[A-20: this is the announcements subscription]**

### Proposed keys, kinds, option codes and export headers

Proposed 27 Dec 2026; approved when this PR is merged. The question numbers are those of the list above. Codes are append-only after launch.

- Not in `talentSections`: 1, 3, 15 and 18 (from the profile), 42 (the CV upload, shown in section `links`), 43 (consent) and 44 (the announcements subscription).
- Lengths, the mobile format and the LinkedIn check are not in the form; the owner approved them on 27 Dec 2026. The lengths keep `answers` under the database's 20,000 bytes.
- Arabic digits typed in the mobile and number fields are converted before checking.
- "Asked only when" is `onlyWhen`: with any other answer the question is hidden, and what was written in it is not saved.
- "Dropdown" is `control: 'dropdown'`; every other `single` is radio buttons and every `multi` is checkboxes.

| No. | Section | `key` | `kind` | Required | Rules | `exportHeader` |
|---|---|---|---|---|---|---|
| 2 | `personal` | `full_name_en` | text | yes | 2–100 characters | Full name (English) |
| 4 | `personal` | `nationality` | single | yes | – | Nationality |
| 5 | `personal` | `phone` | text | yes | `05` + 8 digits, or `+` and 8–15 digits | Mobile |
| 6 | `personal` | `city` | single | yes | dropdown | City of residence |
| 6a | `personal` | `city_other` | text | yes | ≤ 200; asked only when `city` is `OTHER_KSA` or `ABROAD` | City name (if other or abroad) |
| 7 | `personal` | `heard_from` | single | yes | `allowOther` | How they heard about the database |
| 8 | `status` | `status` | single | yes | `BRANCH_FIELD`: `STUDENT_UG`, `STUDENT_PG` → `student`; the rest → `graduate` | Current status |
| 9 | `student` | `training_done` | single | yes | – | Training completed |
| 10 | `student` | `training_start` | single | yes | dropdown | Training start |
| 11 | `graduate` | `job_title` | text | yes | ≤ 200 | Current or last job title |
| 12 | `graduate` | `employer` | text | yes | ≤ 200 | Current or last employer |
| 13 | `graduate` | `employer_sector` | single | yes | – | Employer sector |
| 14 | `graduate` | `career_level` | single | yes | – | Career level |
| 16 | `education` | `university` | single | yes | dropdown | University |
| 17 | `education` | `university_other` | text | yes | ≤ 200; asked only when `university` is `ABROAD` or `OTHER` | University name (if other or abroad) |
| 19 | `education` | `major_exact` | text | yes | ≤ 200 | Exact major name |
| 20 | `education` | `graduation_year` | single | yes | dropdown | Graduation year |
| 21 | `education` | `gpa_scale` | single | yes | – | GPA scale |
| 22 | `education` | `gpa` | number | no | 0 to the chosen scale: 4, 5 or 100. Scale `NA` → the value is dropped | GPA |
| 23 | `experience` | `experience_years` | single | yes | – | Years of experience |
| 24 | `experience` | `defense_experience` | single | yes | – | Defense or military experience |
| 25 | `experience` | `skills` | multi | yes | max 5 | Strongest skills |
| 26 | `experience` | `tools` | text | yes | ≤ 200 | Software and tools |
| 27 | `experience` | `certifications` | text | no | ≤ 200 | Professional certifications |
| 28 | `experience` | `english_level` | single | yes | – | English level |
| 29 | `experience` | `english_test` | single | yes | – | English test |
| 30 | `experience` | `english_score` | number | no | min 0 | English test score |
| 31 | `experience` | `other_languages` | text | no | ≤ 200 | Other languages |
| 32 | `experience` | `experience_summary` | textarea | yes | ≤ 1500 | Main experience |
| 33 | `experience` | `top_project` | textarea | no | ≤ 1500 | Main project |
| 34 | `interests` | `opportunity_types` | multi | yes | `allowOther` | Opportunities sought |
| 35 | `interests` | `sector_interests` | multi | yes | max 3 | Sector interests |
| 36 | `interests` | `employer_types` | multi | yes | – | Preferred employers |
| 37 | `interests` | `work_start` | single | yes | – | Can start work |
| 38 | `interests` | `work_cities` | multi | yes | – | Cities they accept |
| 39 | `interests` | `career_goal` | textarea | no | ≤ 1500 | Career goal |
| 40 | `links` | `linkedin` | url | yes | `https`, on `linkedin.com`, ≤ 200 | LinkedIn |
| 41 | `links` | `portfolio` | url | no | `https`, ≤ 200 | Portfolio |

Section titles, and the branch each belongs to:

| Section | Title | `branch` |
|---|---|---|
| `personal` | ١. البيانات الشخصية | everyone |
| `status` | ٢. وضعك الحالي | everyone |
| `student` | ٢. وضعك الحالي: للطلاب | `student` |
| `graduate` | ٢. وضعك الحالي: للخريجين والمهنيين | `graduate` |
| `education` | ٣. التعليم | everyone |
| `experience` | ٤. الخبرات والمهارات | everyone |
| `interests` | ٥. اهتماماتك المهنية | everyone |
| `links` | ٦. السيرة الذاتية والروابط | everyone |

Options, in the form's order. `graduation_year` is not listed: its codes are the years, `2032` down to `2000`, then `BEFORE_2000` («قبل 2000», "Before 2000"); each year is its own label.

| `key` | Code | Option (Arabic, exact) | `exportLabel` |
|---|---|---|---|
| `nationality` | `SAUDI` | سعودي | Saudi |
| `nationality` | `NON_SAUDI` | غير سعودي | Non-Saudi |
| `city` | `RIYADH` | الرياض | Riyadh |
| `city` | `JEDDAH` | جدة | Jeddah |
| `city` | `MAKKAH` | مكة المكرمة | Makkah |
| `city` | `MADINAH` | المدينة المنورة | Madinah |
| `city` | `DAMMAM` | الدمام | Dammam |
| `city` | `KHOBAR` | الخبر | Khobar |
| `city` | `DHAHRAN` | الظهران | Dhahran |
| `city` | `AL_AHSA` | الأحساء | Al-Ahsa |
| `city` | `JUBAIL` | الجبيل | Jubail |
| `city` | `QATIF` | القطيف | Qatif |
| `city` | `HAFAR_AL_BATIN` | حفر الباطن | Hafar Al-Batin |
| `city` | `AL_KHARJ` | الخرج | Al-Kharj |
| `city` | `TAIF` | الطائف | Taif |
| `city` | `YANBU` | ينبع | Yanbu |
| `city` | `TABUK` | تبوك | Tabuk |
| `city` | `ABHA` | أبها | Abha |
| `city` | `KHAMIS_MUSHAIT` | خميس مشيط | Khamis Mushait |
| `city` | `QASSIM` | القصيم | Qassim |
| `city` | `HAIL` | حائل | Hail |
| `city` | `JAZAN` | جازان | Jazan |
| `city` | `NAJRAN` | نجران | Najran |
| `city` | `AL_BAHA` | الباحة | Al-Baha |
| `city` | `AL_JOUF` | الجوف | Al-Jouf |
| `city` | `ARAR` | عرعر | Arar |
| `city` | `OTHER_KSA` | مدينة أخرى داخل المملكة | Other city in Saudi Arabia |
| `city` | `ABROAD` | خارج المملكة | Outside Saudi Arabia |
| `heard_from` | `HISN_ACCOUNTS` | حسابات حصن | Hisn's accounts |
| `heard_from` | `HISN_EVENT` | خلال فعالية من فعاليات حصن | At a Hisn event |
| `heard_from` | `FRIEND` | صديق أو زميل | Friend or colleague |
| `heard_from` | `UNI_OR_WORK` | الجامعة أو جهة العمل | University or employer |
| `heard_from` | `OTHER` | أخرى | Other |
| `status` | `STUDENT_UG` | طالب دبلوم أو بكالوريوس | Diploma or bachelor's student |
| `status` | `STUDENT_PG` | طالب دراسات عليا | Postgraduate student |
| `status` | `GRAD_SEEKING` | خريج يبحث عن فرصة | Graduate seeking an opportunity |
| `status` | `EMPLOYED` | موظف | Employed |
| `status` | `SELF_EMPLOYED` | صاحب عمل أو مستقل | Business owner or freelancer |
| `status` | `RETIRED` | متقاعد | Retired |
| `training_done` | `NO_SEEKING` | لا، وأبحث عن تدريب | No, seeking training |
| `training_done` | `DONE` | نعم، أنهيته | Yes, completed |
| `training_done` | `NOT_IN_PLAN` | خطتي الدراسية ما فيها تدريب | Not part of my study plan |
| `training_start` | `SPRING_2027` | ربيع 2027 | Spring 2027 |
| `training_start` | `SUMMER_2027` | صيف 2027 | Summer 2027 |
| `training_start` | `FALL_2027` | خريف 2027 | Fall 2027 |
| `training_start` | `SPRING_2028` | ربيع 2028 | Spring 2028 |
| `training_start` | `SUMMER_2028` | صيف 2028 | Summer 2028 |
| `training_start` | `FALL_2028_PLUS` | خريف 2028 أو بعده | Fall 2028 or later |
| `training_start` | `NOT_SEEKING` | ما أبحث عن تدريب | Not seeking training |
| `employer_sector` | `DEFENSE_COMPANY` | شركة في قطاع الصناعات الدفاعية | Defense industry company |
| `employer_sector` | `MILITARY_SECURITY` | جهة عسكرية أو أمنية | Military or security body |
| `employer_sector` | `OTHER_GOV` | جهة حكومية أخرى | Other government body |
| `employer_sector` | `OTHER_COMPANY` | شركة في قطاع آخر | Company in another sector |
| `employer_sector` | `ACADEMIC_RESEARCH` | جهة أكاديمية أو بحثية | Academic or research body |
| `employer_sector` | `NONE` | لا يوجد | None |
| `career_level` | `FRESH` | حديث تخرج | Fresh graduate |
| `career_level` | `JUNIOR` | مبتدئ (Junior) | Junior |
| `career_level` | `MID` | متوسط (Mid-level) | Mid-level |
| `career_level` | `SENIOR` | أول أو خبير (Senior / Expert) | Senior / Expert |
| `career_level` | `MANAGER` | قيادي أو إداري (Manager فأعلى) | Manager or above |
| `university` | `KFUPM` | جامعة الملك فهد للبترول والمعادن | King Fahd University of Petroleum and Minerals |
| `university` | `KSU` | جامعة الملك سعود | King Saud University |
| `university` | `KAU` | جامعة الملك عبدالعزيز | King Abdulaziz University |
| `university` | `KAUST` | جامعة الملك عبدالله للعلوم والتقنية (كاوست) | King Abdullah University of Science and Technology |
| `university` | `IAU` | جامعة الإمام عبدالرحمن بن فيصل | Imam Abdulrahman Bin Faisal University |
| `university` | `IMSIU` | جامعة الإمام محمد بن سعود الإسلامية | Imam Mohammad Ibn Saud Islamic University |
| `university` | `PNU` | جامعة الأميرة نورة بنت عبدالرحمن | Princess Nourah bint Abdulrahman University |
| `university` | `PSAU` | جامعة الأمير سطام بن عبدالعزيز | Prince Sattam bin Abdulaziz University |
| `university` | `KFU` | جامعة الملك فيصل | King Faisal University |
| `university` | `QU` | جامعة القصيم | Qassim University |
| `university` | `UQU` | جامعة أم القرى | Umm Al-Qura University |
| `university` | `TAIBAH` | جامعة طيبة | Taibah University |
| `university` | `KKU` | جامعة الملك خالد | King Khalid University |
| `university` | `TAIF` | جامعة الطائف | Taif University |
| `university` | `UJ` | جامعة جدة | University of Jeddah |
| `university` | `UT` | جامعة تبوك | University of Tabuk |
| `university` | `UOH` | جامعة حائل | University of Hail |
| `university` | `JAZANU` | جامعة جازان | Jazan University |
| `university` | `NU` | جامعة نجران | Najran University |
| `university` | `BU` | جامعة الباحة | Al-Baha University |
| `university` | `JOUF` | جامعة الجوف | Jouf University |
| `university` | `NBU` | جامعة الحدود الشمالية | Northern Border University |
| `university` | `UHB` | جامعة حفر الباطن | University of Hafr Al Batin |
| `university` | `MU` | جامعة المجمعة | Majmaah University |
| `university` | `SU` | جامعة شقراء | Shaqra University |
| `university` | `UB` | جامعة بيشة | University of Bisha |
| `university` | `SEU` | الجامعة السعودية الإلكترونية | Saudi Electronic University |
| `university` | `PSU` | جامعة الأمير سلطان | Prince Sultan University |
| `university` | `ALFAISAL` | جامعة الفيصل | Alfaisal University |
| `university` | `PMU` | جامعة الأمير محمد بن فهد | Prince Mohammad Bin Fahd University |
| `university` | `EFFAT` | جامعة عفت | Effat University |
| `university` | `DAH` | جامعة دار الحكمة | Dar Al-Hekma University |
| `university` | `TVTC` | الكليات والمعاهد التقنية | Technical colleges and institutes |
| `university` | `RCJY` | كليات الهيئة الملكية بالجبيل وينبع | Royal Commission colleges in Jubail and Yanbu |
| `university` | `ABROAD` | جامعة خارج المملكة | University outside Saudi Arabia |
| `university` | `OTHER` | أخرى | Other |
| `gpa_scale` | `4` | 4 | 4 |
| `gpa_scale` | `5` | 5 | 5 |
| `gpa_scale` | `100` | 100 | 100 |
| `gpa_scale` | `NA` | لا ينطبق | Not applicable |
| `experience_years` | `NONE` | لا يوجد | None |
| `experience_years` | `LT_1` | أقل من سنة | Less than 1 year |
| `experience_years` | `Y1_3` | من 1 إلى 3 سنوات | 1 to 3 years |
| `experience_years` | `Y3_5` | من 3 إلى 5 سنوات | 3 to 5 years |
| `experience_years` | `Y5_10` | من 5 إلى 10 سنوات | 5 to 10 years |
| `experience_years` | `GT_10` | أكثر من 10 سنوات | More than 10 years |
| `defense_experience` | `NONE` | لا يوجد | None |
| `defense_experience` | `TRAINING` | تدريب فقط | Training only |
| `defense_experience` | `WORK_LT_3` | عمل أقل من 3 سنوات | Work, less than 3 years |
| `defense_experience` | `WORK_3_PLUS` | عمل 3 سنوات فأكثر | Work, 3 years or more |
| `skills` | `ELECTRONICS` | تصميم الدوائر والإلكترونيات | Circuit design and electronics |
| `skills` | `EMBEDDED` | الأنظمة المدمجة | Embedded systems |
| `skills` | `RF_RADAR` | الاتصالات والترددات الراديوية والرادار | Communications, RF and radar |
| `skills` | `SENSING_DSP` | الاستشعار ومعالجة الإشارات | Sensing and signal processing |
| `skills` | `CONTROL` | التحكم والأتمتة | Control and automation |
| `skills` | `MECH_DESIGN` | التصميم الميكانيكي والمحاكاة | Mechanical design and simulation |
| `skills` | `MANUFACTURING` | التصنيع والجودة | Manufacturing and quality |
| `skills` | `AVIATION` | الطيران والأنظمة الجوية | Aviation and air systems |
| `skills` | `MRO` | الصيانة والإصلاح والعَمرة (MRO) | Maintenance, repair and overhaul (MRO) |
| `skills` | `MATERIALS` | المواد والكيمياء | Materials and chemistry |
| `skills` | `SOFTWARE` | البرمجة وتطوير البرمجيات | Programming and software development |
| `skills` | `AI_DATA` | الذكاء الاصطناعي وتحليل البيانات | AI and data analysis |
| `skills` | `CYBER` | الأمن السيبراني | Cybersecurity |
| `skills` | `NETWORKS` | الشبكات والبنية التقنية | Networks and IT infrastructure |
| `skills` | `GIS` | نظم المعلومات الجغرافية | Geographic information systems |
| `skills` | `SYSTEMS_ENG` | هندسة النظم | Systems engineering |
| `skills` | `PROJECT_MGMT` | إدارة المشاريع | Project management |
| `skills` | `SUPPLY` | سلاسل الإمداد والمشتريات | Supply chain and procurement |
| `skills` | `FINANCE` | المالية والمحاسبة | Finance and accounting |
| `skills` | `LEGAL` | الشؤون القانونية والعقود | Legal affairs and contracts |
| `skills` | `HR` | الموارد البشرية | Human resources |
| `skills` | `MARKETING` | التسويق وصناعة المحتوى | Marketing and content creation |
| `skills` | `TRANSLATION` | الترجمة | Translation |
| `english_level` | `BEGINNER` | مبتدئ | Beginner |
| `english_level` | `INTERMEDIATE` | متوسط | Intermediate |
| `english_level` | `ADVANCED` | متقدم | Advanced |
| `english_level` | `FLUENT` | بطلاقة | Fluent |
| `english_test` | `NONE` | ما عندي اختبار | No test |
| `english_test` | `IELTS` | IELTS | IELTS |
| `english_test` | `TOEFL` | TOEFL | TOEFL |
| `english_test` | `STEP` | STEP | STEP |
| `english_test` | `OTHER` | اختبار آخر | Other test |
| `opportunity_types` | `FULL_TIME` | دوام كامل (Full time) | Full time |
| `opportunity_types` | `PART_TIME` | دوام جزئي (Part time) | Part time |
| `opportunity_types` | `INTERNSHIP` | تدريب صيفي (Internship) | Internship |
| `opportunity_types` | `COOP` | تدريب تعاوني (Co-op) | Co-op |
| `opportunity_types` | `RESEARCH` | فرص بحثية (Research) | Research |
| `opportunity_types` | `OTHER` | أخرى | Other |
| `sector_interests` | `UNMANNED` | الأنظمة غير المأهولة والذاتية | Unmanned and autonomous systems |
| `sector_interests` | `ELECTRONICS_RADAR` | الإلكترونيات الدفاعية والرادار | Defense electronics and radar |
| `sector_interests` | `AEROSPACE` | الطيران والفضاء | Aerospace |
| `sector_interests` | `LAND` | الأنظمة البرية | Land systems |
| `sector_interests` | `NAVAL` | الأنظمة البحرية | Naval systems |
| `sector_interests` | `CYBER` | الأمن السيبراني | Cybersecurity |
| `sector_interests` | `SOFTWARE_AI` | البرمجيات والذكاء الاصطناعي | Software and AI |
| `sector_interests` | `COMMS` | الاتصالات | Communications |
| `sector_interests` | `MRO` | الصيانة والإصلاح والعمرة | Maintenance, repair and overhaul |
| `sector_interests` | `SUPPLY` | الإمداد وسلاسل التوريد | Logistics and supply chain |
| `sector_interests` | `MANUFACTURING` | التصنيع والمواد | Manufacturing and materials |
| `sector_interests` | `BUSINESS` | الأعمال والإدارة | Business and management |
| `sector_interests` | `RND` | البحث والتطوير | Research and development |
| `employer_types` | `GOVERNMENT` | جهات حكومية | Government bodies |
| `employer_types` | `NATIONAL` | شركات وطنية | National companies |
| `employer_types` | `GLOBAL` | شركات عالمية | Global companies |
| `employer_types` | `STARTUP` | شركات ناشئة | Startups |
| `employer_types` | `RESEARCH` | جهات بحثية وأكاديمية | Research and academic bodies |
| `employer_types` | `NO_PREFERENCE` | ما عندي تفضيل | No preference |
| `work_start` | `NOW` | فورًا | Immediately |
| `work_start` | `M1` | خلال شهر | Within a month |
| `work_start` | `M3` | خلال 3 أشهر | Within 3 months |
| `work_start` | `M6` | خلال 6 أشهر | Within 6 months |
| `work_start` | `GT_M6` | بعد أكثر من 6 أشهر | After more than 6 months |
| `work_start` | `NOT_SEEKING` | ما أبحث عن وظيفة حاليًا | Not looking for a job now |
| `work_cities` | `ANY` | أي مدينة في المملكة | Any city in Saudi Arabia |
| `work_cities` | `RIYADH` | الرياض | Riyadh |
| `work_cities` | `JEDDAH` | جدة | Jeddah |
| `work_cities` | `MAKKAH` | مكة المكرمة | Makkah |
| `work_cities` | `MADINAH` | المدينة المنورة | Madinah |
| `work_cities` | `DAMMAM` | الدمام | Dammam |
| `work_cities` | `KHOBAR` | الخبر | Khobar |
| `work_cities` | `DHAHRAN` | الظهران | Dhahran |
| `work_cities` | `AL_AHSA` | الأحساء | Al-Ahsa |
| `work_cities` | `JUBAIL` | الجبيل | Jubail |
| `work_cities` | `QATIF` | القطيف | Qatif |
| `work_cities` | `HAFAR_AL_BATIN` | حفر الباطن | Hafar Al-Batin |
| `work_cities` | `AL_KHARJ` | الخرج | Al-Kharj |
| `work_cities` | `TAIF` | الطائف | Taif |
| `work_cities` | `YANBU` | ينبع | Yanbu |
| `work_cities` | `TABUK` | تبوك | Tabuk |
| `work_cities` | `ABHA` | أبها | Abha |
| `work_cities` | `KHAMIS_MUSHAIT` | خميس مشيط | Khamis Mushait |
| `work_cities` | `QASSIM` | القصيم | Qassim |
| `work_cities` | `HAIL` | حائل | Hail |
| `work_cities` | `JAZAN` | جازان | Jazan |
| `work_cities` | `NAJRAN` | نجران | Najran |
| `work_cities` | `AL_BAHA` | الباحة | Al-Baha |
| `work_cities` | `AL_JOUF` | الجوف | Al-Jouf |
| `work_cities` | `ARAR` | عرعر | Arar |

---

## A-12 · Talent export script (plan T21)

**Changed 27 Dec:** both branches' columns, attended events, contact permission and CV files. The export is for you only.
**Changed 28 Dec:** a CSV file instead of an Excel workbook, so no spreadsheet library.

**Build:** The script you run on your own machine to produce the CSV file and the CV folder you sort and nominate from.

**Who gets what (HR-3):** the export holds everyone and stays on your machine. Companies never get it, whole or in part. For each opportunity you choose the people to nominate and prepare a cleaned file for each of them, by hand; only those files are sent. The script doesn't choose people or prepare company files.

**Files:**
- `scripts/export-talent.ts`, `scripts/lib/connect.ts`
- `tests/scripts/export.test.ts`
- Add `.env.owner.local` and `talent-export-*/` to `.gitignore`

**Interfaces — produces:**
```
npx tsx scripts/export-talent.ts [--out talent-export-YYYY-MM-DD]
```
```ts
// scripts/lib/connect.ts
export async function connectTalent(): Promise<pg.Client>   // TALENT_DB_URL from .env.owner.local (env override allowed for tests)
export async function connectProd(): Promise<pg.Client>     // PROD_DB_URL, same rules
export function talentFiles(): SupabaseClient               // TALENT_SUPABASE_URL + TALENT_SERVICE_ROLE_KEY, same rules; the talent-cvs bucket
// Missing .env.owner.local and no env override → exit 1 with 'missing .env.owner.local'

// scripts/export-talent.ts
export async function exportTalent(talent: pg.Client, prod: pg.Client, files: SupabaseClient, outDir: string):
  Promise<{ rows: number; cvs: number; problems: number }>
```
- `TALENT_SERVICE_ROLE_KEY` can read every CV: it lives only in `.env.owner.local`, never in Vercel, GitHub or `lib/`.
- Output folder: `talent.csv` and `cvs/<user id>.pdf`, one CV per person (the latest submission's).
- Written with `toCsv` (`lib/csv/to-csv.ts`): UTF-8 with a byte order mark, one row per person. Columns in this order: `Email`, `Name (Arabic)`, `Major`, `Academic level`, `Gender`, one column per field in `talentSections` order using `exportHeader`, `CV file`, `Attended events`, `Can be contacted`, `Consent version`, `Consent language`, `Consented at (Riyadh)`.
- `Major` = `labelEn('majors', code)`, or `major_other` when the code is `OTHER`. `Academic level` = `labelEn('levels', code)`. `Gender` = `Male` / `Female`. `Consent language` = `Arabic` / `English`. Choices show their `exportLabel`, several joined with `', '`; "other" shows the text. A field of the other branch is empty. `Consented at` is `YYYY-MM-DD HH:mm` in Asia/Riyadh.
- `Attended events` is read from `hisn-prod` at export time: `title_en`, or `title` when there is none, with the Riyadh date, oldest first, joined with `'; '`. Only marked registrations of published events count.
- `Can be contacted`, also read then: `Yes` when `announcements_opt_in` is true and the email isn't in `email_unsubscribes`; otherwise, or with no account any more, `No`.
- `CV file`: the file's name; `none` when nothing was uploaded; `missing` when the file isn't in storage; `not a PDF` when it doesn't start with `%PDF-` (not saved). The last two count as `problems` and are printed by row number, never with personal data.
- CVs are files from strangers: open them in an up-to-date viewer, and nominate someone only with a CV that passed the check.
- Cells starting with `=`, `+`, `-` or `@` get a `'` in front, so they are never formulas.

**Needs first:** A-10, A-11, A-22.

**Blocks:** A-13 (`connect.ts`), launch checklist.

**Tests to write** (`tests/scripts/export.test.ts`, local database and storage with `talent/seed.sql`; the test uploads its own PDFs):
- The file starts with a byte order mark; the header row equals the expected list, built from A-11's table and written out in full.
- Data rows = 2 (`user(1)` latest, `user(3)`; `user(2)` withdrawn). `Consent language` is `English` for `user(3)`, `Arabic` for `user(1)`.
- A student row has the graduate columns empty, and the reverse.
- Attended events: two marked events listed in date order; an unmarked registration isn't listed; an event marked after the submission is.
- Contact: opted in → `Yes`; opted in but in `email_unsubscribes` → `No`; not opted in → `No`.
- CVs: a real PDF is saved; a missing file → `missing`; a text file declared as a PDF → `not a PDF` and not saved.
- An Arabic and an English name read back unchanged; `major_code = 'OTHER'` shows `major_other`; an answer `=1+1` reads back as `'=1+1`.

**Done when:** `npm run test:scripts -- tests/scripts/export.test.ts` passes.

---

## A-13 · Talent purge script (plan T21)

**Changed 27 Dec:** also deletes CV files, and files never submitted.
**Changed 28 Dec:** the retention period is set: 24 months after a person's last update. A purge also records the person's `talent_open` email (A-27) as `skipped` in `hisn-prod`, so it is never sent (spec §9.5).

**Build:** Deletion of talent records and their CV files: per person on request, periodic expiry after the retention period, and leftover uploads. Dry run by default.

**Files:**
- `scripts/purge-talent.ts`
- `tests/scripts/purge.test.ts`

**Interfaces — produces:**
```
npx tsx scripts/purge-talent.ts --expired [--apply]
npx tsx scripts/purge-talent.ts --user <email> [--apply]
npx tsx scripts/purge-talent.ts --orphans [--apply]
```
```ts
type Purged = { people: number; rows: number; files: number }
export async function purgeExpired(t: pg.Client, p: pg.Client, f: SupabaseClient, opts: { months: number; apply: boolean }): Promise<Purged>
export async function purgeUser(t: pg.Client, p: pg.Client, f: SupabaseClient, opts: { email: string; apply: boolean }): Promise<Purged>
export async function purgeOrphans(t: pg.Client, f: SupabaseClient, opts: { apply: boolean }): Promise<{ files: number }>
```
- `--expired` reads `TALENT_RETENTION_MONTHS` from `lib/config/retention.ts` (`24`); when `null` → print `retention not set` and exit with code `2`.
- Expired = people whose **latest** `talent_entries.created_at < now() - <months> months`. Delete everything in their CV folder (`<user id>/`), all their `talent_entries` rows, then their `talent_submission_log` rows in `hisn-prod`.
- `--user`: `user_id`s with any submission where `lower(email) = normalized`, or the account with that email (it may have uploads and no submission); delete their folder, rows and log rows.
- `--orphans`: files older than 24 hours whose path is in no `talent_entries.cv_path`.
- Files are deleted **through the storage API** (`talentFiles()`, A-12). Deleting `storage.objects` rows in SQL leaves the files behind. Files go first, so a failure in between leaves rows that a second run finds again.
- Without `--apply`: print what would be deleted (people, rows, files), change nothing. With `--apply`: one transaction per database; print `deleted …`.

**Needs first:** A-10, A-12 (`scripts/lib/connect.ts`).

**Blocks:** nobody.

**Tests to write** (`tests/scripts/purge.test.ts`, local database and storage):
- The CLI with `--expired` while the constant is `null` → exit code `2`, stdout contains `retention not set`.
- `purgeExpired(…, { months: 1, apply: false })` after back-dating `user(3)`'s row by 2 months → 1 person, 1 row, 1 file; row and file still exist.
- Same with `apply: true` → `user(3)`'s rows, files and log row gone; `user(1)`'s untouched.
- `purgeUser(…, { email: 'U01@test.local', apply: true })` → only `user(1)`'s 2 rows, all their files and log row deleted.
- `purgeOrphans`: an unreferenced file from 2 days ago is deleted; one from an hour ago and a referenced one stay.

**Done when:** `npm run test:scripts -- tests/scripts/purge.test.ts` passes.

---

## A-18 · Bounce and complaint webhook (decision of 12 Nov on signups)

**Changed 27 Dec:** a bounce or complaint also turns off the announcements choice, because the export reads it as contact permission, and is always recorded as such, because the talent email (A-27) skips those addresses.

**Build:** Resend calls our endpoint when an email hard-bounces or is reported as spam. The address goes into `email_unsubscribes`, so it is never mailed again and bounces stop hurting the sending domain.

**Files:**
- `supabase/migrations/<timestamp>_suppress_email.sql`, `supabase/tests/suppress.test.sql`
- `lib/email/webhook.ts`
- `app/api/webhooks/resend/route.ts`
- `tests/unit/resend-webhook.test.ts`, `tests/db/resend-webhook.test.ts`

**Interfaces — produces:**
```ts
// lib/email/webhook.ts
export type ResendEvent = { type: string; data: { to: string[]; bounce?: { type?: string } } }
export function suppressionFor(e: ResendEvent): { emails: string[]; source: 'bounce' | 'complaint' } | null
// 'email.bounced' with data.bounce.type === 'Permanent' → { emails: data.to.map(normalizeEmail), source: 'bounce' }
// 'email.complained' → { emails: data.to.map(normalizeEmail), source: 'complaint' }
// anything else, including transient bounces → null
// Check the bounce payload against Resend's webhook docs on the day; if the field name differs, keep the rule:
// permanent bounces only.

// app/api/webhooks/resend/route.ts
export async function POST(req: Request): Promise<Response>
// raw body + headers 'svix-id', 'svix-timestamp', 'svix-signature' → new Webhook(serverEnv().RESEND_WEBHOOK_SECRET).verify(…)
//   (package `svix`); failure → new Response(null, { status: 400 })
// suppressionFor(event) → for each email: supabaseProdService().rpc('suppress_email', { p_email, p_source })
//   → new Response(null, { status: 200 }); a database error → 500, so Resend tries again
```
- SQL `suppress_email(p_email text, p_source text) returns void`, `service_role` only; `p_source` is `bounce` or `complaint`, anything else → `22023`. In one transaction: insert into `email_unsubscribes`, **on conflict set `source`** (an earlier `link`, `header` or `profile` would hide the bounce from A-27); then `announcements_opt_in = false` on the profile with that email.
- Resend dashboard (production key): add webhook `https://<private production address>/api/webhooks/resend` for events `email.bounced` and `email.complained`; put its signing secret in Vercel production env as `RESEND_WEBHOOK_SECRET`. Update the URL to `https://hisn-sa.org/api/webhooks/resend` at the switch (A-17).

**Needs first:** A-3 (`bounce`/`complaint` sources), A-8.

**Blocks:** launch checklist.

**Tests to write:**
- `resend-webhook.test.ts`:
  - `suppressionFor({ type: 'email.bounced', data: { to: ['A@x.com'], bounce: { type: 'Permanent' } } })` deep-equals `{ emails: ['a@x.com'], source: 'bounce' }`.
  - same with `bounce: { type: 'Transient' }` → `null`.
  - `{ type: 'email.complained', data: { to: ['b@x.com'] } }` → `{ emails: ['b@x.com'], source: 'complaint' }`.
  - `{ type: 'email.delivered', data: { to: ['c@x.com'] } }` → `null`.
- `tests/db/resend-webhook.test.ts` (sign test payloads with `svix` using a test secret):
  - bad signature → status `400`; no row.
  - valid permanent bounce for `x@test.local` → status `200`; row `{ email: 'x@test.local', source: 'bounce' }`; `announcementAudience()` no longer contains it.
  - same event delivered twice → still one row, status `200`.
  - a bounce for an address already unsubscribed with source `link` → the source becomes `bounce`.
  - a complaint from a profile with `announcements_opt_in = true` → it becomes `false`.

**Done when:** `npm test -- tests/unit/resend-webhook.test.ts && supabase test db && npm run test:db -- tests/db/resend-webhook.test.ts` passes, and an email from production to `bounced@resend.dev` produces a `bounce` row.

---

## A-14 · Admin CSV exports (plan T18)

**Date:** Fri 27 Nov.

**Build:** Two downloads for the admin: one event's registrations, and all accounts («عموم المسجّلين») regardless of announcement consent. Both open correctly in Excel.

**Files:**
- `lib/csv/to-csv.ts`
- `app/admin/export/[kind]/route.ts`
- `tests/unit/csv.test.ts`, `tests/db/exports.test.ts`

**Interfaces — produces:**
```ts
// lib/csv/to-csv.ts
export function toCsv(rows: Record<string, string | number | null>[], columns: { key: string; header: string }[]): string
// '﻿' + header line + rows; lines joined with '\r\n'; null → ''; a cell (header or value, numbers included)
// starting with = + - @ tab or \r gets a ' in front, so Excel reads it as text, not a formula (formula
// injection, P-1); then a value containing , " \r or \n is wrapped in double quotes with inner quotes doubled

// app/admin/export/[kind]/route.ts
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }): Promise<Response>
// kind ∈ 'event-registrations' (requires ?event=<id>) | 'all-accounts'; anything else → 404
// not admin → 403 (no redirect); Content-Type 'text/csv; charset=utf-8';
// Content-Disposition attachment; filename="registrations-<id>.csv" | "accounts-<YYYY-MM-DD>.csv"
```
- Reads with `supabaseProdServer()` (the admin's own session; admin policies grant access).
- **Admin is Arabic only**, so both exports are Arabic whatever language the people in them use: header text via `t('ar', …)`, labels via `label(file, code, 'ar')`, dates via `formatRiyadh(…, 'ar')`.
- `event-registrations` columns (header text from `ar.json`): name, email, major (Arabic label, or `major_other` for `OTHER`), academic level (Arabic label), gender (ذكر/أنثى), status (Arabic label), registered at (`formatRiyadh(created_at, 'datetime', 'ar')`), waitlist position (number for waitlisted rows, else empty). Rows ordered: registered by `created_at`, then waitlisted by position, then cancelled.
- `all-accounts` columns: name, email, major, academic level, gender, announcements opt-in (نعم/لا), created at (Riyadh).

**Needs first:** D1-13 (`requireAdmin` pattern), D1-7 (`formatRiyadh`).

**Blocks:** nobody.

**Tests to write:**
- `csv.test.ts`:
  - `toCsv([{ a: 'x' }], [{ key: 'a', header: 'A' }]).startsWith('﻿')`.
  - Arabic `'عبدالعزيز'` appears unchanged.
  - Value `a,b` → `"a,b"`; value `say "hi"` → `"say ""hi"""`; `null` → empty field.
  - Formula injection, one test each: `=1+1` → `'=1+1`; `+966…` → `'+966…`; `-2+3` → `'-2+3`; `@SUM(A1)` → `'@SUM(A1)`;
    `\t=1+1` → `'\t=1+1`; `\r=1+1` → `"'\r=1+1"` (quoted for the CR). Also applied to numbers and headers; the same
    characters anywhere but first are left alone.
- `tests/db/exports.test.ts`:
  - as a non-admin user → status `403`.
  - as admin, `all-accounts` includes a profile with `announcements_opt_in = false` (e.g. `u02@test.local`).
  - as admin, `event-registrations?event=102` → 13 data rows; the first waitlisted row's position column = `1`.
  - `kind = 'nope'` → `404`.

**Done when:** `npm test -- tests/unit/csv.test.ts && npm run test:db -- tests/db/exports.test.ts` passes, and both files open in Excel with Arabic intact.

---

## A-15 · Sentry and launch preparation (plan T22, T24)

**Date:** Sat 28 Nov.

**Build:** Sentry for client and server with request bodies, replays and form fields excluded. Replace the body of `reportError` so critical sign-in failures alert you. Then prepare production for the switch.

**Files:**
- `instrumentation-client.ts` (the browser; Turbopack ignores `sentry.client.config.ts`), `sentry.server.config.ts`, `sentry.edge.config.ts`, `instrumentation.ts`
- `lib/monitoring/scrub.ts` (built, with its test)
- Modify `lib/monitoring/report.ts` (body only; signature unchanged)
- Modify `next.config.ts` (`withSentryConfig`: source maps), `.github/workflows/main.yml` (the build step gets `SENTRY_AUTH_TOKEN` from the `production` environment; the DSN alone is in Vercel) and `app/[locale]/error.tsx` (reports what broke in the browser)
- `tests/unit/sentry-scrub.test.ts`, `tests/unit/report.test.ts`, `tests/unit/sentry-config.test.ts`

**Interfaces — produces:**
```ts
// lib/monitoring/scrub.ts
export function scrubEvent<E extends { request?: { data?: unknown; cookies?: unknown; headers?: Record<string, string> }; extra?: Record<string, unknown> }>(e: E): E
// keeps only what is known to be safe: of extra only `route`, of the headers only User-Agent, no local variables, no
// cookies or body; an error on the talent form keeps its type and stack, and only our own fixed messages
export function scrubBreadcrumb, scrubSpan // requests and page changes only; no query string, CV path or key
export const sentryPrivacy // all of it as Sentry.init options

// lib/monitoring/report.ts (same signature as D2-5)
export function reportError(err: unknown, opts: { level: 'fatal' | 'error'; tags?: Record<string, string> }): void
// Sentry.captureException(err, { level: opts.level, tags: opts.tags })
```
- Every `Sentry.init`: `{ dsn, tracesSampleRate: 0.1, ...sentryPrivacy }`, the spread last. No Replay, console-log, Supabase or extra-error-data integration, whatever Sentry's setup checklist recommends; `sentry-scrub.test.ts` fails otherwise. Version 11 has no `sendDefaultPii`: without `sentryPrivacy.dataCollection` it collects bodies, headers, inserted rows and local variables by default.
- Sentry alert rules: `level:fatal AND alert:sign-in` → email you immediately; other errors → daily digest.

**Launch preparation (same day):**
- [ ] Paste final department copy and hero content into `ar.json`; set `HERO_IMAGE` if cleared.
- [ ] Approve the English: review the developers' drafts in `en.json` (including the English department copy and hero content) and remove «مؤقت» from each string you approve. `npm run check:content` passes (it scans both files); make `check:content` a required check (remove `continue-on-error`).
- [ ] Production env reviewed against spec §5.4.
- [ ] Prepare the bug-bash checklist for Sun 29 from spec §17 and share it in the WhatsApp group.

**Needs first:** D2-5.

**Blocks:** launch checklist.

**Tests to write:**
- `sentry-scrub.test.ts`: an event with `request.data = { email: 'a@b.com' }`, `request.cookies = 'x'`, `headers.cookie = 'y'`, `extra.answers = {…}`, `extra.route = '/talent'` → `request.data`, `cookies`, `headers.cookie` and `extra.answers` removed; `extra.route` kept. A breadcrumb with an upload link → its query string and the CV's path removed. (Written, with the talent cases.)
- `report.test.ts` (mock `@sentry/nextjs`): `reportError(new Error('x'), { level: 'fatal', tags: { alert: 'sign-in' } })` → `captureException` called with `{ level: 'fatal', tags: { alert: 'sign-in' } }`.

**Done when:** `npm test -- tests/unit/sentry-scrub.test.ts tests/unit/report.test.ts` passes, and a test `fatal` event from the preview reaches your email.

---

## A-17 · Bug bash and launch (plan T24)

**Date:** set by you, after A-30. Launch waits until every talent task is done (27 Dec); read the days below as day 1 and day 2.

- [ ] **Sun 29:** run the bug bash with Abdulrahman and Abdullah on the private production address. Triage issues labelled `launch`.
- [ ] **Mon 30:** work through spec §17 one item at a time:
  - the talent key gets permission denied reading `talent_entries` and `private.talent_export`, and can't download or list `talent-cvs` (run with the production anon key);
  - each developer account has no access to Hisn Prod, Hisn Talent or production env vars (check each member list);
  - run `scripts/export-talent.ts` and open the file in Excel.
- [ ] The sign-in email's template in both Supabase projects is the current `supabase/templates/otp.html` (`docs/launch-runbook.md`, "Sign-in email").
- [ ] Right before the switch: copy the teaser's signups into `hisn-prod` (A-9, `docs/runbooks/A-09-teaser-migration.md`): freeze the old project, count, copy, counts match.
- [ ] Before the switch: sign-in limits per visitor (`SUPABASE_SECRET_KEY` in Vercel production env, then IP address forwarding in Supabase), following `docs/launch-runbook.md`.
- [ ] Switch hisn-sa.org following `docs/launch-runbook.md`. Set `SITE_URL=https://hisn-sa.org` in Vercel production env and redeploy.
- [ ] After that deploy, with English hidden: run `scripts/launch/arabic-sign-in-codes.sql` once on `hisn-prod` (`docs/launch-runbook.md`, Switch step 8). Then an account made in English gets its sign-in code in Arabic.
- [ ] Both languages: `https://hisn-sa.org/` redirects to `/ar`; `/en` pages read left to right and the language switcher keeps you on the same page; `/admin` and `/door` stay Arabic.
- [ ] Send one real announcement to the team, with at least one team account set to English on `/account`: the Arabic and the English versions arrive in the right inboxes. Press Gmail's own unsubscribe button; confirm the row in `email_unsubscribes`.
- [ ] Update the Resend webhook URL to `https://hisn-sa.org/api/webhooks/resend`; send one email to `bounced@resend.dev` → a `bounce` row appears in `email_unsubscribes`.
- [ ] Attendance, on real phones (iPhone Safari and Android): a door scan, an online QR scan, a typed code, a manual mark.
- [ ] Door team: add a volunteer at `/admin/door-team`; on their own phone they open `/door`, mark someone by name and by scan, and `/admin` sends them away. Then remove them.
- [ ] Talent: an attendee with a Gmail account gets the "your talent form is open" email once and submits with a CV → success; once from `/en/talent` → success, and the row has `consent_locale = 'en'` (read through your own connection). An account that never attended is refused. Then purge the test entries (A-13).
- [ ] Confirm the flush cron is running (Vercel → Cron Jobs) and `hisn@kfupm.edu.sa` receives mail.

**Needs first:** A-16, D2-16, A-30, all `launch` issues closed.

**Done when:** every box in spec §17 is checked.

---

## A-20 · Spec revision 2.4 and task files

**Build:** The decisions of 27 Dec 2026 in the spec, the plan, the task files and `CLAUDE.md`. Docs only.

**Done when:** the PR is merged. The Google Form's field table is added to A-11 when its content arrives, in its own docs PR. That PR also carries spec revision 2.5, which changes some of these decisions: returning people edit their old answers instead of starting from an empty form.

---

## A-21 · Dialog fix from #56

**Build:** #56's `ConfirmDialog` fix on its own. Next keeps recent pages alive, so a dialog left open on a hidden page (after pressing Back) makes the page on show unusable. `main` has this today on the account page.

**Files:** `components/ConfirmDialog.tsx`, `tests/unit/confirm-dialog.test.tsx`, both from branch `dev1/D1-17-talent-form`.

**Needs first:** nothing.

**Blocks:** A-28.

**Tests to write:** #56's three: the modal closes when its page is hidden, closes when it unmounts, and opens again if the page comes back still open. See them fail on `main` first.

**Done when:** `npm test -- tests/unit/confirm-dialog.test.tsx` passes.

---

## A-22 · Attendance database and codes (spec §7.12)

**Build:** The attendance mark, the functions that set and clear it, `has_attended()`, and the signed tokens and one-minute codes.

**Files:**
- `supabase/migrations/<timestamp>_attendance.sql`, `supabase/tests/attendance.test.sql`
- Modify `lib/tokens/sign.ts`; create `lib/attendance/code.ts`
- `tests/unit/attendance-code.test.ts`; extend the token tests

**Interfaces — produces:**
- `registrations.attended_at timestamptz null`, `registrations.attended_via text null check (attended_via in ('door','online','manual'))`.
- Checks: `(attended_at is null) = (attended_via is null)`; `attended_at is null or status = 'registered'`.
- Trigger, before update on `registrations`: when the new `status` isn't `registered`, clear both columns. So `cancel_my_registration` and `cancel_registration_by_id` stay as they are.
- Functions, `security definer`, each locking the event row first like D2-9's; the first matching answer wins:
  - `check_in(p_registration_id bigint, p_version int, p_event_id bigint) returns text`: `not_found` (no such registration) → `wrong_event` → `not_registered` (status or version doesn't match) → `not_open` → `already` → `checked_in`. Open: event published, in person, from 3 hours before `starts_at` until `ends_at`. Sets `door`.
  - `mark_attended(p_registration_id bigint) returns text`: `not_found` / `not_registered` / `not_open` / `already` / `marked`. Any format; event published; from 3 hours before `starts_at`, no end. Sets `manual`.
  - `unmark_attended(p_registration_id bigint) returns text`: `not_found` / `not_marked` / `unmarked`.
  - These three are granted to `authenticated` and raise `42501` when `is_admin()` is false.
  - `check_in_online(p_event_id bigint, p_user_id uuid) returns text`: `not_registered` / `not_open` / `already` / `checked_in`. Open: event published, online, from `starts_at` until 15 minutes after `ends_at` (a scan made during the event may be confirmed just after it). Sets `online`. **`service_role` only:** the database can't check the code, so a person who could call this directly could mark themselves.
  - `has_attended() returns boolean`: the caller has a `registered` row with `attended_at` set, for a `published` event. Granted to `authenticated`, not `anon`.
- `already` never changes the first time or method.
```ts
// lib/tokens/sign.ts: TokenPayload gains
  | { kind: 'checkin'; sub: string; ver: number }      // registration id and version; no expiry (the event may move)
  | { kind: 'event_qr'; sub: string }                  // event id; no expiry; the screen checks the event's time
  | { kind: 'attend_pass'; sub: string; exp: number }  // event id; 15 minutes; only ever in an httpOnly cookie
// lib/attendance/code.ts ('server-only')
export function attendanceCode(eventId: number, at: Date): string   // 8 digits, one per event and minute, from TOKEN_SECRET (HMAC-SHA256)
export function isCurrentCode(eventId: number, input: string, at: Date): boolean
// this minute's or the previous one's; accepts spaces and Eastern Arabic digits; constant-time comparison
```

**Needs first:** A-20.

**Blocks:** A-11, A-12, A-23 to A-27.

**Tests to write:**
- `attendance.test.sql`: every answer of every function; each time window's edges; a non-admin calling the three admin functions → `42501`; `authenticated` calling `check_in_online` → `42501`; a direct update of `attended_at` by a user or the admin through the API changes nothing; cancelling clears the mark; registering again and scanning the old version → `not_registered`; a waitlisted person can't be marked; `has_attended()` false before, true after, false after undo and for a cancelled event.
- `attendance-code.test.ts`: same minute → same code; next minute → different; valid through the next minute, invalid after; another event's code invalid; `'١٢٣٤ ٥٦٧٨'` accepted when `12345678` is; 7 digits, letters and empty → false.
- Tokens: each new kind verifies only as itself; a tampered one fails; an `attend_pass` past `exp` → `expired`.

**Done when:** `supabase test db && npm test -- tests/unit/attendance-code.test.ts` passes.

---

## A-23 · Registrations list with "mark attended" (spec §7.11, §7.12)

**Build:** The on-screen registrations list for one event, which doesn't exist yet (only its CSV does), with the manual mark and undo. Arabic only.

**Files:** `app/admin/events/[id]/registrations/page.tsx`, `components/admin/RegistrationsTable.tsx`, `app/admin/attendance-actions.ts`, a link from `app/admin/events/[id]/page.tsx`, `tests/unit/registrations-table.test.tsx`, `tests/db/attendance-actions.test.ts`.

**Interfaces — produces:**
```ts
// app/admin/attendance-actions.ts ('use server'); every action calls requireAdmin() first, then the caller's own client
export async function markAttended(registrationId: number): Promise<{ result: 'marked' | 'already' | 'not_registered' | 'not_open' | 'not_found' }>
export async function unmarkAttended(registrationId: number): Promise<{ result: 'unmarked' | 'not_marked' | 'not_found' }>
```
- Columns: name, email, major, level, gender, status, registered at, waitlist position, attendance (time and method, or the button). Same order as the CSV (A-14). A search box by name or email. A line "N of M attended".
- Undo asks first (`ConfirmDialog`) and says that the talent form closes for this person if this was their only event.
- The button shows only for registered people, from 3 hours before the start.

**Needs first:** A-22.

**Blocks:** A-29.

**Tests to write:** a non-admin is turned away from the page and both actions; mark → the row shows «يدوي» and the count goes up; undo → back; waitlisted and cancelled rows have no button; two quick clicks → one mark; search narrows the list; more than 1000 registrations are all listed.

**Done when:** `npm test -- tests/unit/registrations-table.test.tsx && npm run test:db -- tests/db/attendance-actions.test.ts` passes.

---

## A-24 · Door scanner (spec §7.12)

**Build:** The check-in page for an in-person event: the phone's camera reads each attendee's QR and shows the answer. Arabic only.

**Files:** `app/admin/events/[id]/check-in/page.tsx`, `components/admin/DoorScanner.tsx`, `lib/attendance/decode.ts`, `app/admin/attendance-actions.ts` (add), a link from the event page, `tests/unit/door-scanner.test.tsx`; extend `tests/db/attendance-actions.test.ts`.

**Interfaces — produces:**
```ts
// app/admin/attendance-actions.ts (add)
export async function checkIn(eventId: number, scanned: string): Promise<{
  result: 'checked_in' | 'already' | 'wrong_event' | 'not_registered' | 'not_open' | 'not_found' | 'invalid'; name?: string; at?: string }>
// verifyToken(scanned, 'checkin') fails → 'invalid', nothing written; name only for 'checked_in' and 'already'
// lib/attendance/decode.ts (browser)
export function decodeQr(frame: ImageData): string | null    // package `jsqr`: Safari on iPhone has no built-in QR reader
```
- Rear camera; keeps scanning after each answer. The same code isn't sent again within 5 seconds.
- Each answer: large text, an icon and a colour, read out by screen readers; the name in `<Bdi>`.
- Camera refused or missing → says so and links to the registrations list (A-23).
- The camera stops when the page is left or hidden. No frame ever leaves the phone.

**Needs first:** A-22, A-23.

**Blocks:** launch.

**Tests to write:** the action's answers for a valid, repeated, other-event, cancelled, tampered and `cancel`-kind code; a non-admin is refused; the component (camera and decoder mocked) shows each answer, sends one request for a code held in view, and shows the fallback when the camera is refused.

**Done when:** the tests pass, and on a preview an iPhone (Safari) and an Android phone each check in a printed QR and one on another phone's screen.

---

## A-25 · Personal QR on the account page and in emails (spec §7.12)

**Build:** Each in-person registration's own QR, on `/account` and in the confirmation and "you have a seat" emails.

**Files:** `lib/attendance/qr.ts`, `components/account/CheckInQr.tsx`, `components/account/MyEvents.tsx`, `lib/account/queries.ts`, `lib/email/{render,send,types}.ts`, `lib/email/templates/parts.tsx`, strings, and their tests.

**Interfaces — produces:**
```ts
// lib/attendance/qr.ts ('server-only', package `qrcode`)
export async function qrSvg(text: string): Promise<string>
export async function qrPng(text: string): Promise<Buffer>
// OutgoingEmail.attachments entries become { filename: string; content: string | Buffer; contentId?: string }
```
- The QR holds only `signToken({ kind: 'checkin', sub, ver })`: no name, no email.
- Account page: shown for registered, in-person events that haven't ended; dark on white with a quiet margin, at least 240 px, with a text label. Never for a waitlist place.
- Email: an inline image (`contentId`), because many mail apps block `data:` images. Below it: a link to `/{locale}/account` for when images are off. Check the inline-image field names in Resend's and Nodemailer's docs on the day.
- Online events: no QR on the page or in the email.

**Needs first:** A-22.

**Blocks:** launch.

**Tests to write:** the PNG decodes (`jsqr`) to a token that verifies as `checkin` with the right id and version; the account page shows a QR for a registered in-person event and none for online, waitlisted or ended ones; both emails, in both languages, carry the image and the account link for an in-person event and neither for an online one; the `.ics` is still attached.

**Done when:** the tests pass, and a real confirmation email shows a scannable QR in Gmail (web and phone) and on an iPhone.

---

## A-26 · Online QR screen, short code and attendance page (spec §7.12)

**Build:** The private screen a Hisn team member shows during an online event, and the page where an attendee confirms after scanning or typing the code. Both languages.

**Files:**
- `app/[locale]/attend/screen/page.tsx`, `components/attendance/QrScreen.tsx`, `app/api/attend/screen/route.ts`
- `app/api/attend/route.ts`
- `app/[locale]/events/[id]/attend/page.tsx`, `components/attendance/AttendForm.tsx`, `app/events/[id]/attend-actions.ts`
- A "copy the QR screen link" button on `app/admin/events/[id]/page.tsx`, for online events
- Links to the attendance page from the event page and `/account`; `lib/routing/missing.ts`; strings; tests

**Interfaces — produces:**
```ts
// GET /[locale]/attend/screen?t=<event_qr token>: the event's title, the QR and the 8-digit code (4 + 4), changing every minute
// GET /api/attend/screen?t=…  → { state: 'open', code, qr /* svg */, nextAt } | { state: 'before' | 'ended' }; bad token → 404; no-store
// GET /api/attend?e=<event id>&c=<code>&l=<locale>   (what the QR holds)
//   current code, event under way → httpOnly, Secure, SameSite=Lax cookie with an attend_pass for 15 minutes
//   always redirects to /{l}/events/{e}/attend; records nothing (HR-5)
// app/events/[id]/attend-actions.ts ('use server')
export async function confirmAttendance(eventId: number, code: string | null): Promise<
  { result: 'checked_in' | 'already' | 'not_registered' | 'not_open' | 'wrong_code' | 'signed_out' }>
```
- **Screen:** no sign-in needed; whoever has the link can show it. Works only for a published online event, from `starts_at` to `ends_at`; before and after it says so and shows no code. No name, count or other personal data. Not indexed, and linked from nowhere public.
- **Attendance page:** signed out → sign-in link with `returnTo` back here. Not registered → says so, links to the event. A valid pass → "confirm attendance". No pass → the code field (`inputMode="numeric"`), which also covers people watching on their phone.
- **`confirmAttendance`:** session first; then a valid pass for this event, or `isCurrentCode`; otherwise `wrong_code` and **no database call**. Then `check_in_online` with the service key and the session's own user id, never one from the browser. Clears the cookie on success.
- A typed code counts only while the event is running; a pass until it expires.

**Needs first:** A-22, A-25 (`qrSvg`).

**Blocks:** A-29.

**Tests to write:**
- Screen: a tampered token or a `checkin` token → 404; before, during and after the event; an in-person or cancelled event shows no code; the response holds only the listed keys.
- Scan: a current code sets the cookie and writes nothing to the database; an old code sets no cookie; `l=fr` goes to `/ar`; the redirect never leaves the site.
- Confirm: a pass works after the code has changed; another event's pass → `wrong_code`; a wrong code → `wrong_code` and the registration row is unchanged; the previous minute's code works; signed out, not registered, waitlisted and already confirmed each give their own answer.
- The page in `/ar` and `/en`: the code field accepts Eastern Arabic digits; errors sit beside it.

**Done when:** the tests pass, and on a preview a phone scans the QR off a shared screen, signs in with a new code, and is marked as attended.

---

## A-27 · "Your talent form is open" email (spec §10.7)

**Build:** One email per person after their first attended event ends, sent by the existing cron.

**Files:** `supabase/migrations/<timestamp>_talent_open.sql`, `supabase/tests/talent_open.test.sql`, `lib/email/{types,subject,render,outbox}.ts`, `lib/email/templates/{ar,en}/TalentOpen.tsx`, `app/api/cron/flush-email/route.ts`, strings, `tests/db/talent-open.test.ts`; extend the template tests.

**Interfaces — produces:**
- `email_deliveries.kind` also allows `talent_open`; unique index on `(lower(trim(email))) where kind = 'talent_open'`: the database itself allows one per person.
- `queue_talent_open(p_limit int) returns setof bigint` (registration ids), `service_role` only. For each person, the registration of the earliest-ended event they attended, when that event is published and has ended, and there is no `talent_submission_log` row, no earlier `talent_open` delivery, and no `email_unsubscribes` row with source `bounce` or `complaint`. Any other unsubscribe is ignored. The locale is `profiles.locale`. On conflict do nothing.
- Cron, in this order: `flushStale()`; then, only when `TALENT_FORM_OPEN`, `sendTalentOpen()` (`lib/email/talent-open.ts`): `queue_talent_open(100)`, then the queued `talent_open` rows whose next attempt is due. An error in the second part is reported and never stops the first.
- `talent_open` is not one of the outbox's transactional kinds: only `sendTalentOpen` sends it, so never while the form is closed. Just before each attempt, a person who now has a log row, or an address that has bounced or complained → `skipped`.
- **Valid attendance** is checked just before each attempt: a marked registration of a published event that has ended. None left → a row that can't have gone out is deleted, so another mark queues the person afresh; one that may have (its `batch_key` is set) is held and tried again only under its own key. The queued event no longer counts but another does → the row moves to that one.
- **Changed 28 Dec:** a temporary failure stays `queued` for the next attempt, 3 in all, at about 10 minutes, 2 hours and 12 hours after queueing (`email_deliveries.attempts`, counted before sending), all under one idempotency key and none after 23 hours; any other failure is final (spec §10.7).
- `TalentOpenProps = { name: string; event: EventEmailData; talentUrl: string }`, `talentUrl` = `{SITE_URL}/{locale}/talent`. No unsubscribe header: it isn't an announcement.

**Needs first:** A-11 (`TALENT_FORM_OPEN`), A-22. A-18 supplies the bounce and complaint rows.

**Blocks:** A-29.

**Tests to write:**
- SQL: attended and ended → queued once; a second run → nothing; a second attended event → nothing; not ended, not attended, cancelled event → nothing; submitted or withdrawn → nothing; unsubscribed by `link` or `profile` → queued; `bounce` or `complaint` → nothing; marked after the event ended → queued; two runs at the same time → one row.
- Cron: flag closed → nothing queued; flag open → queued, then sent by the next run; a failure in the talent part leaves the other emails sent.
- Submitted between queueing and sending → `skipped`.
- Retries: temporary → sent by a later attempt under the same key; 3 attempts at most, at about 10 minutes, 2 hours and 12 hours and at no other run; rows waiting never hold up new ones; permanent → no retry; bounced, complained or submitted since → `skipped`; a lost answer, a stopped run or two runs at once → never two emails.
- Mark undone or event cancelled since queueing → nothing sent; marked again → sent, once; after a lost answer → only under the same key.
- English hidden (`SITE_LOCALES`) → Arabic, with the `/ar` link.
- Both templates: `dir`, the subject, the link's language; an Arabic name inside the English email is wrapped.

**Done when:** `supabase test db && npm run test:db -- tests/db/talent-open.test.ts` passes.

---

## A-28 · Final talent form (spec §7.7; replaces D1-17)

**Build:** `/[locale]/talent` with the Google Form's sections and branches, the CV upload, the attendance gate, and old answers ready to edit for returning people, reusing #56's finished parts.

**Take from #56** (branch `dev1/D1-17-talent-form`), with their tests: `TalentArea` (sign-in link, per-user key), `TalentJoin` (returning person, withdraw; its resubmit from an empty form becomes edit), `SuccessScreen`, the consent region and checkbox, the read-only profile block, `loadProfileAndTalent`, the error, focus and double-submit handling, and the `talent.*` strings that still apply. **Leave:** `lib/talent/stand-ins.ts`, the fixture's seven provisional fields, the flat field rendering and its label keys. Don't merge #56; close it once this task is merged, with a link to this task's PR.

**Files:** `app/[locale]/talent/{page,TalentArea,TalentForm,TalentJoin,SuccessScreen,SectionFields,CvUpload}.tsx`, `lib/account/queries.ts`, strings, `components/home/TalentBand.tsx` and the talent copy that says anyone can join, `tests/unit/talent-form.test.tsx`, `tests/unit/talent-page.test.tsx`.

- States: form closed → «يفتح قريبًا»; signed out → sign-in link; signed in, not attended → "opens after you attend an event" and a link to the events; attended → the form; submitted or withdrawn → #56's status view, which shows whatever the attendance.
- **Edit** (submitted, form open, attended): `loadOwnTalent()` when the person presses it, then the form with every old answer filled in and the consent unticked. While loading, a loading state; `failed` → an error with "try again", never an empty form. After a withdrawal, joining again starts empty. The answers never go into the page's first HTML, the URL, storage or logs.
- One section per step, in the form's order, with next and back, a progress line, and focus on each step's heading. Next checks that step only. Changing the branch drops the other branch's answers. Answers stay in memory only: never in the URL, storage or logs.
- Choices are radio buttons and checkboxes in a `fieldset`; the long lists (`control: 'dropdown'`: city, university, training start, graduation year) are dropdowns; "other" opens a text field.
- Above the form, read-only: the profile, and whether the person is subscribed to announcements ("can we contact you"), with a link to the account.
- **CV:** a file input for PDFs. `cvProblem` with the first bytes as soon as a file is chosen; on submit `startCvUpload`, then `PUT` to the link with progress, then `submitTalent` with the path. An upload that already succeeded isn't repeated when only the submit fails; choosing another file uploads again. It is required. When one is on file (`hasCv`), the step says so and offers to replace it; without a new file, `submitTalent` gets `null` and no upload starts. The file itself is never shown.
- The browser needs the `hisn-talent` storage address to be reachable; no key is ever sent to it.

**Needs first:** A-11, A-21.

**Blocks:** A-29.

**Tests to write:** #56's tests that still apply, plus: each state above; a student never sees a graduate section, and the reverse; switching branch drops the old answers from what is sent; next is blocked by that step's errors only; every option of every question renders, in the form's order, in both languages; no control for email, Arabic name, major, level, gender, programs, event name or contact (HR-2), and there is one for the English name and one for the exact major; the four dropdowns are `select`s; edit fills in every kind of field from `loadOwnTalent`, the consent stays unticked, and a failed load shows the error and no form; with a CV on file, saving starts no upload and sends `null`, and a new file is uploaded and sent; a first submission without a CV is blocked; a 6 MB file, a PNG and a fake PDF are refused before any request; upload failure keeps every answer; submit failure doesn't upload twice; `not_attended` from the server shows its message; `/en` shows the English consent, then the binding Arabic one.

**Done when:** `npm test -- tests/unit/talent-form.test.tsx tests/unit/talent-page.test.tsx` passes; on a preview, a submission with a CV against `hisn-dev` succeeds in both languages at 320 px and on a desktop; #56 is closed.

---

## A-29 · Full journey test (replaces #54's skipped talent test)

**Build:** One Playwright journey from registration to a submitted talent form, in the `@talent-open` run.

**Files:** `tests/e2e/talent-journey.spec.ts`, `tests/fixtures/cv.pdf` (a small, fake PDF).

- **Online:** a new person with a `…@gmail.test` address registers for an online event under way (created by the test) → `/ar/talent` says it opens after attending → a second browser opens the private screen link → the person types a wrong code (nothing changes), then the shown one, and confirms → the test moves the event's end into the past and calls the cron with `CRON_SECRET` → the "your talent form is open" email arrives → its link opens the form → student branch, a CV, consent, submit → success → `/ar/account` shows submitted → edit shows the old answers; one is changed and saved without a new CV → the cron again → no second email.
- **Backup:** the admin marks a second person in the registrations list → that person fills the graduate branch on `/en/talent`.
- **Refused:** a person who never attended sees no form.
- The door scan needs a camera: it is covered by A-24's tests and the real-phone check in A-17.

**Needs first:** D2-16 (#54 merged), A-23, A-26, A-27, A-28.

**Blocks:** A-30.

**Done when:** both `e2e` runs are green in CI (the run-2 command is in A-7).

---

## A-30 · Final consent and privacy text (was "Floating"; plan T23)

**Build:** The final texts, before launch. The form is already open in production and stays open (29 Dec).

**Files:** `content/talent-consent/v1.ar.md`, `content/talent-consent/v1.en.md`, the privacy and talent strings in `lib/i18n/ar.json` and `lib/i18n/en.json`.

- [ ] Replace `content/talent-consent/v1.ar.md` with the founder's text (binding) and `v1.en.md` with its English translation, which you draft and the founder approves, and which states that the Arabic text prevails. No «مؤقت» in either.
- [ ] The consent keeps the text of question 43 in A-11: the database is never shared; a person's file (answers, CV and attended events) is shared only when they are nominated for an opportunity.
- [ ] The privacy page says the same: attendance marks, CVs, who sees them (companies only for people nominated to them), and deletion (spec §7.10).
- [ ] Approve the talent, attendance and email strings in both languages; `npm run check:content` passes.
- [ ] `hisn-talent` has all four migrations; its URL and anon key are in Vercel production env; the service key is only in `.env.owner.local`.
- [ ] `TALENT_SUPABASE_ANON_KEY` in Vercel production env is marked **Sensitive**, and only you hold it (A-10).
- [ ] A-10 to A-13, A-15, A-18, A-20 to A-29 and A-31 are merged; #56 is closed.

**Needs first:** every task in the build order; A-15; the founder's text and their approval of the English translation.

**Blocks:** A-17 (launch).

**Done when:** on the private production address, an attendee submits with a CV, and `export-talent` shows the row and the file. Then purge the test entry.

---

## A-31 · Profile: دبلوم and the form's majors (spec revision 2.5)

**Build:** The profile's degree list gains دبلوم, and its majors become the talent form's list (question 18). Before launch only: after it, codes are append-only.

**Files:**
- `data/academic-levels.json`, `data/majors.json`
- `supabase/migrations/<timestamp>_profile_lists.sql`, `supabase/seed.sql`
- `components/hero/HeroMosaic.tsx` (its bricks show majors by code)
- `tests/unit/labels.test.ts`, `supabase/tests/profile_lists.test.sql`, and any test that uses a removed code or a changed label

**Degrees**, in this order: `DIPLOMA` دبلوم / Diploma (new), then `BACHELOR`, `MASTER`, `PHD`, unchanged.

**Majors**, in the form's order. Codes that keep their meaning keep their name; Arabic labels are the form's, exactly:

| Code | Arabic | English |
|---|---|---|
| `EE` | الهندسة الكهربائية والإلكترونية | Electrical and Electronics Engineering |
| `TELE` | هندسة الاتصالات | Telecommunications Engineering |
| `ME` | الهندسة الميكانيكية | Mechanical Engineering |
| `AE` | هندسة الطيران والفضاء | Aerospace Engineering |
| `CE` | هندسة الحاسب | Computer Engineering |
| `CIE` | هندسة التحكم والأجهزة | Control and Instrumentation Engineering |
| `IE` | الهندسة الصناعية وهندسة النظم | Industrial and Systems Engineering |
| `CHE` | الهندسة الكيميائية | Chemical Engineering |
| `MATE` | هندسة المواد | Materials Engineering |
| `CIVE` | الهندسة المدنية | Civil Engineering |
| `ARCH` | العمارة والتصميم الداخلي | Architecture and Interior Design |
| `ENG_OTHER` | هندسة أخرى | Other Engineering |
| `CS` | علوم الحاسب | Computer Science |
| `SWE` | هندسة البرمجيات | Software Engineering |
| `SEC` | الأمن السيبراني | Cybersecurity |
| `AIDS` | الذكاء الاصطناعي وعلوم البيانات | Artificial Intelligence and Data Science |
| `IS` | نظم وتقنية المعلومات | Information Systems and Technology |
| `GIS` | الجغرافيا ونظم المعلومات الجغرافية | Geography and Geographic Information Systems |
| `SCI` | العلوم (فيزياء، كيمياء، رياضيات، إحصاء) | Sciences (Physics, Chemistry, Mathematics, Statistics) |
| `BA` | إدارة الأعمال | Business Administration |
| `PM` | إدارة المشاريع | Project Management |
| `SCM` | سلاسل الإمداد واللوجستيات | Supply Chain and Logistics |
| `FIN` | المالية والمحاسبة | Finance and Accounting |
| `HR` | الموارد البشرية | Human Resources |
| `MKT` | التسويق والإعلام | Marketing and Media |
| `LAW` | القانون | Law |
| `TRANS` | اللغات والترجمة | Languages and Translation |
| `MIL` | العلوم العسكرية والأمنية | Military and Security Sciences |
| `OTHER` | أخرى | Other |

**Existing profiles** (test accounts; nobody has registered yet), changed in the same migration, before the new check is added:

| Old code | Becomes |
|---|---|
| `MARE` | `ENG_OTHER` |
| `PHYS`, `CHEM`, `MATH`, `STAT` | `SCI` |
| `ACC` | `FIN` |
| `ECON` | `OTHER`, `major_other` = «الاقتصاد» |
| `IRPS` | `OTHER`, `major_other` = «العلاقات الدولية والعلوم السياسية» |

- The migration drops the two old checks, moves the rows, then adds the new checks, in one transaction. Removing codes breaks the expand-only rule; it is allowed once, here, because the site hasn't launched. For the minutes between the migration and the deploy, the old page can offer a code the database refuses.
- «أخرى» keeps its required free text on the profile.
- The seed uses the new codes and at least one `DIPLOMA`.
- Every major brick on the home page still has a code that exists and a name that fits in both languages.

**Needs first:** nothing.

**Blocks:** A-10 (its codes must equal these files).

**Tests to write:**
- `labels.test.ts`: both lists equal the tables above, in order; `OTHER` is last.
- `profile_lists.test.sql`: a profile with `DIPLOMA` and one with `TELE` → `lives_ok`; `MARE` → `23514`.
- `codes-match.test.ts` and `tests/db/seed.test.ts` pass unchanged: files, checks and seed agree.

**Done when:** `npm run db:reset && supabase test db && npm test && npm run test:db` passes, and the profile and the home page are checked on a preview in both languages.

---

**If you're stuck:** after 30 minutes on the same problem, push a draft PR with what you have and the question in its description, ask Abdulrahman or Abdullah for a second pair of eyes in the WhatsApp group, and move to the next task marked ⇄. Pushing a draft branch early always beats waiting. For dashboard or account issues (Supabase, Vercel, Resend), open the provider's support chat the same day rather than waiting.
