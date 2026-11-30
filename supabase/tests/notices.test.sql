-- D2-14 · start_notice, claim_notice_batch, requeue_failed_notice and finish_notice_batch (spec §7.11, §10.3).
-- Ids are kept in transaction-local settings (t.*) so they can be read under any role. Addresses end in
-- @notices.test, so the checks never count rows other database tests left behind. One transaction: now() is the
-- same for every statement, so a claim's attempted_at is now() and "minutes ago" is set by hand.
begin;
select plan(58);

-- Fixtures (as postgres) ----------------------------------------------------------------------------------------
do $$
begin
  perform set_config('t.pub',     tests.create_event(10)::text, true);
  perform set_config('t.draft',   tests.create_event(10, 'draft')::text, true);
  perform set_config('t.canc',    tests.create_event(10, 'cancelled')::text, true);
  perform set_config('t.claims',  tests.create_event(10)::text, true);
  perform set_config('t.skips',   tests.create_event(10)::text, true);
  perform set_config('t.stops',   tests.create_event(10)::text, true);
  perform set_config('t.changes', tests.create_event(10)::text, true);

  perform set_config('t.r1', tests.create_user('r1@notices.test')::text, true);
  perform set_config('t.r2', tests.create_user('r2@notices.test')::text, true);
  perform set_config('t.w1', tests.create_user('w1@notices.test')::text, true);
  perform set_config('t.c1', tests.create_user('c1@notices.test')::text, true);
  perform set_config('t.en', tests.create_user('en@notices.test')::text, true);
  update public.profiles set locale = 'en' where id in (current_setting('t.r2')::uuid, current_setting('t.en')::uuid);
  -- r1 left the announcements: notices about their own registration still reach them
  insert into public.email_unsubscribes (email, source) values ('r1@notices.test', 'link');

  perform tests.add_registration(current_setting('t.r1')::uuid, current_setting('t.canc')::bigint, 'registered');
  perform tests.add_registration(current_setting('t.r2')::uuid, current_setting('t.canc')::bigint, 'registered');
  perform tests.add_registration(current_setting('t.w1')::uuid, current_setting('t.canc')::bigint, 'waitlisted');
  perform tests.add_registration(current_setting('t.c1')::uuid, current_setting('t.canc')::bigint, 'cancelled');
  perform tests.add_registration(current_setting('t.en')::uuid, current_setting('t.pub')::bigint, 'registered');
  perform tests.add_registration(current_setting('t.w1')::uuid, current_setting('t.pub')::bigint, 'waitlisted');
  perform tests.add_registration(current_setting('t.r1')::uuid, current_setting('t.changes')::bigint, 'registered');
end;
$$;

-- start_notice --------------------------------------------------------------------------------------------------
select is(
  public.start_notice(current_setting('t.pub')::bigint, 'announcement',
    '[{"email": "a1@notices.test", "locale": "ar"}, {"email": "a2@notices.test", "locale": "en"}, {"email": "a3@notices.test", "locale": "ar"}]'),
  3, 'an announcement queues one row per recipient and answers how many');
select results_eq(
  $$select email collate "default", locale collate "default", status collate "default", registration_id from public.email_deliveries
     where event_id = current_setting('t.pub')::bigint and kind = 'announcement' order by id$$,
  $$values ('a1@notices.test', 'ar', 'queued', null::bigint), ('a2@notices.test', 'en', 'queued', null), ('a3@notices.test', 'ar', 'queued', null)$$,
  'each row has the recipient''s address and language, queued, in the given order');
select isnt((select announcement_started_at from public.events where id = current_setting('t.pub')::bigint), null,
  'the event is marked announced');
select throws_ok($$select public.start_notice(current_setting('t.pub')::bigint, 'announcement', '[{"email": "a4@notices.test", "locale": "ar"}]')$$,
  'P0001', 'already_started', 'an event is announced once');

select throws_ok($$select public.start_notice(current_setting('t.draft')::bigint, 'announcement', '[{"email": "a1@notices.test", "locale": "ar"}]')$$,
  'P0001', 'not_published', 'a draft is never announced');
select is((select count(*)::int from public.email_deliveries where event_id = current_setting('t.draft')::bigint), 0, 'and nothing is queued for it');
select is((select announcement_started_at from public.events where id = current_setting('t.draft')::bigint), null, 'nor is it marked announced');
select throws_ok($$select public.start_notice(current_setting('t.canc')::bigint, 'announcement', '[]')$$,
  'P0001', 'not_published', 'a cancelled event is never announced');
select throws_ok($$select public.start_notice(current_setting('t.claims')::bigint, 'announcement', '[{"locale": "ar"}]')$$,
  '23502', null, 'a recipient without an address is refused');
select is((select announcement_started_at from public.events where id = current_setting('t.claims')::bigint), null,
  'a refused start leaves the event unannounced: all or nothing');

select throws_ok($$select public.start_notice(current_setting('t.pub')::bigint, 'event_cancelled')$$,
  'P0001', 'not_cancelled', 'only a cancelled event is told it is cancelled');
select is(public.start_notice(current_setting('t.canc')::bigint, 'event_cancelled'), 3,
  'a cancellation goes to the registered and the waitlisted, not the cancelled');
select results_eq(
  $$select d.email collate "default", d.locale collate "default", r.status collate "default"
      from public.email_deliveries d join public.registrations r on r.id = d.registration_id
     where d.event_id = current_setting('t.canc')::bigint and d.kind = 'event_cancelled' order by d.email$$,
  $$values ('r1@notices.test', 'ar', 'registered'), ('r2@notices.test', 'en', 'registered'), ('w1@notices.test', 'ar', 'waitlisted')$$,
  'each row carries its registration and the person''s email language');
select throws_ok($$select public.start_notice(current_setting('t.canc')::bigint, 'event_cancelled')$$,
  'P0001', 'already_started', 'an event is told it is cancelled once');
select results_eq(
  $$select email collate "default" from public.claim_notice_batch(current_setting('t.canc')::bigint, 'event_cancelled', null, 100) order by email$$,
  $$values ('r1@notices.test'), ('r2@notices.test'), ('w1@notices.test')$$,
  'an unsubscribe from the announcements never holds back a notice about one''s own registration');

select is(public.start_notice(current_setting('t.pub')::bigint, 'event_changed'), 1, 'a change notice goes to the registered only');
select is((select locale from public.email_deliveries where event_id = current_setting('t.pub')::bigint and kind = 'event_changed'), 'en',
  'in the registrant''s email language');
select throws_ok($$select public.start_notice(current_setting('t.pub')::bigint, 'event_changed')$$,
  'P0001', 'in_progress', 'a change notice cannot start while one is still queued');
select throws_ok($$select public.start_notice(current_setting('t.canc')::bigint, 'event_changed')$$,
  'P0001', 'not_published', 'a cancelled event is not told of a change');
select throws_ok($$select public.start_notice(current_setting('t.pub')::bigint, 'confirmation')$$, '22023', 'invalid_kind', 'only the three notice kinds');
select throws_ok($$select public.start_notice(999999999, 'event_changed')$$, 'P0002', 'not_found', 'an unknown event');

-- a failed change notice is superseded by the next one
select public.start_notice(current_setting('t.changes')::bigint, 'event_changed');
update public.email_deliveries set status = 'failed', error = 'down' where event_id = current_setting('t.changes')::bigint and kind = 'event_changed';
select is(public.start_notice(current_setting('t.changes')::bigint, 'event_changed'), 1, 'a later change notice starts');
select results_eq(
  $$select status collate "default", error collate "default" from public.email_deliveries
     where event_id = current_setting('t.changes')::bigint and kind = 'event_changed' order by id$$,
  $$values ('skipped', 'superseded by a later change notice'), ('queued', null)$$,
  'and the earlier one''s failed row is superseded, so "resend to failed only" never sends out-of-date details');

-- claim_notice_batch --------------------------------------------------------------------------------------------
select public.start_notice(current_setting('t.claims')::bigint, 'announcement',
  '[{"email": "c1@notices.test", "locale": "ar"}, {"email": "c2@notices.test", "locale": "ar"}, {"email": "c3@notices.test", "locale": "en"}]');
select results_eq(
  $$select email collate "default", batch_key collate "default", attempted_at = now(), retaken from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)$$,
  format($$values ('c1@notices.test', 'announcement-event-%1$s-run-1-batch-1', true, false), ('c2@notices.test', 'announcement-event-%1$s-run-1-batch-1', true, false)$$, current_setting('t.claims')),
  'the first claim takes the oldest rows, keyed batch 1 of run 1, claims them now, and is not retaken');
select results_eq(
  $$select email collate "default", batch_key collate "default" from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)$$,
  format($$values ('c3@notices.test', 'announcement-event-%s-run-1-batch-2')$$, current_setting('t.claims')),
  'the next claim takes the rest as batch 2; a batch claimed a moment ago is left to its call');
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)), 0,
  'nothing left to claim');

update public.email_deliveries set attempted_at = now() - interval '4 minutes'
 where event_id = current_setting('t.claims')::bigint and batch_key like '%-batch-1';
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)), 0,
  'a batch claimed 4 minutes ago still belongs to its call');
update public.email_deliveries set attempted_at = now() - interval '6 minutes'
 where event_id = current_setting('t.claims')::bigint and batch_key like '%-batch-1';
select results_eq(
  $$select email collate "default", batch_key collate "default", attempted_at = now(), retaken from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)$$,
  format($$values ('c1@notices.test', 'announcement-event-%1$s-run-1-batch-1', true, true), ('c2@notices.test', 'announcement-event-%1$s-run-1-batch-1', true, true)$$, current_setting('t.claims')),
  'one claimed over 5 minutes ago and still queued goes again under its own key, claimed anew, and retaken (it may have gone)');
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 2)), 0,
  'and is then held by its new claim');

select public.start_notice(current_setting('t.skips')::bigint, 'announcement',
  '[{"email": "s1@notices.test", "locale": "ar"}, {"email": "s2@notices.test", "locale": "ar"}, {"email": "s3@notices.test", "locale": "ar"}]');
insert into public.email_unsubscribes (email, source) values ('s1@notices.test', 'link');
select results_eq(
  $$select email collate "default" from public.claim_notice_batch(current_setting('t.skips')::bigint, 'announcement', null, 2)$$,
  $$values ('s2@notices.test')$$,
  'an address unsubscribed since the start is not handed out');
select is((select status from public.email_deliveries where event_id = current_setting('t.skips')::bigint and email = 's1@notices.test'), 'skipped',
  'it is skipped');
-- s2's batch stalls, then s2 unsubscribes: the batch sent again re-checks too
update public.email_deliveries set attempted_at = now() - interval '6 minutes' where event_id = current_setting('t.skips')::bigint and email = 's2@notices.test';
insert into public.email_unsubscribes (email, source) values ('s2@notices.test', 'header');
select results_eq(
  $$select email collate "default" from public.claim_notice_batch(current_setting('t.skips')::bigint, 'announcement', null, 2)$$,
  $$values ('s3@notices.test')$$,
  'a batch sent again re-checks unsubscribes too (an emptied batch is passed over for the next)');
select throws_ok($$select * from public.claim_notice_batch(current_setting('t.skips')::bigint, 'announcement', null, 101)$$,
  '22023', 'invalid_size', 'a batch is at most 100');

select public.start_notice(current_setting('t.stops')::bigint, 'announcement',
  '[{"email": "x1@notices.test", "locale": "ar"}, {"email": "x2@notices.test", "locale": "ar"}, {"email": "x3@notices.test", "locale": "ar"}]');
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.stops')::bigint, 'announcement', null, 1)), 1,
  'x1 is claimed and being sent');
update public.events set status = 'draft' where id = current_setting('t.stops')::bigint;
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.stops')::bigint, 'announcement', null, 1)), 0,
  'an announcement waits while its event is unpublished');
select is((select count(*)::int from public.email_deliveries where event_id = current_setting('t.stops')::bigint and status = 'queued'), 3,
  'and skips nobody');
update public.events set status = 'published' where id = current_setting('t.stops')::bigint;
select results_eq(
  $$select email collate "default" from public.claim_notice_batch(current_setting('t.stops')::bigint, 'announcement', null, 1)$$,
  $$values ('x2@notices.test')$$,
  'published again, it goes on');
update public.events set status = 'cancelled' where id = current_setting('t.stops')::bigint;
select is((select count(*)::int from public.claim_notice_batch(current_setting('t.stops')::bigint, 'announcement', null, 1)), 0,
  'once its event is cancelled it stops');
select results_eq(
  $$select email collate "default", status collate "default", error collate "default" from public.email_deliveries where event_id = current_setting('t.stops')::bigint order by id$$,
  $$values ('x1@notices.test', 'queued', null), ('x2@notices.test', 'queued', null), ('x3@notices.test', 'skipped', 'the event was cancelled')$$,
  'the rows not held by a call are skipped; the batches being sent are left to finish');

-- finish_notice_batch and requeue_failed_notice -----------------------------------------------------------------
select lives_ok(
  format($$select public.finish_notice_batch('announcement-event-%s-run-1-batch-1', now(), '[{"id": %s, "status": "sent", "provider_message_id": "m-1"}, {"id": %s, "status": "failed", "error": "down"}]')$$,
    current_setting('t.claims'),
    (select id from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c1@notices.test'),
    (select id from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c2@notices.test')),
  'finish_notice_batch records each row''s result');
select results_eq(
  $$select email collate "default", status collate "default", provider_message_id collate "default", error collate "default" from public.email_deliveries
     where event_id = current_setting('t.claims')::bigint and email in ('c1@notices.test', 'c2@notices.test') order by email$$,
  $$values ('c1@notices.test', 'sent', 'm-1', null), ('c2@notices.test', 'failed', null, 'down')$$,
  'sent with its message id; failed with its error');
select lives_ok(
  format($$select public.finish_notice_batch('announcement-event-%s-run-1-batch-1', now(), '[{"id": %s, "status": "failed", "error": "wrong batch"}]')$$,
    current_setting('t.claims'), (select id from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c3@notices.test')),
  'a finish naming a row of another batch, claimed at the same moment');
select is((select status from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c3@notices.test'), 'queued',
  'changes nothing either');
select lives_ok(
  format($$select public.finish_notice_batch('announcement-event-%s-run-1-batch-2', now() - interval '6 minutes', '[{"id": %s, "status": "failed", "error": "late"}]')$$,
    current_setting('t.claims'), (select id from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c3@notices.test')),
  'a finish from a claim that is no longer current');
select is((select status from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c3@notices.test'), 'queued',
  'changes nothing');
select lives_ok(
  format($$select public.finish_notice_batch('announcement-event-%s-run-1-batch-1', now(), '[{"id": %s, "status": "failed", "error": "again"}]')$$,
    current_setting('t.claims'), (select id from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c1@notices.test')),
  'a finish for a row already recorded');
select is((select status from public.email_deliveries where event_id = current_setting('t.claims')::bigint and email = 'c1@notices.test'), 'sent',
  'never overwrites it');

select is(public.requeue_failed_notice(current_setting('t.claims')::bigint, 'announcement', 100), 2,
  'resending the failed starts the next run');
select results_eq(
  $$select email collate "default", status collate "default", batch_key collate "default", attempted_at from public.email_deliveries
     where event_id = current_setting('t.claims')::bigint and email = 'c2@notices.test'$$,
  format($$values ('c2@notices.test', 'queued', 'announcement-event-%s-run-2-batch-1', null::timestamptz)$$, current_setting('t.claims')),
  'the failed row is queued again, keyed batch 1 of run 2 at once; nothing loses its key');
select results_eq(
  $$select email collate "default", batch_key collate "default", retaken from public.claim_notice_batch(current_setting('t.claims')::bigint, 'announcement', null, 100)$$,
  format($$values ('c2@notices.test', 'announcement-event-%s-run-2-batch-1', false)$$, current_setting('t.claims')),
  'and goes next, under that key, not retaken (that key was never tried)');
select is(public.requeue_failed_notice(current_setting('t.skips')::bigint, 'announcement', 100), 2,
  'a resend with nothing failed still answers the next run');
update public.email_deliveries set status = 'failed' where event_id = current_setting('t.stops')::bigint and email in ('x1@notices.test', 'x2@notices.test');
select is(public.requeue_failed_notice(current_setting('t.stops')::bigint, 'announcement', 1), 2, 'resending two failed rows in batches of one');
select results_eq(
  $$select email collate "default", batch_key collate "default" from public.email_deliveries
     where event_id = current_setting('t.stops')::bigint and status = 'queued' order by id$$,
  format($$values ('x1@notices.test', 'announcement-event-%1$s-run-2-batch-1'), ('x2@notices.test', 'announcement-event-%1$s-run-2-batch-2')$$, current_setting('t.stops')),
  'keys them as two batches');
select is((select status from public.email_deliveries where event_id = current_setting('t.skips')::bigint and email = 's1@notices.test'), 'skipped',
  'and leaves skipped rows skipped');

-- a row of another kind is never touched by finish_notice_batch
insert into public.email_deliveries (event_id, kind, email, locale, batch_key, attempted_at)
values (current_setting('t.pub')::bigint, 'confirmation', 'tx@notices.test', 'ar', 'k-tx', now());
select lives_ok(
  format($$select public.finish_notice_batch('k-tx', now(), '[{"id": %s, "status": "sent", "provider_message_id": "m-tx"}]')$$,
    (select id from public.email_deliveries where email = 'tx@notices.test')),
  'a finish naming a transactional row');
select is((select status from public.email_deliveries where email = 'tx@notices.test'), 'queued', 'leaves it to the outbox');

-- Who may call what ---------------------------------------------------------------------------------------------
select tests.login_as(current_setting('t.r1')::uuid);
select throws_ok($$select public.start_notice(current_setting('t.pub')::bigint, 'event_changed')$$, '42501', null,
  'a signed-in person cannot start a notice');
select tests.logout();

select results_eq(
  $$select p.proname::text collate "default", pg_get_function_identity_arguments(p.oid), pg_get_function_result(p.oid),
           l.lanname::text collate "default", p.prosecdef, p.proconfig collate "default",
           has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'),
           has_function_privilege('service_role', p.oid, 'execute')
      from pg_proc p
      join pg_language l on l.oid = p.prolang
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('start_notice', 'claim_notice_batch', 'requeue_failed_notice', 'finish_notice_batch')
     order by 1$$,
  $$values
    ('claim_notice_batch', 'p_event_id bigint, p_kind text, p_run integer, p_size integer', 'TABLE(id bigint, event_id bigint, registration_id bigint, kind text, email text, locale text, status text, batch_key text, created_at timestamp with time zone, attempted_at timestamp with time zone, retaken boolean)', 'plpgsql', true, array['search_path=public'], false, false, true),
    ('finish_notice_batch', 'p_key text, p_claimed_at timestamp with time zone, p_results jsonb', 'void', 'plpgsql', true, array['search_path=public'], false, false, true),
    ('requeue_failed_notice', 'p_event_id bigint, p_kind text, p_size integer', 'integer', 'plpgsql', true, array['search_path=public'], false, false, true),
    ('start_notice', 'p_event_id bigint, p_kind text, p_recipients jsonb', 'integer', 'plpgsql', true, array['search_path=public'], false, false, true)$$,
  'each function has its arguments and result, is security definer with search_path public, and only the service key may call it');

select * from finish();
rollback;
