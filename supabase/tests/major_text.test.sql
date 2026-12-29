-- «هندسة أخرى» (ENG_OTHER) may carry the person's own major, as «أخرى» (OTHER) must. The site asks for both; the
-- database also accepts ENG_OTHER without it, for the profiles saved before the question existed.
begin;
select plan(8);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000e0a1', 'major-text@test.local');
insert into public.profiles (id, email, full_name_ar, major_code, academic_level_code, gender)
values ('00000000-0000-4000-8000-00000000e0a1', 'major-text@test.local', 'مستخدم تجريبي', 'EE', 'BACHELOR', 'male');

create function pg_temp.set_major(p_code text, p_other text) returns void language sql as $$
  update public.profiles set major_code = p_code, major_other = p_other where id = '00000000-0000-4000-8000-00000000e0a1'
$$;

select lives_ok($$select pg_temp.set_major('ENG_OTHER', 'هندسة التعدين')$$, 'ENG_OTHER with its text is accepted');
select is((select major_other from public.profiles where id = '00000000-0000-4000-8000-00000000e0a1'), 'هندسة التعدين', 'and the text is kept');
select lives_ok($$select pg_temp.set_major('ENG_OTHER', null)$$, 'ENG_OTHER without it is accepted: older profiles');
select throws_ok($$select pg_temp.set_major('ENG_OTHER', ' x ')$$, '23514', null, 'ENG_OTHER with one letter is refused');
select throws_ok($$select pg_temp.set_major('ENG_OTHER', repeat('x', 81))$$, '23514', null, 'ENG_OTHER with 81 letters is refused');
select throws_ok($$select pg_temp.set_major('OTHER', null)$$, '23514', null, 'OTHER still needs its text');
select lives_ok($$select pg_temp.set_major('OTHER', 'الاقتصاد')$$, 'OTHER with its text is accepted');
select throws_ok($$select pg_temp.set_major('EE', 'هندسة التعدين')$$, '23514', null, 'a listed major takes no text');

select * from finish();
rollback;
