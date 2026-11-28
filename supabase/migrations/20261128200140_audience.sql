-- D2-13 · The announcement audience and unsubscribing (spec §10.2, §10.4).
-- Server only: both run with the service key (lib/email/audience.ts). The audience lists people's addresses, and
-- an unsubscribe changes someone else's profile, so neither is ever callable by anon or a signed-in person.

-- announcement_audience: who an announcement goes to, each with their email language -------------------------------
-- (profiles with the box ticked) ∪ (signups with no account) − (email_unsubscribes), on the normalized address.
-- Once an account exists for an address its box decides, and its locale is the email's language; a newsletter-only
-- address gets the language of the page it signed up on. The two halves never share an address (the second leaves
-- out every address with an account); lib/email/audience.ts still keeps one entry per address.

create function public.announcement_audience()
returns table(email text, locale text)
language sql
stable
security definer
set search_path = public
as $$
  select a.email, a.locale from (
    (select lower(trim(p.email)) as email, p.locale from profiles p where p.announcements_opt_in)
    union
    (select lower(trim(s.email)), s.locale from signups s
       where not exists (select 1 from profiles p where lower(trim(p.email)) = lower(trim(s.email))))
  ) a
  where not exists (select 1 from email_unsubscribes u where u.email = a.email) -- u.email is always normalized (A-3 check)
$$;

-- unsubscribe_email: the unsubscribe link and the one-click header (spec §10.2's table) -----------------------------
-- Records the unsubscribe and unticks a matching profile, together. The first unsubscribe is kept (on conflict do
-- nothing), like the account's own (D2-6): its source and time stay as they were. A profile matches on its
-- normalized address, like the audience above, and changes only while its box is ticked: a repeat (a mail client
-- retrying, an old email's link) leaves the time the person opted out as it was (spec §7.9: repeat use, no change).

create function public.unsubscribe_email(p_email text, p_source text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := lower(trim(p_email));
begin
  -- Only an empty value is refused: an address that was good enough to send to is always good enough to leave.
  if v is null or v = '' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  -- "is null" is needed: null not in (...) is null, which would not raise.
  if p_source is null or p_source not in ('link', 'header') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;

  insert into email_unsubscribes (email, source) values (v, p_source)
  on conflict (email) do nothing;

  update profiles set announcements_opt_in = false, announcements_updated_at = now()
   where lower(trim(email)) = v and announcements_opt_in;
end;
$$;

-- Who may call what. Postgres grants execute on a new function to public, and Supabase's default privileges grant
-- it to anon, authenticated and service_role, so every restriction is an explicit revoke.

revoke execute on function public.announcement_audience() from public, anon, authenticated;
grant execute on function public.announcement_audience() to service_role;

revoke execute on function public.unsubscribe_email(text, text) from public, anon, authenticated;
grant execute on function public.unsubscribe_email(text, text) to service_role;
