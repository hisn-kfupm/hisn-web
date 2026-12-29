-- A-10 · Talent schema: who can do what, the row checks, the export view and own_talent_entry (spec §9.2).
-- Needs talent/migrations and talent/seed.sql, which `npm run db:reset` applies. The bucket is tests/db/talent-cv.test.ts.
-- u01–u03 are SEED.user(1)–(3). Ids ending in a10x are used only here; talent_entries has no foreign key to profiles.
begin;
select plan(77);

-- A valid submission as JSON; each check below changes one thing in it. pg_temp functions are gone after the test.
create function pg_temp.submission(p_change jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'user_id', '00000000-0000-4000-8000-00000000a101', 'kind', 'submission', 'email', 'talent1@test.local',
    'full_name_ar', 'مستخدم تجريبي', 'major_code', 'EE', 'major_other', null, 'academic_level_code', 'BACHELOR',
    'gender', 'male', 'answers', '{"city": "DHAHRAN"}'::jsonb, 'cv_path', null, 'fields_version', 'final-1',
    'consent', true, 'consent_version', 'v1', 'consent_locale', 'ar') || p_change
$$;

create function pg_temp.withdrawal(p_change jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('user_id', '00000000-0000-4000-8000-00000000a101', 'kind', 'withdrawal') || p_change
$$;

-- Inserts the way the site does: named columns, no returned row.
create function pg_temp.add(p_row jsonb) returns void language sql as $$
  insert into public.talent_entries (user_id, kind, email, full_name_ar, major_code, major_other, academic_level_code,
                                     gender, answers, cv_path, fields_version, consent, consent_version, consent_locale)
  select r.user_id, r.kind, r.email, r.full_name_ar, r.major_code, r.major_other, r.academic_level_code,
         r.gender, r.answers, r.cv_path, r.fields_version, r.consent, r.consent_version, r.consent_locale
  from jsonb_to_record(p_row) as r(user_id uuid, kind text, email text, full_name_ar text, major_code text,
    major_other text, academic_level_code text, gender text, answers jsonb, cv_path text, fields_version text,
    consent boolean, consent_version text, consent_locale text)
$$;

-- What anon can and can't do ------------------------------------------------------------------------------------
select tests.login_anon();

select lives_ok($$select pg_temp.add(pg_temp.submission())$$, 'anon can insert a valid submission');
select lives_ok($$select pg_temp.add(pg_temp.withdrawal())$$, 'anon can insert a withdrawal');
select throws_ok($$select * from public.talent_entries$$, '42501', null, 'anon cannot read talent_entries');
select throws_ok(
  $$insert into public.talent_entries (user_id, kind) values ('00000000-0000-4000-8000-00000000a101', 'withdrawal') returning id$$,
  '42501', null, 'anon cannot get an inserted row back');
select throws_ok($$update public.talent_entries set email = 'x@test.local'$$, '42501', null, 'anon cannot update talent_entries');
select throws_ok($$delete from public.talent_entries$$, '42501', null, 'anon cannot delete from talent_entries');
select throws_ok($$truncate public.talent_entries$$, '42501', null, 'anon cannot empty talent_entries');
select throws_ok($$select * from private.talent_export$$, '42501', null, 'anon cannot read private.talent_export');
select throws_ok($$select last_value from public.talent_entries_id_seq$$, '42501', null, 'anon cannot read how many entries there are');

-- authenticated and the service key get nothing at all: only the owner's direct connection reads
select tests.login_as('00000000-0000-4000-8000-000000000001');
select throws_ok($$select * from public.talent_entries$$, '42501', null, 'a signed-in person cannot read talent_entries');
select throws_ok($$select pg_temp.add(pg_temp.withdrawal())$$, '42501', null, 'a signed-in person cannot insert into talent_entries');
select throws_ok($$select * from private.talent_export$$, '42501', null, 'a signed-in person cannot read private.talent_export');
select throws_ok($$select public.own_talent_entry('00000000-0000-4000-8000-000000000001')$$, '42501', null,
  'a signed-in person cannot run own_talent_entry, even for themselves');
select tests.logout();

set local role service_role;
select throws_ok($$select * from public.talent_entries$$, '42501', null, 'the service key cannot read talent_entries');
select throws_ok($$select * from private.talent_export$$, '42501', null, 'the service key cannot read private.talent_export');
select throws_ok($$select public.own_talent_entry('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'the service key cannot run own_talent_entry');
reset role;

-- The policies, exactly: one insert policy on the table and one on the files, both for anon
select is((select relrowsecurity from pg_class where oid = 'public.talent_entries'::regclass), true, 'talent_entries has row-level security');
select results_eq(
  $$select policyname::text collate "default", cmd collate "default", roles::text collate "default" from pg_policies where schemaname = 'public' and tablename = 'talent_entries'$$,
  $$values ('talent_insert', 'INSERT', '{anon}')$$,
  'the only policy on talent_entries is talent_insert, for anon');
select results_eq(
  $$select policyname::text collate "default", cmd collate "default", roles::text collate "default" from pg_policies where schemaname = 'storage' and tablename = 'objects'$$,
  $$values ('talent_cv_insert', 'INSERT', '{anon}')$$,
  'the only policy on storage.objects is talent_cv_insert, for anon');
select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'talent-cvs'$$,
  $$values (false, 5242880::bigint, array['application/pdf'])$$,
  'talent-cvs is private, 5 MB at most, PDF only');
select has_index('public', 'talent_entries', 'talent_entries_user_id_created_at_idx', array['user_id', 'created_at'], 'entries are indexed by person and time');

-- What a submission needs ---------------------------------------------------------------------------------------
select tests.login_anon();

select throws_ok(format('select pg_temp.add(pg_temp.submission(%L))', jsonb_build_object(c, null)), '23514', null,
  'a submission without ' || c || ' is refused')
from unnest(array['email', 'full_name_ar', 'major_code', 'academic_level_code', 'gender', 'answers', 'fields_version',
                  'consent', 'consent_version', 'consent_locale']) as c;

select throws_ok($$select pg_temp.add(pg_temp.submission('{"consent": false}'))$$, '23514', null, 'consent = false is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"consent_locale": "fr"}'))$$, '23514', null, 'consent_locale fr is refused');
select lives_ok($$select pg_temp.add(pg_temp.submission('{"consent_locale": "en"}'))$$, 'consent_locale en is accepted');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"kind": "other"}'))$$, '23514', null, 'an unknown kind is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"academic_level_code": "NOPE"}'))$$, '23514', null, 'an unknown degree is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"gender": "other"}'))$$, '23514', null, 'an unknown gender is refused');

select throws_ok($$select pg_temp.add(pg_temp.submission('{"answers": []}'))$$, '23514', null, 'answers must be an object, not a list');
select throws_ok(
  $$select pg_temp.add(pg_temp.submission(jsonb_build_object('answers', jsonb_build_object('a', repeat('x', 20000)))))$$,
  '23514', null, 'answers of 20,000 bytes or more are refused');
select lives_ok(
  $$select pg_temp.add(pg_temp.submission(jsonb_build_object('answers', jsonb_build_object('a', repeat('x', 19900)))))$$,
  'answers just under 20,000 bytes are accepted');

select throws_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "NOPE"}'))$$, '23514', null, 'an unknown major is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "OTHER"}'))$$, '23514', null, 'OTHER without its text is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "OTHER", "major_other": " x "}'))$$, '23514', null, 'OTHER with one letter is refused');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"major_other": "Physics"}'))$$, '23514', null, 'major_other with a listed major is refused');
select lives_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "OTHER", "major_other": "Physics"}'))$$, 'OTHER with its text is accepted');
select lives_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "ENG_OTHER", "major_other": "Mining"}'))$$, 'ENG_OTHER with its text is accepted');
select lives_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "ENG_OTHER"}'))$$, 'ENG_OTHER without it is accepted: older profiles');
select throws_ok($$select pg_temp.add(pg_temp.submission('{"major_code": "ENG_OTHER", "major_other": " x "}'))$$, '23514', null, 'ENG_OTHER with one letter is refused');

-- The CV's path: only a PDF in the person's own folder
select lives_ok(
  $$select pg_temp.add(pg_temp.submission('{"cv_path": "00000000-0000-4000-8000-00000000a101/11111111-1111-4111-8111-111111111111.pdf"}'))$$,
  'a cv_path in the person''s own folder is accepted');
select throws_ok(format('select pg_temp.add(pg_temp.submission(%L))', jsonb_build_object('cv_path', path)), '23514', null, 'refused cv_path: ' || why)
from (values
  ('00000000-0000-4000-8000-00000000a102/11111111-1111-4111-8111-111111111111.pdf', 'another person''s folder'),
  ('00000000-0000-4000-8000-00000000a101/cv.pdf', 'not a uuid'),
  ('00000000-0000-4000-8000-00000000a101/11111111-1111-4111-8111-111111111111.png', 'not a .pdf'),
  ('x/00000000-0000-4000-8000-00000000a101/11111111-1111-4111-8111-111111111111.pdf', 'something before the folder'),
  (E'00000000-0000-4000-8000-00000000a101/11111111-1111-4111-8111-111111111111.pdf\n', 'something after the name')
) as v(path, why);

-- A withdrawal carries nothing else -----------------------------------------------------------------------------
select throws_ok(format('select pg_temp.add(pg_temp.withdrawal(%L))', change), '23514', null,
  'a withdrawal with ' || (select string_agg(k, ', ') from jsonb_object_keys(change) as k) || ' is refused')
from unnest(array[
  '{"email": "talent1@test.local"}', '{"full_name_ar": "مستخدم تجريبي"}', '{"major_code": "EE"}', '{"major_other": "Physics"}',
  '{"academic_level_code": "BACHELOR"}', '{"gender": "male"}', '{"answers": {}}',
  '{"cv_path": "00000000-0000-4000-8000-00000000a101/11111111-1111-4111-8111-111111111111.pdf"}',
  '{"fields_version": "final-1"}', '{"consent": true}', '{"consent_version": "v1"}', '{"consent_locale": "ar"}'
]::jsonb[]) as change;

-- own_talent_entry: one person's latest answers -----------------------------------------------------------------
select is(public.own_talent_entry('00000000-0000-4000-8000-000000000001') -> 'answers' ->> 'city', 'DHAHRAN',
  'own_talent_entry gives the newer of two submissions');
select is((select array_agg(k order by k) from jsonb_object_keys(public.own_talent_entry('00000000-0000-4000-8000-000000000001')) as k),
  array['answers', 'cv_path', 'fields_version'], 'and nothing but answers, cv_path and fields_version');
select is(public.own_talent_entry('00000000-0000-4000-8000-000000000002'), null, 'null after a withdrawal');
select is(public.own_talent_entry('00000000-0000-4000-8000-00000000a1ff'), null, 'null for an unknown id');
select is(public.own_talent_entry(null), null, 'null for no id');
select tests.logout();

select results_eq(
  $$select prosecdef, provolatile::text collate "default", proconfig collate "default" from pg_proc where oid = 'public.own_talent_entry(uuid)'::regprocedure$$,
  $$values (true, 's', array['search_path=""'])$$,
  'own_talent_entry is stable, security definer, with an empty search_path');

-- private.talent_export, as postgres ----------------------------------------------------------------------------
select results_eq(
  $$select user_id, answers ->> 'city' collate "default", consent_locale collate "default" from private.talent_export
    where user_id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003')
    order by user_id$$,
  $$values ('00000000-0000-4000-8000-000000000001'::uuid, 'DHAHRAN', 'ar'), ('00000000-0000-4000-8000-000000000003'::uuid, 'RIYADH', 'en')$$,
  'the export has u01''s newer submission and u03''s, and not u02, who withdrew');
select columns_are('private', 'talent_export', array['user_id', 'email', 'full_name_ar', 'major_code', 'major_other',
  'academic_level_code', 'gender', 'answers', 'cv_path', 'fields_version', 'consent_version', 'consent_locale',
  'consented_at', 'created_at'], 'the export has the columns of the spec');

-- Two rows in the same instant: the later id wins, in both places. Then a new submission after a withdrawal counts.
insert into public.talent_entries (user_id, kind, created_at) values ('00000000-0000-4000-8000-000000000003', 'withdrawal',
  (select max(created_at) from public.talent_entries where user_id = '00000000-0000-4000-8000-000000000003'));
select is((select count(*)::int from private.talent_export where user_id = '00000000-0000-4000-8000-000000000003'), 0, 'a withdrawal at the same instant hides the submission from the export');
select is(public.own_talent_entry('00000000-0000-4000-8000-000000000003'), null, 'and from own_talent_entry');
select pg_temp.add(pg_temp.submission('{"user_id": "00000000-0000-4000-8000-000000000002"}'));
select is((select count(*)::int from private.talent_export where user_id = '00000000-0000-4000-8000-000000000002'), 1, 'submitting again after a withdrawal puts the person back in the export');

select * from finish();
rollback;
