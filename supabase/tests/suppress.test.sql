-- A-18 · suppress_email (spec §10.2: hard bounce or spam complaint).
-- Ids are kept in transaction-local settings (t.*) so they can be read under any role.
begin;
select plan(18);

-- Fixtures (as postgres) ----------------------------------------------------------------------------------------
do $$
begin
  perform set_config('t.mixed', tests.create_user('Mixed@Suppress.Test')::text, true);
  perform set_config('t.out',   tests.create_user('out@suppress.test')::text, true);
  perform set_config('t.other', tests.create_user('other@suppress.test')::text, true);
  update public.profiles set announcements_opt_in = true
   where id in (current_setting('t.mixed')::uuid, current_setting('t.other')::uuid);
  -- a known earlier time, to see which profiles a suppression changes
  update public.profiles set announcements_updated_at = '2026-01-01T00:00:00Z'
   where id in (current_setting('t.mixed')::uuid, current_setting('t.out')::uuid);
  insert into public.email_unsubscribes (email, source) values
    ('link@suppress.test', 'link'), ('header@suppress.test', 'header'), ('profile@suppress.test', 'profile');
end;
$$;

-- What it writes ------------------------------------------------------------------------------------------------
select lives_ok($$select public.suppress_email('  MIXED@suppress.test ', 'complaint')$$, 'suppress_email takes any spelling of the address');
select results_eq(
  $$select email collate "default", source collate "default" from public.email_unsubscribes where email = 'mixed@suppress.test'$$,
  $$values ('mixed@suppress.test', 'complaint')$$,
  'it records the normalized address and the source');
select is((select announcements_opt_in from public.profiles where id = current_setting('t.mixed')::uuid), false,
  'it turns off announcements on the profile whose address differs only in case');
select is((select announcements_updated_at from public.profiles where id = current_setting('t.mixed')::uuid), now(),
  'and records when');
select is((select announcements_opt_in from public.profiles where id = current_setting('t.other')::uuid), true,
  'nobody else''s choice changes');

select lives_ok($$select public.suppress_email('out@suppress.test', 'bounce')$$, 'an unticked account''s address can bounce too');
select is((select announcements_updated_at from public.profiles where id = current_setting('t.out')::uuid), '2026-01-01T00:00:00Z'::timestamptz,
  'an unticked profile keeps the time it opted out');

select lives_ok($$select public.suppress_email(v || '@suppress.test', 'bounce') from unnest(array['link', 'header', 'profile', 'nobody']) v$$,
  'addresses already unsubscribed, and one with no account, can bounce');
select results_eq(
  $$select email collate "default", source collate "default" from public.email_unsubscribes
     where email in ('link@suppress.test', 'header@suppress.test', 'profile@suppress.test', 'nobody@suppress.test') order by 1$$,
  $$values ('header@suppress.test', 'bounce'), ('link@suppress.test', 'bounce'), ('nobody@suppress.test', 'bounce'), ('profile@suppress.test', 'bounce')$$,
  'the bounce replaces every earlier source, one row per address');

-- What it refuses -----------------------------------------------------------------------------------------------
select throws_ok($$select public.suppress_email('other@suppress.test', 'link')$$, '22023', 'invalid_source', 'only a bounce or a complaint');
select throws_ok($$select public.suppress_email('other@suppress.test', null)$$, '22023', 'invalid_source', 'a null source is refused');
select throws_ok($$select public.suppress_email('  ', 'bounce')$$, '22023', 'invalid_email', 'an empty address is refused');
select throws_ok($$select public.suppress_email(null, 'bounce')$$, '22023', 'invalid_email', 'a null address is refused');

-- Who may call it -----------------------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$select public.suppress_email('other@suppress.test', 'bounce')$$, '42501', null, 'anon cannot suppress an address');
select tests.login_as(current_setting('t.other')::uuid);
select throws_ok($$select public.suppress_email('other@suppress.test', 'bounce')$$, '42501', null, 'a signed-in person cannot suppress an address');
select tests.logout();
select is(has_function_privilege('service_role', 'public.suppress_email(text, text)', 'execute'), true, 'the service key may');
select results_eq(
  $$select prosecdef, proconfig collate "default", pg_get_function_result(oid) from pg_proc where oid = 'public.suppress_email(text, text)'::regprocedure$$,
  $$values (true, array['search_path=public'], 'void')$$,
  'security definer with search_path public, returning nothing');
select is((select count(*)::int from public.email_unsubscribes where email = 'other@suppress.test'), 0, 'the refused calls wrote nothing');

select * from finish();
rollback;
