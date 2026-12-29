-- The retry functions (spec §10.3, §11): who may call them, and claim_delivery's order of business. The sending itself is
-- tested in tests/db/outbox.test.ts and announce.test.ts. One transaction: now() is the same for every statement.
begin;
select plan(12);

do $$
begin
  perform set_config('t.event', tests.create_event(10)::text, true);
  perform set_config('t.reg', tests.add_registration(tests.create_user('a@retries.test'), current_setting('t.event')::bigint)::text, true);
end;
$$;
insert into public.email_deliveries (event_id, registration_id, kind, email)
values (current_setting('t.event')::bigint, current_setting('t.reg')::bigint, 'confirmation', ' A@Retries.test ');

select results_eq($$select status, attempts, maybe_sent, batch_key ~ '^confirmation-[0-9]+-[0-9a-f]{16}$' from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$,
  $$values ('queued'::text, 1, false, true)$$, 'a new row: claimed, counted, with its key');
select is((select maybe_sent_at from public.email_deliveries where email = ' A@Retries.test '), now(), 'and marked as possibly sent before anything goes');
select is_empty($$select * from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, 'claimed once');

update public.email_deliveries set attempted_at = now() - interval '5 minutes' where email = ' A@Retries.test ';
select results_eq($$select attempts, maybe_sent from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$,
  $$values (2, true)$$, 'its sender stopped: the second attempt, 5 minutes later, knows the first may have gone');
update public.email_deliveries set status = 'failed', attempted_at = now() - interval '59 minutes' where email = ' A@Retries.test ';
select is_empty($$select * from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, 'the third waits an hour');
update public.email_deliveries set attempted_at = now() - interval '1 hour' where email = ' A@Retries.test ';
select results_eq($$select attempts from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, $$values (3)$$, 'then goes');
update public.email_deliveries set status = 'failed', attempted_at = now() - interval '1 day' where email = ' A@Retries.test ';
select is_empty($$select * from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, 'and is the last');

-- the admin's resend of one that may have gone out, past its key's time
update public.email_deliveries set status = 'queued', attempted_at = null, maybe_sent_at = now() - interval '23 hours' where email = ' A@Retries.test ';
select is_empty($$select * from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, 'past its key''s time it is not handed out');
select is((select status from public.email_deliveries where email = ' A@Retries.test '), 'failed', 'but failed');

-- another kind is never this function's
insert into public.email_deliveries (event_id, kind, email) values (current_setting('t.event')::bigint, 'event_changed', 'b@retries.test');
select is_empty($$select * from public.claim_delivery(p_event_id => current_setting('t.event')::bigint)$$, 'a notice is not handed out here');

select results_eq(
  $$select p.proname::text collate "default", has_function_privilege('anon', p.oid, 'execute'),
           has_function_privilege('authenticated', p.oid, 'execute'), has_function_privilege('service_role', p.oid, 'execute')
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('claim_delivery', 'key_expired', 'notice_failures', 'notice_outdated', 'notices_due', 'requeue_notice', 'retry_due', 'retry_failed_notice')
     order by 1$$,
  $$values ('claim_delivery', false, false, true), ('key_expired', false, false, false), ('notice_failures', false, false, true),
           ('notice_outdated', false, false, false), ('notices_due', false, false, true),
           ('requeue_notice', false, false, false), ('retry_due', false, false, false), ('retry_failed_notice', false, false, true)$$,
  'only the service key may call the four the site uses; the others are internal');
select tests.login_as(tests.create_user('c@retries.test'));
select throws_ok($$select * from public.claim_delivery()$$, '42501', null, 'a signed-in person cannot claim emails');
select tests.logout();

select * from finish();
rollback;
