-- A-31 · The profile's degrees and majors (spec revision 2.5). Runs as postgres, so row-level security does not
-- apply here. That the allowed codes equal data/*.json is tests/unit/codes-match.test.ts.
begin;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000a311', 'lists1@test.local'),
  ('00000000-0000-4000-8000-00000000a312', 'lists2@test.local'),
  ('00000000-0000-4000-8000-00000000a313', 'lists3@test.local');

select lives_ok(
  $$insert into public.profiles (id, email, full_name_ar, major_code, academic_level_code, gender)
    values ('00000000-0000-4000-8000-00000000a311', 'lists1@test.local', 'مستخدم تجريبي', 'EE', 'DIPLOMA', 'male')$$,
  'a profile with the degree DIPLOMA is accepted'
);

select lives_ok(
  $$insert into public.profiles (id, email, full_name_ar, major_code, academic_level_code, gender)
    values ('00000000-0000-4000-8000-00000000a312', 'lists2@test.local', 'مستخدم تجريبي', 'TELE', 'BACHELOR', 'female')$$,
  'a profile with the new major TELE is accepted'
);

select throws_ok(
  $$insert into public.profiles (id, email, full_name_ar, major_code, academic_level_code, gender)
    values ('00000000-0000-4000-8000-00000000a313', 'lists3@test.local', 'مستخدم تجريبي', 'MARE', 'BACHELOR', 'male')$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_major_code_check"',
  'the removed major MARE is rejected'
);

-- The migration must add the new check, not only drop the old one
select throws_ok(
  $$insert into public.profiles (id, email, full_name_ar, major_code, academic_level_code, gender)
    values ('00000000-0000-4000-8000-00000000a313', 'lists3@test.local', 'مستخدم تجريبي', 'EE', 'NOPE', 'male')$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_academic_level_code_check"',
  'an unknown degree is rejected'
);

select * from finish();
rollback;
