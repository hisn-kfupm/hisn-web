-- Registration that opens again (its closing time moved later, or a cancelled event published again) gives the free seats
-- to the people waiting, in the same transaction, so nobody new can take one first (spec §7.5).
-- Emails end in @reopen.test, so counts never include rows other database tests left behind.
begin;
select plan(12);

do $$
declare
  v_event text;
begin
  perform set_config('t.' || n, tests.create_user(n || '@reopen.test')::text, true)
     from unnest(array['seated', 'w1', 'w2', 'new']) as n;
  -- three events of 2 seats: one taken, two people waiting, closed an hour ago
  foreach v_event in array array['later', 'earlier', 'cancelled'] loop
    perform set_config('t.e_' || v_event, tests.create_event(2)::text, true);
    perform tests.add_registration(current_setting('t.seated')::uuid, current_setting('t.e_' || v_event)::bigint);
    perform tests.add_registration(current_setting('t.w1')::uuid, current_setting('t.e_' || v_event)::bigint, 'waitlisted');
    perform tests.add_registration(current_setting('t.w2')::uuid, current_setting('t.e_' || v_event)::bigint, 'waitlisted');
  end loop;
  update public.events set registration_closes_at = now() - interval '1 hour'
   where id in (current_setting('t.e_later')::bigint, current_setting('t.e_earlier')::bigint);
  update public.events set status = 'cancelled' where id = current_setting('t.e_cancelled')::bigint;
end;
$$;

create function pg_temp.status_of(p_user text, p_event text) returns text language sql as $$
  select status from public.registrations
   where user_id = current_setting('t.' || p_user)::uuid and event_id = current_setting('t.e_' || p_event)::bigint
$$;

-- still closed: nobody moves
update public.events set registration_closes_at = now() - interval '1 minute' where id = current_setting('t.e_later')::bigint;
select is(pg_temp.status_of('w1', 'later'), 'waitlisted', 'a later closing time that has also passed promotes nobody');
update public.events set title = 'another title' where id = current_setting('t.e_later')::bigint;
select is(pg_temp.status_of('w1', 'later'), 'waitlisted', 'an edit that leaves registration closed promotes nobody');

-- open again
update public.events set registration_closes_at = starts_at where id = current_setting('t.e_later')::bigint;
select is(pg_temp.status_of('w1', 'later'), 'registered', 'the first person waiting gets the free seat');
select is(pg_temp.status_of('w2', 'later'), 'waitlisted', 'the second keeps waiting: the event is full');
select is((select count(*)::int from public.email_deliveries
            where event_id = current_setting('t.e_later')::bigint and kind = 'promoted' and status = 'queued' and email = 'w1@reopen.test'), 1,
  'the promoted person''s email is queued');
select tests.login_as(current_setting('t.new')::uuid);
select is(public.register_for_event(current_setting('t.e_later')::bigint), 'full', 'someone new finds it full');
select tests.logout();
update public.events set registration_closes_at = starts_at where id = current_setting('t.e_later')::bigint;
select is((select count(*)::int from public.email_deliveries where event_id = current_setting('t.e_later')::bigint and kind = 'promoted'), 1,
  'saving the same time again promotes nobody else');

-- moved further into the past
update public.events set registration_closes_at = now() - interval '2 hours' where id = current_setting('t.e_earlier')::bigint;
select is(pg_temp.status_of('w1', 'earlier'), 'waitlisted', 'an earlier closing time promotes nobody');

-- a cancelled event published again: a seat freed while it was cancelled promoted nobody then
select is(pg_temp.status_of('w1', 'cancelled'), 'waitlisted', 'a cancelled event: nobody promoted');
update public.events set status = 'published' where id = current_setting('t.e_cancelled')::bigint;
select is(pg_temp.status_of('w1', 'cancelled'), 'registered', 'published again: the first person waiting gets the seat');
select is(pg_temp.status_of('w2', 'cancelled'), 'waitlisted', 'and only them');

select is((select bool_or(has_function_privilege(r, p.oid, 'execute')) from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) as r
            where p.pronamespace = 'public'::regnamespace and p.proname = 'promote_on_reopen'), false,
  'nobody may call the trigger''s function');

select * from finish();
rollback;
