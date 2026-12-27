-- A-22 · Attendance (spec §7.12, §8.4): the mark on a registration, check_in, mark_attended, unmark_attended,
-- check_in_online and has_attended.
-- Ids are kept in transaction-local settings (t.*) so they can be read under any role. now() is fixed for the whole
-- transaction, so an event can sit exactly on the edge of a time window. tests.create_event's events last two hours.
begin;
select plan(100);

-- Fixtures (as postgres) ----------------------------------------------------------------------------------------
do $$
declare
  v_event record;
begin
  perform set_config('t.admin', tests.create_user('admin@att.test', true, true)::text, true);
  perform set_config('t.a',     tests.create_user('a@att.test')::text, true);
  perform set_config('t.b',     tests.create_user('b@att.test')::text, true);
  perform set_config('t.w',     tests.create_user('w@att.test')::text, true);
  perform set_config('t.c',     tests.create_user('c@att.test')::text, true);

  -- Each event has a's registration, kept as t.<name>_a.
  for v_event in
    select * from (values
      -- name            status       starts in                              format
      ('door',          'published', interval '2 hours',                    'in_person'),
      ('other',         'published', interval '2 hours',                    'in_person'),
      ('draft',         'draft',     interval '1 hour',                     'in_person'),
      ('cancelled',     'cancelled', interval '1 hour',                     'in_person'),
      ('early',         'published', interval '3 hours 1 second',           'in_person'),
      ('opens_now',     'published', interval '3 hours',                    'in_person'),
      ('last_second',   'published', interval '-1 hour -59 minutes -59 seconds', 'in_person'),
      ('ends_now',      'published', interval '-2 hours',                   'in_person'),
      ('long_past',     'published', interval '-30 days',                   'in_person'),
      ('on',            'published', interval '-1 hour',                    'online'),
      ('on_draft',      'draft',     interval '-1 hour',                    'online'),
      ('on_cancelled',  'cancelled', interval '-1 hour',                    'online'),
      ('on_early',      'published', interval '1 second',                   'online'),
      ('on_starts_now', 'published', interval '0 seconds',                  'online'),
      ('on_grace',      'published', interval '-2 hours -14 minutes -59 seconds', 'online'),
      ('on_grace_over', 'published', interval '-2 hours -15 minutes',       'online')
    ) as e(name, status, starts_in, format)
  loop
    perform set_config('t.' || v_event.name,
      tests.create_event(null, v_event.status, v_event.starts_in, null, v_event.format)::text, true);
    perform set_config('t.' || v_event.name || '_a',
      tests.add_registration(current_setting('t.a')::uuid, current_setting('t.' || v_event.name)::bigint)::text, true);
  end loop;

  perform set_config('t.door_b', tests.add_registration(current_setting('t.b')::uuid, current_setting('t.door')::bigint)::text, true);
  perform set_config('t.door_w', tests.add_registration(current_setting('t.w')::uuid, current_setting('t.door')::bigint, 'waitlisted')::text, true);
  perform set_config('t.door_c', tests.add_registration(current_setting('t.c')::uuid, current_setting('t.door')::bigint, 'cancelled')::text, true);
  perform tests.add_registration(current_setting('t.w')::uuid, current_setting('t.on')::bigint, 'waitlisted');
  perform tests.add_registration(current_setting('t.c')::uuid, current_setting('t.on')::bigint, 'cancelled');
end
$$;

-- The columns and their checks --------------------------------------------------------------------------------------
select col_type_is('public', 'registrations', 'attended_at', 'timestamp with time zone', 'attended_at is a timestamptz');
select col_is_null('public', 'registrations', 'attended_at', 'attended_at may be null');
select col_type_is('public', 'registrations', 'attended_via', 'text', 'attended_via is text');
select col_is_null('public', 'registrations', 'attended_via', 'attended_via may be null');

select throws_ok(
  $$update public.registrations set attended_at = now() where id = current_setting('t.door_a')::bigint$$,
  '23514', null, 'a time without a method is rejected');
select throws_ok(
  $$update public.registrations set attended_via = 'door' where id = current_setting('t.door_a')::bigint$$,
  '23514', null, 'a method without a time is rejected');
select throws_ok(
  $$update public.registrations set attended_at = now(), attended_via = 'phone' where id = current_setting('t.door_a')::bigint$$,
  '23514', null, 'an unknown method is rejected');
select throws_ok(
  $$insert into public.registrations (event_id, user_id, status, attended_at, attended_via)
    values (current_setting('t.other')::bigint, current_setting('t.w')::uuid, 'waitlisted', now(), 'manual')$$,
  '23514', null, 'a waitlisted row cannot carry the mark');
select throws_ok(
  $$insert into public.registrations (event_id, user_id, status, attended_at, attended_via)
    values (current_setting('t.other')::bigint, current_setting('t.c')::uuid, 'cancelled', now(), 'manual')$$,
  '23514', null, 'a cancelled row cannot carry the mark');

-- has_attended before anything is marked ------------------------------------------------------------------------------
select tests.login_as(current_setting('t.a')::uuid);
select is(public.has_attended(), false, 'has_attended is false before any mark');

-- Who may call what ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$select public.check_in(current_setting('t.door_a')::bigint, 1, current_setting('t.door')::bigint)$$,
  '42501', 'forbidden', 'a non-admin cannot check anyone in, not even themselves');
select throws_ok(
  $$select public.mark_attended(current_setting('t.door_a')::bigint)$$,
  '42501', 'forbidden', 'a non-admin cannot mark anyone');
select throws_ok(
  $$select public.unmark_attended(current_setting('t.door_a')::bigint)$$,
  '42501', 'forbidden', 'a non-admin cannot undo a mark');
select throws_ok(
  $$select public.check_in(-1, 1, -1)$$,
  '42501', 'forbidden', 'a non-admin learns nothing about which registrations exist');
select throws_ok(
  $$select public.check_in_online(current_setting('t.on')::bigint, current_setting('t.a')::uuid)$$,
  '42501', null, 'a signed-in person cannot call check_in_online, which would skip the code');

select tests.login_as(current_setting('t.admin')::uuid);
select throws_ok(
  $$select public.check_in_online(current_setting('t.on')::bigint, current_setting('t.a')::uuid)$$,
  '42501', null, 'nor can the admin');

select tests.login_anon();
select throws_ok($$select public.has_attended()$$, '42501', null, 'anon cannot call has_attended');

select tests.logout();
select results_eq(
  $$select p.proname::text collate "default",
           has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute')
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('check_in', 'mark_attended', 'unmark_attended', 'check_in_online', 'has_attended')
     order by 1$$,
  $$values ('check_in', false, true), ('check_in_online', false, false), ('has_attended', false, true),
           ('mark_attended', false, true), ('unmark_attended', false, true)$$,
  'anon can call none of them; authenticated all but check_in_online'
);
select ok(has_function_privilege('service_role', 'public.check_in_online(bigint, uuid)', 'execute'),
  'the service key can call check_in_online');

-- A direct update through the API changes nothing: registrations has no update policy -------------------------------
select tests.login_as(current_setting('t.a')::uuid);
select lives_ok(
  $$update public.registrations set attended_at = now(), attended_via = 'door' where id = current_setting('t.door_a')::bigint$$,
  'a person''s own direct update finds no row');
select tests.login_as(current_setting('t.admin')::uuid);
select lives_ok(
  $$update public.registrations set attended_at = now(), attended_via = 'door' where id = current_setting('t.door_a')::bigint$$,
  'the admin''s direct update finds no row');
select tests.logout();
select is(
  (select attended_at from public.registrations where id = current_setting('t.door_a')::bigint),
  null, 'after both, the row is not marked');

-- check_in: every answer, in order ------------------------------------------------------------------------------------
select tests.login_as(current_setting('t.admin')::uuid);

select is(public.check_in(-1, 1, current_setting('t.door')::bigint), 'not_found', 'check_in: no such registration → not_found');
select is(public.check_in(null, 1, current_setting('t.door')::bigint), 'not_found', 'check_in: a null id → not_found');
select is(public.check_in(current_setting('t.other_a')::bigint, 1, current_setting('t.door')::bigint), 'wrong_event',
  'check_in: another event''s code → wrong_event');
select is(public.check_in(current_setting('t.door_a')::bigint, 1, null), 'wrong_event', 'check_in: a null event → wrong_event');
select is(public.check_in(current_setting('t.door_c')::bigint, 1, current_setting('t.other')::bigint), 'wrong_event',
  'check_in: wrong_event comes before not_registered');
select is(public.check_in(current_setting('t.door_w')::bigint, 1, current_setting('t.door')::bigint), 'not_registered',
  'check_in: a waitlisted person → not_registered');
select is(public.check_in(current_setting('t.door_c')::bigint, 1, current_setting('t.door')::bigint), 'not_registered',
  'check_in: a cancelled registration → not_registered');
select is(public.check_in(current_setting('t.door_a')::bigint, 2, current_setting('t.door')::bigint), 'not_registered',
  'check_in: another version → not_registered');
select is(public.check_in(current_setting('t.door_a')::bigint, null, current_setting('t.door')::bigint), 'not_registered',
  'check_in: a null version → not_registered');
select is(public.check_in(current_setting('t.early_a')::bigint, 2, current_setting('t.early')::bigint), 'not_registered',
  'check_in: not_registered comes before not_open');
select is(public.check_in(current_setting('t.draft_a')::bigint, 1, current_setting('t.draft')::bigint), 'not_open',
  'check_in: a draft event → not_open');
select is(public.check_in(current_setting('t.cancelled_a')::bigint, 1, current_setting('t.cancelled')::bigint), 'not_open',
  'check_in: a cancelled event → not_open');
select is(public.check_in(current_setting('t.on_a')::bigint, 1, current_setting('t.on')::bigint), 'not_open',
  'check_in: an online event has no door → not_open');
select is(public.check_in(current_setting('t.early_a')::bigint, 1, current_setting('t.early')::bigint), 'not_open',
  'check_in: a second before the 3 hours → not_open');
select is(public.check_in(current_setting('t.opens_now_a')::bigint, 1, current_setting('t.opens_now')::bigint), 'checked_in',
  'check_in: exactly 3 hours before the start → checked_in');
select is(public.check_in(current_setting('t.last_second_a')::bigint, 1, current_setting('t.last_second')::bigint), 'checked_in',
  'check_in: a second before the end → checked_in');
select is(public.check_in(current_setting('t.ends_now_a')::bigint, 1, current_setting('t.ends_now')::bigint), 'not_open',
  'check_in: at the end → not_open');
select is(public.check_in(current_setting('t.door_a')::bigint, 1, current_setting('t.door')::bigint), 'checked_in',
  'check_in: a registered person at the door → checked_in');

select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.door_a')::bigint$$,
  $$values (now(), 'door'::text)$$, 'check_in records the time and door');
select results_eq(
  $$select count(*)::int from public.registrations where event_id = current_setting('t.door')::bigint and attended_at is not null$$,
  $$values (1)$$, 'and marks nobody else');

-- already never changes the first time or method ---------------------------------------------------------------------
select tests.logout();
update public.registrations set attended_at = now() - interval '1 hour' where id = current_setting('t.door_a')::bigint;
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.check_in(current_setting('t.door_a')::bigint, 1, current_setting('t.door')::bigint), 'already',
  'check_in: a second scan → already');
select is(public.mark_attended(current_setting('t.door_a')::bigint), 'already', 'mark_attended: someone scanned at the door → already');
select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.door_a')::bigint$$,
  $$values (now() - interval '1 hour', 'door'::text)$$, 'already keeps the first time and method');

-- mark_attended: every answer -----------------------------------------------------------------------------------------
select is(public.mark_attended(-1), 'not_found', 'mark_attended: no such registration → not_found');
select is(public.mark_attended(null), 'not_found', 'mark_attended: a null id → not_found');
select is(public.mark_attended(current_setting('t.door_w')::bigint), 'not_registered', 'mark_attended: a waitlisted person → not_registered');
select is(public.mark_attended(current_setting('t.door_c')::bigint), 'not_registered', 'mark_attended: a cancelled registration → not_registered');
select is(public.mark_attended(current_setting('t.draft_a')::bigint), 'not_open', 'mark_attended: a draft event → not_open');
select is(public.mark_attended(current_setting('t.cancelled_a')::bigint), 'not_open', 'mark_attended: a cancelled event → not_open');
select is(public.mark_attended(current_setting('t.early_a')::bigint), 'not_open', 'mark_attended: a second before the 3 hours → not_open');
select is(public.mark_attended(current_setting('t.long_past_a')::bigint), 'marked', 'mark_attended: a month later → marked (no end)');
select is(public.mark_attended(current_setting('t.on_grace_over_a')::bigint), 'marked', 'mark_attended: an online event → marked');
select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.long_past_a')::bigint$$,
  $$values (now(), 'manual'::text)$$, 'mark_attended records the time and manual');

-- unmark_attended: every answer ---------------------------------------------------------------------------------------
select is(public.unmark_attended(-1), 'not_found', 'unmark_attended: no such registration → not_found');
select is(public.unmark_attended(null), 'not_found', 'unmark_attended: a null id → not_found');
select is(public.unmark_attended(current_setting('t.door_b')::bigint), 'not_marked', 'unmark_attended: a person who isn''t marked → not_marked');
select is(public.unmark_attended(current_setting('t.long_past_a')::bigint), 'unmarked', 'unmark_attended → unmarked');
select results_eq(
  $$select attended_at, attended_via, status from public.registrations where id = current_setting('t.long_past_a')::bigint$$,
  $$values (null::timestamptz, null::text, 'registered'::text)$$, 'the undo clears both columns and keeps the seat');
select is(public.unmark_attended(current_setting('t.long_past_a')::bigint), 'not_marked', 'a second undo → not_marked');

select is(public.unmark_attended(current_setting('t.opens_now_a')::bigint), 'unmarked', 'a door mark can be undone too');
select is(public.mark_attended(current_setting('t.opens_now_a')::bigint), 'marked', 'mark_attended: exactly 3 hours before the start → marked');

-- check_in_online, with the service key --------------------------------------------------------------------------------
select tests.logout();
set local role service_role;

select is(public.check_in_online(-1, current_setting('t.a')::uuid), 'not_registered', 'check_in_online: an unknown event → not_registered');
select is(public.check_in_online(current_setting('t.on')::bigint, current_setting('t.b')::uuid), 'not_registered',
  'check_in_online: nobody by that id on the event → not_registered');
select is(public.check_in_online(current_setting('t.on')::bigint, null), 'not_registered', 'check_in_online: a null person → not_registered');
select is(public.check_in_online(current_setting('t.on')::bigint, current_setting('t.w')::uuid), 'not_registered',
  'check_in_online: a waitlisted person → not_registered');
select is(public.check_in_online(current_setting('t.on')::bigint, current_setting('t.c')::uuid), 'not_registered',
  'check_in_online: a cancelled registration → not_registered');
select is(public.check_in_online(current_setting('t.on_early')::bigint, current_setting('t.b')::uuid), 'not_registered',
  'check_in_online: not_registered comes before not_open');
select is(public.check_in_online(current_setting('t.on_draft')::bigint, current_setting('t.a')::uuid), 'not_open',
  'check_in_online: a draft event → not_open');
select is(public.check_in_online(current_setting('t.on_cancelled')::bigint, current_setting('t.a')::uuid), 'not_open',
  'check_in_online: a cancelled event → not_open');
select is(public.check_in_online(current_setting('t.last_second')::bigint, current_setting('t.a')::uuid), 'not_open',
  'check_in_online: an in-person event → not_open, even for someone marked at the door');
select is(public.check_in_online(current_setting('t.on_early')::bigint, current_setting('t.a')::uuid), 'not_open',
  'check_in_online: a second before the start → not_open');
select is(public.check_in_online(current_setting('t.on_starts_now')::bigint, current_setting('t.a')::uuid), 'checked_in',
  'check_in_online: at the start → checked_in');
select is(public.check_in_online(current_setting('t.on_grace')::bigint, current_setting('t.a')::uuid), 'checked_in',
  'check_in_online: a second before 15 minutes after the end → checked_in');
select is(public.check_in_online(current_setting('t.on_grace_over')::bigint, current_setting('t.a')::uuid), 'not_open',
  'check_in_online: 15 minutes after the end → not_open');
select is(public.check_in_online(current_setting('t.on')::bigint, current_setting('t.a')::uuid), 'checked_in',
  'check_in_online: a registered person during the event → checked_in');

reset role;
select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.on_a')::bigint$$,
  $$values (now(), 'online'::text)$$, 'check_in_online records the time and online');
update public.registrations set attended_at = now() - interval '10 minutes' where id = current_setting('t.on_a')::bigint;
select is(public.check_in_online(current_setting('t.on')::bigint, current_setting('t.a')::uuid), 'already',
  'check_in_online: a second time → already');
select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.on_a')::bigint$$,
  $$values (now() - interval '10 minutes', 'online'::text)$$, 'and keeps the first time');

-- Cancelling clears the mark; registering again needs the new code -----------------------------------------------------
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.check_in(current_setting('t.door_b')::bigint, 1, current_setting('t.door')::bigint), 'checked_in', 'b is checked in');
select tests.login_as(current_setting('t.b')::uuid);
select is(public.has_attended(), true, 'has_attended is true once one registration is marked');
select is(public.cancel_my_registration(current_setting('t.door')::bigint), 'cancelled', 'b cancels before the start');
select results_eq(
  $$select status, attended_at, attended_via from public.registrations where id = current_setting('t.door_b')::bigint$$,
  $$values ('cancelled'::text, null::timestamptz, null::text)$$, 'cancel_my_registration clears the mark');
select is(public.has_attended(), false, 'and has_attended is false again');
select is(public.register_for_event(current_setting('t.door')::bigint), 'registered', 'b registers again');
select is(public.has_attended(), false, 'the new registration starts unmarked');

select tests.login_as(current_setting('t.admin')::uuid);
select is(public.check_in(current_setting('t.door_b')::bigint, 1, current_setting('t.door')::bigint), 'not_registered',
  'the old code (version 1) → not_registered');
select is(public.check_in(current_setting('t.door_b')::bigint, 2, current_setting('t.door')::bigint), 'checked_in',
  'the new code (version 2) → checked_in');

select tests.logout();
select is(public.cancel_registration_by_id(current_setting('t.door_b')::bigint, 2), 'cancelled', 'b cancels by the emailed link');
select results_eq(
  $$select attended_at, attended_via from public.registrations where id = current_setting('t.door_b')::bigint$$,
  $$values (null::timestamptz, null::text)$$, 'cancel_registration_by_id clears the mark');

-- An update that leaves the person registered keeps the mark.
update public.registrations set promoted_at = now() where id = current_setting('t.door_a')::bigint;
select is((select attended_via from public.registrations where id = current_setting('t.door_a')::bigint), 'door',
  'another update of a registered row keeps the mark');

-- has_attended: the caller's own, registered, published ---------------------------------------------------------------
-- c has one marked registration, on an event of its own.
do $$
begin
  perform set_config('t.solo', tests.create_event(null, 'published', '-1 day')::text, true);
  perform set_config('t.solo_c', tests.add_registration(current_setting('t.c')::uuid, current_setting('t.solo')::bigint)::text, true);
end
$$;
select tests.login_as(current_setting('t.c')::uuid);
select is(public.has_attended(), false, 'other people''s marks don''t count');
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.mark_attended(current_setting('t.solo_c')::bigint), 'marked', 'the admin marks c');
select is(public.has_attended(), false, 'being an admin doesn''t count as attending');
select tests.login_as(current_setting('t.c')::uuid);
select is(public.has_attended(), true, 'c has attended');

select tests.logout();
update public.events set status = 'cancelled' where id = current_setting('t.solo')::bigint;
select tests.login_as(current_setting('t.c')::uuid);
select is(public.has_attended(), false, 'a mark on a cancelled event doesn''t count');

select tests.logout();
update public.events set status = 'published' where id = current_setting('t.solo')::bigint;
select tests.login_as(current_setting('t.admin')::uuid);
select is(public.unmark_attended(current_setting('t.solo_c')::bigint), 'unmarked', 'the admin undoes the mark');
select tests.login_as(current_setting('t.c')::uuid);
select is(public.has_attended(), false, 'has_attended is false after the undo');

-- The functions' shape ---------------------------------------------------------------------------------------------
select tests.logout();
select results_eq(
  $$select p.proname::text collate "default", pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid),
           p.prosecdef, p.proconfig collate "default"
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('check_in', 'mark_attended', 'unmark_attended', 'check_in_online', 'has_attended')
     order by 1$$,
  $$values
    ('check_in', 'p_registration_id bigint, p_version integer, p_event_id bigint', 'text', true, array['search_path=public']),
    ('check_in_online', 'p_event_id bigint, p_user_id uuid', 'text', true, array['search_path=public']),
    ('has_attended', '', 'boolean', true, array['search_path=public']),
    ('mark_attended', 'p_registration_id bigint', 'text', true, array['search_path=public']),
    ('unmark_attended', 'p_registration_id bigint', 'text', true, array['search_path=public'])$$,
  'each function has the interface''s arguments and result, and is security definer with search_path public'
);

select * from finish();
rollback;
