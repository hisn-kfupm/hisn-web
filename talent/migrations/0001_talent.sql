-- A-10 · The talent database (spec §9.2). Lives in hisn-talent; local, CI and hisn-dev hold a copy with fake data.
-- The owner applies talent/migrations to hisn-talent by hand, in order. One transaction each: a failure changes nothing.
-- HR-1: the site's key (anon) only adds rows. Never add a select, update or delete policy or grant.
-- Allowed codes must equal data/majors.json and data/academic-levels.json (tests/unit/codes-match.test.ts).
begin;

create table public.talent_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null,   -- the account's id in hisn-prod; another database, so no foreign key
  kind text not null check (kind in ('submission', 'withdrawal')),
  email text,
  full_name_ar text,
  major_code text check (major_code in (
    'EE', 'TELE', 'ME', 'AE', 'CE', 'CIE', 'IE', 'CHE', 'MATE', 'CIVE', 'ARCH', 'ENG_OTHER',
    'CS', 'SWE', 'SEC', 'AIDS', 'IS', 'GIS', 'SCI',
    'BA', 'PM', 'SCM', 'FIN', 'HR', 'MKT', 'LAW', 'TRANS', 'MIL', 'OTHER'
  )),
  major_other text,
  academic_level_code text check (academic_level_code in ('DIPLOMA', 'BACHELOR', 'MASTER', 'PHD')),
  gender text check (gender in ('male', 'female')),
  answers jsonb,
  cv_path text,
  fields_version text,
  consent boolean,
  consent_version text,
  consent_locale text check (consent_locale in ('ar', 'en')),
  consented_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- A check passes when it is null, so every column a submission needs is tested with `is not null` or `is true`
  constraint talent_kind_shape check (
    (
      kind = 'submission'
      and email is not null
      and full_name_ar is not null
      and major_code is not null
      and (
        (major_code = 'OTHER' and major_other is not null and char_length(trim(major_other)) between 2 and 80)
        or (major_code <> 'OTHER' and major_other is null)
      )
      and academic_level_code is not null
      and gender is not null
      and answers is not null
      and jsonb_typeof(answers) = 'object'
      and pg_column_size(answers) < 20000
      -- the person's own folder in talent-cvs, so no row can point at someone else's file
      and (
        cv_path is null
        or cv_path ~ ('^' || user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
      )
      and fields_version is not null
      and consent is true
      and consent_version is not null
      and consent_locale is not null
    )
    or (
      kind = 'withdrawal'
      and num_nonnulls(email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path,
                       fields_version, consent, consent_version, consent_locale) = 0
    )
  )
);

create index talent_entries_user_id_created_at_idx on public.talent_entries (user_id, created_at desc);

-- Access: Supabase grants everything on new public tables and sequences to the API roles, so take it all back first.
-- service_role too: it skips row-level security, and only the owner's direct connection may read (spec §9.2).
alter table public.talent_entries enable row level security;
revoke all on public.talent_entries from public, anon, authenticated, service_role;
revoke all on sequence public.talent_entries_id_seq from public, anon, authenticated, service_role;
grant insert on public.talent_entries to anon;
grant usage on sequence public.talent_entries_id_seq to anon;

create policy talent_insert on public.talent_entries
  for insert to anon
  with check (true);

-- The export view: each person's latest row, without the people whose latest row is a withdrawal -----------------
-- Read by scripts/export-talent through the owner's direct connection. The API doesn't expose this schema.
create schema private;
revoke all on schema private from public, anon, authenticated, service_role;

create view private.talent_export as
select user_id, email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path,
       fields_version, consent_version, consent_locale, consented_at, created_at
from (
  select distinct on (user_id) *
  from public.talent_entries
  order by user_id, created_at desc, id desc
) as latest
where kind = 'submission';

revoke all on private.talent_export from public, anon, authenticated, service_role;

commit;
