-- A-18 · suppress_email: a hard bounce or a spam complaint (spec §10.2).
-- Called by the Resend webhook (app/api/webhooks/resend) with the service key; never by anon or a signed-in person.
--
-- Unlike unsubscribe_email, the source always ends up as the bounce or complaint: the talent email (A-27) skips those
-- addresses, and an earlier 'link', 'header' or 'profile' row would hide it. created_at stays as the first time the
-- address was unsubscribed. The profile's choice turns off too, because the export reads it as contact permission;
-- it changes only while it is on, so a repeated event keeps the time the person opted out.

create function public.suppress_email(p_email text, p_source text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := lower(trim(p_email));
begin
  if v is null or v = '' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  -- "is null" is needed: null not in (...) is null, which would not raise.
  if p_source is null or p_source not in ('bounce', 'complaint') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;

  insert into email_unsubscribes (email, source) values (v, p_source)
  on conflict (email) do update set source = excluded.source;

  update profiles set announcements_opt_in = false, announcements_updated_at = now()
   where lower(trim(email)) = v and announcements_opt_in;
end;
$$;

-- Postgres grants execute on a new function to public, and Supabase's default privileges to anon and authenticated.
revoke execute on function public.suppress_email(text, text) from public, anon, authenticated;
grant execute on function public.suppress_email(text, text) to service_role;
