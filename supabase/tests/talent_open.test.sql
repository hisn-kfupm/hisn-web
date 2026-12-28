-- A-27 · queue_talent_open (spec §10.7): one "your talent form is open" email per person, after their first attended
-- event has ended. Ids are kept in transaction-local settings (t.*). Addresses end in @talentopen.test, so the checks
-- never count people other database tests left behind; so does the large limit.
begin;
select plan(32);

create function pg_temp.id(p_name text) returns text language sql as $$ select current_setting('t.' || p_name) $$;

/** a person, at <name>@talentopen.test */
create function pg_temp.person(p_name text) returns uuid language plpgsql as $$
declare v uuid := tests.create_user(p_name || '@talentopen.test');
begin
  perform set_config('t.' || p_name, v::text, true);
  return v;
end;
$$;

/** p_name's registration for an event, marked attended unless told otherwise */
create function pg_temp.reg(p_name text, p_event text, p_attended boolean default true) returns bigint language plpgsql as $$
declare v bigint := tests.add_registration(pg_temp.id(p_name)::uuid, pg_temp.id('e_' || p_event)::bigint);
begin
  if p_attended then
    update public.registrations set attended_at = now(), attended_via = 'manual' where id = v;
  end if;
  return v;
end;
$$;

-- the people here with a talent_open row, in order
create function pg_temp.queued() returns text language sql as $$
  select coalesce(string_agg(split_part(d.email, '@', 1), ',' order by d.email collate "C"), '')
    from public.email_deliveries d where d.kind = 'talent_open' and d.email like '%@talentopen.test';
$$;

-- Fixtures (as postgres): an event lasts 2 hours ------------------------------------------------------------------
do $$
declare v_name text;
begin
  perform set_config('t.e_older',     tests.create_event(null, 'published', '-10 days')::text, true);
  perform set_config('t.e_newer',     tests.create_event(null, 'published', '-5 days')::text, true);
  perform set_config('t.e_running',   tests.create_event(null, 'published', '-1 hour')::text, true);
  perform set_config('t.e_cancelled', tests.create_event(null, 'cancelled', '-20 days')::text, true);
  perform set_config('t.e_draft',     tests.create_event(null, 'draft', '-20 days')::text, true);

  foreach v_name in array array['ended', 'running', 'absent', 'cancelled', 'draft', 'submitted', 'withdrawn', 'link',
                                'header', 'profile', 'bounce', 'complaint', 'both', 'fallback'] loop
    perform pg_temp.person(v_name);
  end loop;
end;
$$;

-- What the table allows -------------------------------------------------------------------------------------------
select lives_ok($$insert into public.email_deliveries (kind, email, locale) values ('talent_open', 'Once@talentopen.test', 'ar')$$,
  'a delivery can be of the kind talent_open');
select throws_ok($$insert into public.email_deliveries (kind, email, locale) values ('talent_open', ' once@TALENTOPEN.test ', 'ar')$$,
  '23505', null, 'a second one to the same address, however it is written, is refused by the database itself');
select lives_ok($$insert into public.email_deliveries (kind, email, locale) select 'confirmation', 'once@talentopen.test', 'ar' from generate_series(1, 2)$$,
  'other kinds may repeat');
select lives_ok($$insert into public.email_deliveries (kind, email, locale) select k, 'kinds@talentopen.test', 'ar'
    from unnest(array['announcement', 'confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation', 'event_cancelled', 'event_changed']) k$$,
  'every earlier kind is still allowed');
select throws_ok($$insert into public.email_deliveries (kind, email, locale) values ('other', 'kinds@talentopen.test', 'ar')$$,
  '23514', null, 'an unknown kind is still refused');
delete from public.email_deliveries where email like '%@talentopen.test' or email like 'Once@%';

-- Who gets one ----------------------------------------------------------------------------------------------------
do $$
begin
  perform set_config('t.ended_reg', pg_temp.reg('ended', 'older')::text, true);
  perform pg_temp.reg('running', 'running');
  perform pg_temp.reg('absent', 'older', false);
  perform pg_temp.reg('cancelled', 'cancelled');
  perform pg_temp.reg('draft', 'draft');
end;
$$;
update public.profiles set locale = 'en' where id = pg_temp.id('ended')::uuid;

select ok(pg_temp.id('ended_reg')::bigint in (select public.queue_talent_open(100000)), 'the answer has the registration it queued for');
select is(pg_temp.queued(), 'ended', 'attended and ended: queued; still running, not attended, cancelled or draft: not');
select results_eq(
  $$select registration_id, event_id, locale collate "default", status collate "default" from public.email_deliveries where email = 'ended@talentopen.test'$$,
  $$values (pg_temp.id('ended_reg')::bigint, pg_temp.id('e_older')::bigint, 'en', 'queued')$$,
  'the row has the registration, the event and the person''s language');

select is((select count(*)::int from public.queue_talent_open(100000) q where q = pg_temp.id('ended_reg')::bigint), 0, 'a second run answers nothing for them');
select is((select count(*)::int from public.email_deliveries where email = 'ended@talentopen.test'), 1, 'and queues nothing');

select pg_temp.reg('ended', 'newer');
select public.queue_talent_open(100000);
select is((select count(*)::int from public.email_deliveries where email = 'ended@talentopen.test'), 1, 'a second attended event queues nothing');

update public.email_deliveries set status = 'failed' where email = 'ended@talentopen.test';
select public.queue_talent_open(100000);
select is((select count(*)::int from public.email_deliveries where email = 'ended@talentopen.test'), 1, 'nor does an earlier one that failed');

-- once per person, not per address: the person moves to a new one
update public.profiles set email = 'moved@talentopen.test' where id = pg_temp.id('ended')::uuid;
select public.queue_talent_open(100000);
select is(pg_temp.queued(), 'ended', 'a person who changed address gets no second one');

-- the mark comes after the event ended
update public.registrations set attended_at = now(), attended_via = 'manual' where user_id = pg_temp.id('absent')::uuid;
select public.queue_talent_open(100000);
select is(pg_temp.queued(), 'absent,ended', 'marked after the event ended: queued');

-- the running event ends
update public.events set ends_at = now() where id = pg_temp.id('e_running')::bigint;
select public.queue_talent_open(100000);
select is(pg_temp.queued(), 'absent,ended,running', 'queued from the moment the event ends');

-- Which event -----------------------------------------------------------------------------------------------------
do $$
begin
  -- registered for the newer one first
  perform pg_temp.reg('both', 'newer');
  perform set_config('t.both_reg', pg_temp.reg('both', 'older')::text, true);
  perform pg_temp.reg('fallback', 'cancelled');
  perform set_config('t.fallback_reg', pg_temp.reg('fallback', 'newer')::text, true);
end;
$$;
select public.queue_talent_open(100000);
select results_eq($$select registration_id from public.email_deliveries where kind = 'talent_open' and email = 'both@talentopen.test'$$,
  $$values (pg_temp.id('both_reg')::bigint)$$, 'two attended events: one email, about the one that ended first');
select results_eq($$select registration_id from public.email_deliveries where kind = 'talent_open' and email = 'fallback@talentopen.test'$$,
  $$values (pg_temp.id('fallback_reg')::bigint)$$, 'a cancelled event does not stand in the way of a later one');

-- Never after submitting or withdrawing ---------------------------------------------------------------------------
do $$
begin
  perform pg_temp.reg('submitted', 'older');
  perform pg_temp.reg('withdrawn', 'older');
  insert into public.talent_submission_log (user_id, submitted_at, withdrawn_at) values
    (pg_temp.id('submitted')::uuid, now(), null), (pg_temp.id('withdrawn')::uuid, now(), now());
end;
$$;
select public.queue_talent_open(100000);
select is((select count(*)::int from public.email_deliveries where email = 'submitted@talentopen.test'), 0, 'submitted: nothing');
select is((select count(*)::int from public.email_deliveries where email = 'withdrawn@talentopen.test'), 0, 'withdrawn: nothing');

-- Unsubscribes ----------------------------------------------------------------------------------------------------
do $$
declare v_source text;
begin
  -- the address in the profile is written differently from the normalized one in email_unsubscribes
  update public.profiles set email = 'Bounce@TalentOpen.test' where id = pg_temp.id('bounce')::uuid;
  foreach v_source in array array['link', 'header', 'profile', 'bounce', 'complaint'] loop
    perform pg_temp.reg(v_source, 'older');
    insert into public.email_unsubscribes (email, source) values (v_source || '@talentopen.test', v_source);
  end loop;
end;
$$;
select public.queue_talent_open(100000);
select is((select count(*)::int from public.email_deliveries where email = 'link@talentopen.test'), 1, 'unsubscribed by the link: still queued');
select is((select count(*)::int from public.email_deliveries where email = 'header@talentopen.test'), 1, 'by the header: still queued');
select is((select count(*)::int from public.email_deliveries where email = 'profile@talentopen.test'), 1, 'by the account''s checkbox: still queued');
select is((select count(*)::int from public.email_deliveries where lower(email) = 'bounce@talentopen.test'), 0, 'an address that hard-bounced, however written: nothing');
select is((select count(*)::int from public.email_deliveries where email = 'complaint@talentopen.test'), 0, 'an address that complained: nothing');

-- The limit -------------------------------------------------------------------------------------------------------
do $$
begin
  for n in 1..3 loop
    perform pg_temp.person('limit' || n);
    perform pg_temp.reg('limit' || n, 'older');
  end loop;
end;
$$;
select is((select count(*)::int from public.queue_talent_open(2)), 2, 'at most p_limit in one run');
select public.queue_talent_open(100000);
select is((select count(*)::int from public.email_deliveries where kind = 'talent_open' and email like 'limit%@talentopen.test'), 3, 'the next run takes the rest');

-- Who may call it -------------------------------------------------------------------------------------------------
select tests.login_anon();
select throws_ok($$select public.queue_talent_open(1)$$, '42501', null, 'anon cannot');
select tests.login_as(pg_temp.id('ended')::uuid);
select throws_ok($$select public.queue_talent_open(1)$$, '42501', null, 'a signed-in person cannot');
select tests.logout();
select is(has_function_privilege('service_role', 'public.queue_talent_open(int)', 'execute'), true, 'the service key may');
select results_eq(
  $$select prosecdef, proconfig collate "default", pg_get_function_result(oid) from pg_proc where oid = 'public.queue_talent_open(int)'::regprocedure$$,
  $$values (true, array['search_path=public'], 'SETOF bigint')$$,
  'security definer with search_path public, answering registration ids');
select is((select count(*)::int from pg_indexes where schemaname = 'public' and tablename = 'email_deliveries' and indexdef like 'CREATE UNIQUE INDEX%talent_open%'), 1,
  'one unique index holds the rule');

select col_default_is('public', 'email_deliveries', 'attempts', '0', 'a new row has had no attempts');

select * from finish();
rollback;
