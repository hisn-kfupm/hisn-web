-- D2-13 · announcement_audience and unsubscribe_email (spec §10.2, §10.4).
-- Ids are kept in transaction-local settings (t.*) so they can be read under any role. Addresses end in
-- @audience.test, so the checks never count rows other database tests left behind.
begin;
select plan(22);

-- Fixtures (as postgres) ----------------------------------------------------------------------------------------
do $$
begin
  perform set_config('t.in',       tests.create_user('in@audience.test')::text, true);
  perform set_config('t.out',      tests.create_user('out@audience.test')::text, true);
  perform set_config('t.both',     tests.create_user('both@audience.test')::text, true);
  perform set_config('t.mixed',    tests.create_user('Mixed@Audience.Test')::text, true);
  perform set_config('t.gone',     tests.create_user('gone@audience.test')::text, true);
  perform set_config('t.reader',   tests.create_user('reader@audience.test')::text, true);

  update public.profiles set announcements_opt_in = true, locale = 'en'
   where id in (current_setting('t.in')::uuid, current_setting('t.both')::uuid);
  update public.profiles set announcements_opt_in = true
   where id in (current_setting('t.mixed')::uuid, current_setting('t.gone')::uuid);

  -- both@ signed up in Arabic before the account; out@ signed up but unticked the box
  perform public.newsletter_signup('both@audience.test', 'footer', 'ar');
  perform public.newsletter_signup('out@audience.test');
  perform public.newsletter_signup('news@audience.test', 'footer', 'en');
  perform public.newsletter_signup('  Plain@Audience.Test ');
  perform public.newsletter_signup('left@audience.test');
  insert into public.email_unsubscribes (email, source) values ('left@audience.test', 'link'), ('gone@audience.test', 'header');
  -- a known earlier time on mixed@ (ticked) and out@ (unticked), to see which one an unsubscribe changes
  update public.profiles set announcements_updated_at = '2026-01-01T00:00:00Z'
   where id in (current_setting('t.mixed')::uuid, current_setting('t.out')::uuid);
end;
$$;

-- announcement_audience -----------------------------------------------------------------------------------------
select results_eq(
  $$select email collate "default", locale collate "default" from public.announcement_audience()
     where email like '%@audience.test' order by 1$$,
  $$values ('both@audience.test', 'en'), ('in@audience.test', 'en'), ('mixed@audience.test', 'ar'),
           ('news@audience.test', 'en'), ('plain@audience.test', 'ar')$$,
  'the audience: ticked accounts in their language, newsletter-only addresses in theirs; never an unticked account, never an unsubscribed address');
select is((select count(*)::int from public.announcement_audience() where email = 'both@audience.test'), 1,
  'an address with an account and a signup comes once, in the account''s language');
select is((select count(*)::int from public.announcement_audience() where email = 'out@audience.test'), 0,
  'the account decides: an unticked account''s earlier signup does not count');

-- unsubscribe_email ---------------------------------------------------------------------------------------------
select lives_ok($$select public.unsubscribe_email('  MIXED@audience.test ', 'header')$$, 'unsubscribe_email takes any spelling of the address');
select results_eq(
  $$select email collate "default", source collate "default" from public.email_unsubscribes where email = 'mixed@audience.test'$$,
  $$values ('mixed@audience.test', 'header')$$,
  'it records the normalized address and the source');
select is((select announcements_opt_in from public.profiles where id = current_setting('t.mixed')::uuid), false,
  'it unticks the profile whose address differs only in case');
select is((select announcements_updated_at from public.profiles where id = current_setting('t.mixed')::uuid), now(),
  'and records when it was unticked');
select is((select count(*)::int from public.announcement_audience() where email = 'mixed@audience.test'), 0,
  'the address leaves the audience at once');

select lives_ok($$select public.unsubscribe_email('left@audience.test', 'header')$$, 'unsubscribing twice is fine');
select results_eq(
  $$select source collate "default" from public.email_unsubscribes where email = 'left@audience.test'$$,
  $$values ('link')$$,
  'the first unsubscribe is kept: its source does not change');

select lives_ok($$select public.unsubscribe_email('out@audience.test', 'link')$$, 'an unticked account''s address can be unsubscribed too');
select is((select announcements_updated_at from public.profiles where id = current_setting('t.out')::uuid), '2026-01-01T00:00:00Z'::timestamptz,
  'an unticked profile is left as it was: the time it opted out stays (repeat use, no change)');

select lives_ok($$select public.unsubscribe_email('nobody@audience.test', 'link')$$, 'an address with no account or signup is recorded too');
select is((select count(*)::int from public.email_unsubscribes where email = 'nobody@audience.test'), 1, 'its row exists');

select throws_ok($$select public.unsubscribe_email('in@audience.test', 'profile')$$, '22023', 'invalid_source',
  'only the link and the header unsubscribe here (the account and bounces have their own paths)');
select throws_ok($$select public.unsubscribe_email('in@audience.test', null)$$, '22023', 'invalid_source', 'a null source is refused');
select throws_ok($$select public.unsubscribe_email('   ', 'link')$$, '22023', 'invalid_email', 'an empty address is refused');
select throws_ok($$select public.unsubscribe_email(null, 'link')$$, '22023', 'invalid_email', 'a null address is refused');

-- Who may call what ---------------------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$select * from public.announcement_audience()$$, '42501', null, 'anon cannot read the audience');
select throws_ok($$select public.unsubscribe_email('in@audience.test', 'link')$$, '42501', null, 'anon cannot unsubscribe an address directly');
select tests.login_as(current_setting('t.reader')::uuid);
select throws_ok($$select * from public.announcement_audience()$$, '42501', null, 'a signed-in person cannot read the audience');
select tests.logout();

select results_eq(
  $$select p.proname::text collate "default", pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid),
           l.lanname::text collate "default", p.prosecdef, p.proconfig collate "default",
           has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
      from pg_proc p
      join pg_language l on l.oid = p.prolang
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('announcement_audience', 'unsubscribe_email')
     order by 1$$,
  $$values
    ('announcement_audience', '', 'TABLE(email text, locale text)', 'sql', true, array['search_path=public'], false, false, true),
    ('unsubscribe_email', 'p_email text, p_source text', 'void', 'plpgsql', true, array['search_path=public'], false, false, true)$$,
  'each function has the interface''s arguments and result, is security definer with search_path public, and only the service key may call it');

select * from finish();
rollback;
