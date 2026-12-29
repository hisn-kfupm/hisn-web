-- The limit on sign-in code attempts (spec §7.1): the counts, and that only the service key can touch them. The action
-- is tested in tests/db/sign-in-limit.test.ts.
begin;
select plan(11);

select is((select count(public.start_code_attempt('visitor-a', 'a1'))::int from generate_series(1, 5)), 5, 'five attempts for one address');
select is(public.start_code_attempt('visitor-a', 'a1'), null, 'the sixth is refused');
select isnt(public.start_code_attempt('visitor-a', 'a2'), null, 'another address still has its own');
select is((select count(*)::int from public.sign_in_attempts where address = 'a1'), 5, 'a refused attempt is not counted');
select is((select count(public.start_code_attempt('visitor-a', 'x' || n))::int from generate_series(1, 30) as n), 24, 'thirty from one visitor in all');
select isnt(public.start_code_attempt('visitor-b', 'b1'), null, 'another visitor is not held up');
select isnt(public.start_code_attempt(null, 'c1'), null, 'no visitor known: the address alone is counted');

update public.sign_in_attempts set created_at = now() - interval '10 minutes' where visitor = 'visitor-a';
select isnt(public.start_code_attempt('visitor-a', 'a1'), null, 'ten minutes later it is free again');
select is((select count(*)::int from public.sign_in_attempts where visitor = 'visitor-a'), 1, 'and the old rows are gone');

select tests.login_as(tests.create_user('a@attempts.test'));
select throws_ok($$select public.start_code_attempt('v', 'a')$$, '42501', null, 'a signed-in person cannot count attempts');
select throws_ok($$select * from public.sign_in_attempts$$, '42501', null, 'nor read them');
select tests.logout();

select * from finish();
rollback;
