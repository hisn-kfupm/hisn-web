-- The door team (spec §7.13): volunteers an admin adds by email. They see today's events, search one event's people by
-- name, and mark or undo attendance there. Everything else stays closed to them, in the database itself.
-- now() is fixed for the whole transaction; "today" is the day in Riyadh. tests.create_event's events last two hours.
begin;
select plan(95);

do $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  v_event record;
begin
  perform set_config('t.admin', tests.create_user('admin@door.test', true, true)::text, true);
  perform set_config('t.vol',   tests.create_user('vol@door.test')::text, true);
  perform set_config('t.other', tests.create_user('other@door.test')::text, true);
  perform set_config('t.a',     tests.create_user('a@door.test')::text, true);
  perform set_config('t.b',     tests.create_user('b@door.test')::text, true);
  perform set_config('t.w',     tests.create_user('w@door.test')::text, true);
  perform set_config('t.c',     tests.create_user('c@door.test')::text, true);
  perform tests.create_user('no-profile@door.test', false);
  update public.profiles set full_name_ar = 'سارة أحمد العتيبي' where id = current_setting('t.a')::uuid;
  update public.profiles set full_name_ar = 'فاطِمة الزهراني' where id = current_setting('t.b')::uuid;
  update public.profiles set full_name_ar = 'سارة المنتظرة' where id = current_setting('t.w')::uuid;
  update public.profiles set full_name_ar = 'سارة الملغية' where id = current_setting('t.c')::uuid;

  -- Each event has a's registration, kept as t.<name>_a.
  for v_event in
    select * from (values
      -- name       status       starts                                format
      ('now',       'published', now() - interval '30 minutes',        'in_person'),
      ('second',    'published', now() - interval '20 minutes',        'in_person'),
      ('online',    'published', now() - interval '10 minutes',        'online'),
      ('morning',   'published', v_today,                              'in_person'),
      ('night',     'published', v_today + interval '23 hours 59 minutes', 'in_person'),
      ('yesterday', 'published', v_today - interval '3 hours',         'in_person'),
      ('tomorrow',  'published', v_today + interval '1 day 12 hours',  'in_person'),
      ('draft',     'draft',     now(),                                'in_person'),
      ('cancelled', 'cancelled', now(),                                'in_person')
    ) as e(name, status, starts, format)
  loop
    perform set_config('t.' || v_event.name,
      tests.create_event(null, v_event.status, v_event.starts - now(), null, v_event.format)::text, true);
    perform set_config('t.' || v_event.name || '_a',
      tests.add_registration(current_setting('t.a')::uuid, current_setting('t.' || v_event.name)::bigint)::text, true);
  end loop;
  perform set_config('t.now_b', tests.add_registration(current_setting('t.b')::uuid, current_setting('t.now')::bigint)::text, true);
  perform set_config('t.now_w', tests.add_registration(current_setting('t.w')::uuid, current_setting('t.now')::bigint, 'waitlisted')::text, true);
  perform set_config('t.now_c', tests.add_registration(current_setting('t.c')::uuid, current_setting('t.now')::bigint, 'cancelled')::text, true);
end
$$;

-- Who may change the team ---------------------------------------------------------------------------------------------
select tests.login_as(current_setting('t.other')::uuid);
select throws_ok($$select public.add_door_volunteer('other@door.test')$$, '42501', 'forbidden', 'nobody adds themselves');
select throws_ok($$select public.remove_door_volunteer(current_setting('t.vol')::uuid)$$, '42501', 'forbidden', 'nor removes anyone');
select throws_ok($$insert into public.door_team (user_id) values (current_setting('t.other')::uuid)$$, '42501', null, 'nor writes the table directly');

select tests.login_as(current_setting('t.admin')::uuid);
select throws_ok($$insert into public.door_team (user_id) values (current_setting('t.other')::uuid)$$, '42501', null, 'not even an admin writes the table directly');
select is(public.add_door_volunteer('nobody@door.test'), 'no_account', 'an address with no account is not added');
select is(public.add_door_volunteer('no-profile@door.test'), 'no_account', 'nor an account without a profile');
select is(public.add_door_volunteer(null), 'no_account', 'nor nothing');
select is(public.add_door_volunteer('  VOL@door.test '), 'added', 'an account is, however the address is typed');
select is(public.add_door_volunteer('vol@door.test'), 'already', 'once');
select results_eq(
  $$select d.user_id::text, p.email from public.door_team d join public.profiles p on p.id = d.user_id where p.email like '%@door.test'$$,
  $$values (current_setting('t.vol'), 'vol@door.test')$$, 'the admin reads the team, with names and addresses');

-- Someone who is neither ------------------------------------------------------------------------------------------------
select tests.login_as(current_setting('t.other')::uuid);
select is(public.works_door(), false, 'a visitor doesn''t work the door');
select is_empty($$select * from public.door_team$$, 'and sees no team');
select throws_ok($$select * from public.door_events()$$, '42501', 'forbidden', 'no events list');
select throws_ok($$select * from public.door_search(current_setting('t.now')::bigint, 'سارة')$$, '42501', 'forbidden', 'no search');
select throws_ok($$select * from public.door_checked_in(current_setting('t.now_a')::bigint)$$, '42501', 'forbidden', 'no names');
select throws_ok($$select public.mark_attended(current_setting('t.now_a')::bigint)$$, '42501', 'forbidden', 'no mark');
select throws_ok($$select public.unmark_attended(current_setting('t.now_a')::bigint)$$, '42501', 'forbidden', 'no undo');
select throws_ok($$select public.check_in(current_setting('t.now_a')::bigint, 1, current_setting('t.now')::bigint)$$, '42501', 'forbidden', 'no scan');

-- The volunteer: today's events -------------------------------------------------------------------------------------------
select tests.login_as(current_setting('t.vol')::uuid);
select is(public.works_door(), true, 'the volunteer works the door');
select set_eq(
  $$select id from public.door_events() where id >= current_setting('t.now')::bigint$$,
  $$select current_setting('t.' || name)::bigint from unnest(array['now', 'second', 'online', 'morning', 'night']) as name$$,
  'today''s published events only: not yesterday''s, tomorrow''s, a draft or a cancelled one');
select results_eq(
  $$select a.attname::text collate "default" from pg_proc p, unnest(p.proargnames) as a(attname) where p.oid = 'public.door_events()'::regprocedure$$,
  $$values ('id'), ('title'), ('starts_at'), ('ends_at'), ('format'), ('location')$$, 'the list has no counts and no link');

-- Search: names only -------------------------------------------------------------------------------------------------------
create function pg_temp.found(p_event text, p_name text) returns text language sql as $$
  select coalesce(string_agg(s.full_name_ar, '، ' order by s.full_name_ar), '') from public.door_search(current_setting('t.' || p_event)::bigint, p_name) s
$$;
select results_eq(
  $$select a.attname::text collate "default" from pg_proc p, unnest(p.proargnames) as a(attname) where p.oid = 'public.door_search(bigint, text)'::regprocedure$$,
  $$values ('p_event_id'), ('p_name'), ('registration_id'), ('full_name_ar'), ('attended')$$, 'a result is a registration, a name and whether they attended');
select is(pg_temp.found('now', 'سارة'), 'سارة أحمد العتيبي', 'finds the registered person, not the waitlisted or cancelled ones');
select is(pg_temp.found('now', ' ساره   العتيبى '), 'سارة أحمد العتيبي', 'each word anywhere in the name, however ة, ى and spaces are typed');
select is(pg_temp.found('now', 'احمد'), 'سارة أحمد العتيبي', 'an alef without its hamza');
select is(pg_temp.found('now', 'فاطمه'), 'فاطِمة الزهراني', 'vowel marks don''t matter');
select is(pg_temp.found('now', 'س'), '', 'one letter is too little');
select is(pg_temp.found('now', 'ـِس'), '', 'marks don''t count as letters');
select is(pg_temp.found('now', ''), '', 'nothing lists nobody');
select is(pg_temp.found('now', null), '', 'nor null');
select is(pg_temp.found('now', '%%'), '', '% is a character, not a wildcard');
select is(pg_temp.found('now', '__'), '', 'and so is _');
select is(pg_temp.found('now', 'door.test'), '', 'an address finds nobody');
select is(pg_temp.found('second', 'الزهراني'), '', 'someone registered for another event isn''t found');
select is(pg_temp.found('yesterday', 'سارة'), '', 'nobody at yesterday''s event');
select is(pg_temp.found('tomorrow', 'سارة'), '', 'nor at tomorrow''s');
select is(pg_temp.found('draft', 'سارة'), '', 'nor at a draft');
select is(pg_temp.found('cancelled', 'سارة'), '', 'nor at a cancelled one');

-- At most 20 at a time
select tests.logout();
do $$
begin
  for i in 1..25 loop
    perform tests.add_registration(tests.create_user('many' || i || '@door.test'), current_setting('t.second')::bigint);
  end loop;
end
$$;
select tests.login_as(current_setting('t.vol')::uuid);
select is((select count(*)::int from public.door_search(current_setting('t.second')::bigint, 'تجريبي')), 20, 'a common name gives 20 people at most');

-- Mark, undo and scan, for today's events only -----------------------------------------------------------------------------
select is(public.mark_attended(current_setting('t.now_a')::bigint), 'marked', 'the volunteer marks someone');
select is((select attended from public.door_search(current_setting('t.now')::bigint, 'سارة')), true, 'the search says so');
select results_eq(
  $$select full_name_ar, attended_at from public.door_checked_in(current_setting('t.now_a')::bigint)$$,
  $$values ('سارة أحمد العتيبي'::text, now())$$, 'and the door gets the name and time');
select is(public.mark_attended(current_setting('t.now_a')::bigint), 'already', 'once');
select is(public.unmark_attended(current_setting('t.now_a')::bigint), 'unmarked', 'and undoes it');
select is_empty($$select * from public.door_checked_in(current_setting('t.now_a')::bigint)$$, 'someone not marked has no name at the door');
select is(public.mark_attended(current_setting('t.now_w')::bigint), 'not_registered', 'a waitlisted person can''t be marked');
select is(public.check_in(current_setting('t.now_b')::bigint, 1, current_setting('t.now')::bigint), 'checked_in', 'the volunteer scans a code');
select is(public.check_in(current_setting('t.now_b')::bigint, 1, current_setting('t.second')::bigint), 'wrong_event', 'a code for another event is refused');
select is(public.mark_attended(current_setting('t.online_a')::bigint), 'marked', 'by hand at an online event too');

-- The event's day decides, whatever the admin may still do there
select is(public.mark_attended(current_setting('t.yesterday_a')::bigint), 'not_open', 'no mark at yesterday''s event');
select is(public.mark_attended(current_setting('t.tomorrow_a')::bigint), 'not_open', 'nor at tomorrow''s');
select is(public.check_in(current_setting('t.yesterday_a')::bigint, 1, current_setting('t.yesterday')::bigint), 'not_open', 'no scan at yesterday''s event');
select is(public.check_in(current_setting('t.yesterday_a')::bigint, 99, current_setting('t.yesterday')::bigint), 'not_open', 'nor a word about who was registered there');
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.mark_attended(current_setting('t.yesterday_a')::bigint), 'marked', 'the admin still marks at yesterday''s event');
select tests.login_as(current_setting('t.vol')::uuid);
select is(public.unmark_attended(current_setting('t.yesterday_a')::bigint), 'not_open', 'which the volunteer can''t undo');
select is_empty($$select * from public.door_checked_in(current_setting('t.yesterday_a')::bigint)$$, 'or see');
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.unmark_attended(current_setting('t.yesterday_a')::bigint), 'unmarked', 'the admin can');

-- An event that isn't today's gets one answer, whatever the registration: trying ids tells nothing about other days
select tests.login_as(current_setting('t.vol')::uuid);
select is(public.check_in(current_setting('t.yesterday_a')::bigint, 1, current_setting('t.tomorrow')::bigint), 'not_open', 'other days: a registration of another event');
select is(public.check_in(current_setting('t.now_a')::bigint, 1, current_setting('t.yesterday')::bigint), 'not_open', 'a registration of today''s event');
select is(public.check_in(999999999, 1, current_setting('t.yesterday')::bigint), 'not_open', 'no registration at all');
select is(public.check_in(current_setting('t.now_a')::bigint, 1, current_setting('t.draft')::bigint), 'not_open', 'a draft');
select is(public.check_in(current_setting('t.now_a')::bigint, 1, 999999999), 'not_open', 'no such event');
select is(public.check_in(current_setting('t.now_a')::bigint, 1, null), 'not_open', 'nor null');
select is(public.check_in(999999999, 1, current_setting('t.now')::bigint), 'not_found', 'at today''s event an unknown code is still not found');
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.check_in(current_setting('t.yesterday_a')::bigint, 1, current_setting('t.tomorrow')::bigint), 'wrong_event', 'the admin still hears of the wrong event');
select is(public.check_in(999999999, 1, current_setting('t.yesterday')::bigint), 'not_found', 'and of an unknown code');

-- Their own registration: another volunteer or an admin marks it --------------------------------------------------------------
select tests.logout();
do $$
begin
  perform set_config('t.vol2', tests.create_user('vol2@door.test')::text, true);
  perform set_config('t.now_vol2', tests.add_registration(current_setting('t.vol2')::uuid, current_setting('t.now')::bigint)::text, true);
  perform set_config('t.online_vol2', tests.add_registration(current_setting('t.vol2')::uuid, current_setting('t.online')::bigint)::text, true);
  perform set_config('t.now_admin', tests.add_registration(current_setting('t.admin')::uuid, current_setting('t.now')::bigint)::text, true);
end
$$;
create function pg_temp.via(p_registration text) returns text language sql security definer as $$
  select attended_via from public.registrations where id = current_setting('t.' || p_registration)::bigint
$$;
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.add_door_volunteer('vol2@door.test'), 'added', 'a volunteer who is registered too');
select tests.login_as(current_setting('t.vol2')::uuid);
select is(public.mark_attended(current_setting('t.now_vol2')::bigint), 'own', 'can''t mark themselves');
select is(public.mark_attended(current_setting('t.online_vol2')::bigint), 'own', 'nor at an online event');
select is(public.check_in(current_setting('t.now_vol2')::bigint, 1, current_setting('t.now')::bigint), 'own', 'nor scan their own code');
select is(pg_temp.via('now_vol2'), null, 'and nothing is saved');
select is(public.unmark_attended(current_setting('t.now_vol2')::bigint), 'own', 'nor undo, before a mark');
select tests.login_as(current_setting('t.vol')::uuid);
select is(public.mark_attended(current_setting('t.now_vol2')::bigint), 'marked', 'another volunteer marks them');
select tests.login_as(current_setting('t.vol2')::uuid);
select is(public.unmark_attended(current_setting('t.now_vol2')::bigint), 'own', 'they can''t undo it');
select is(pg_temp.via('now_vol2'), 'manual', 'and the mark stays');
select is(public.mark_attended(current_setting('t.now_a')::bigint), 'marked', 'they still mark everyone else');
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.mark_attended(current_setting('t.now_admin')::bigint), 'marked', 'the admin''s own mark is as before');
select is(public.unmark_attended(current_setting('t.now_admin')::bigint), 'unmarked', 'and its undo');

-- Everything else stays closed to the volunteer ------------------------------------------------------------------------------
select tests.login_as(current_setting('t.vol')::uuid);
select is(public.is_admin(), false, 'a volunteer is no admin');
select results_eq($$select id::text from public.profiles$$, $$values (current_setting('t.vol'))$$, 'reads no profile but their own, so no email');
select is_empty($$select * from public.registrations$$, 'reads no registrations');
select is_empty($$select * from public.door_team$$, 'nor the team');
select is_empty($$select * from public.event_private$$, 'nor meeting links');
select is_empty($$select * from public.events where status = 'draft'$$, 'nor drafts');
select is_empty($$select * from public.email_deliveries$$, 'nor emails sent');
select is_empty($$select * from public.talent_submission_log$$, 'nor who filled in the talent form');
select throws_ok($$select * from public.talent_entries$$, '42501', null, 'nor the talent answers');
select throws_ok($$select public.add_door_volunteer('other@door.test')$$, '42501', 'forbidden', 'adds no volunteers');
select is_empty(
  $$with changed as (update public.events set title = 'x' where id = current_setting('t.now')::bigint returning id) select * from changed$$,
  'and changes no event');

-- Removed: closed at once
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.remove_door_volunteer(current_setting('t.vol')::uuid), 'removed', 'the admin removes the volunteer');
select is(public.remove_door_volunteer(current_setting('t.vol')::uuid), 'not_found', 'once');
select tests.login_as(current_setting('t.vol')::uuid);
select throws_ok($$select * from public.door_search(current_setting('t.now')::bigint, 'سارة')$$, '42501', 'forbidden', 'and the door closes');
select throws_ok($$select public.mark_attended(current_setting('t.now_a')::bigint)$$, '42501', 'forbidden', 'for marks too');

-- anon, and the helpers only the functions above may call -------------------------------------------------------------------
select tests.logout();
select results_eq(
  $$select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'), p.prosecdef
      from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('works_door', 'door_events', 'door_search', 'door_checked_in', 'add_door_volunteer', 'remove_door_volunteer', 'is_door_event', 'fold_name')
     order by 1$$,
  $$values ('add_door_volunteer', false, true, true), ('door_checked_in', false, true, true), ('door_events', false, true, true), ('door_search', false, true, true),
           ('fold_name', false, false, false), ('is_door_event', false, false, false), ('remove_door_volunteer', false, true, true), ('works_door', false, true, true)$$,
  'anon can call none of them; the two helpers are internal');
select ok(not has_table_privilege('anon', 'public.door_team', 'select') and not has_table_privilege('authenticated', 'public.door_team', 'insert, update, delete, truncate'),
  'the table itself: nothing for anon, and no writes for anyone signed in');

select * from finish();
rollback;
