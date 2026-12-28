-- A-27 · "Your talent form is open" (spec §10.7): one email per person, ever, after the first event they attended has
-- ended. The cron (app/api/cron/flush-email) calls queue_talent_open with the service key while the form is open.

alter table public.email_deliveries
  drop constraint email_deliveries_kind_check,
  add constraint email_deliveries_kind_check check (kind in (
    'announcement', 'confirmation', 'promoted', 'waitlist_joined',
    'cancel_confirmation', 'event_cancelled', 'event_changed', 'talent_open'
  ));

-- How many times the talent email was tried: lib/email/talent-open.ts counts each attempt before it sends, and stops at
-- 3. The other kinds are tried once and leave it at 0.
alter table public.email_deliveries add column attempts int not null default 0;

-- The database itself allows one per address, whatever the code does and however many runs overlap.
create unique index email_deliveries_talent_open_key on public.email_deliveries ((lower(trim(email)))) where kind = 'talent_open';

-- queue_talent_open: queues up to p_limit and answers their registrations. ------------------------------------------
-- The email is about the earliest-ended published event the person attended. Any earlier talent_open row counts, sent
-- or not, to this address or to one the person had before. Of the unsubscribes only a bounce or a complaint counts:
-- this isn't an announcement, but those addresses get no more mail (suppress_email, A-18, keeps their source).

create function public.queue_talent_open(p_limit int)
returns setof bigint
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  insert into public.email_deliveries (event_id, registration_id, kind, email, locale)
  select f.event_id, f.registration_id, 'talent_open', f.email, f.locale
    from (
      select distinct on (p.id) p.id, p.email, p.locale, r.id as registration_id, r.event_id, e.ends_at
        from public.registrations r
        join public.events e on e.id = r.event_id
        join public.profiles p on p.id = r.user_id
       where r.attended_at is not null
         and e.status = 'published'
         and e.ends_at <= now()
         and not exists (select 1 from public.talent_submission_log l where l.user_id = p.id)
         and not exists (
           select 1 from public.email_deliveries d
            where d.kind = 'talent_open' and lower(trim(d.email)) = lower(trim(p.email)))
         and not exists (
           select 1 from public.email_deliveries d
             join public.registrations earlier on earlier.id = d.registration_id
            where d.kind = 'talent_open' and earlier.user_id = p.id)
         and not exists (
           select 1 from public.email_unsubscribes u
            where u.email = lower(trim(p.email)) and u.source in ('bounce', 'complaint'))
       order by p.id, e.ends_at, r.id
    ) f
   order by f.ends_at, f.registration_id
   limit p_limit
  -- a run at the same time may have queued the same person: its row stands
  on conflict do nothing
  returning registration_id;
end;
$$;

-- Postgres grants execute on a new function to public, and Supabase's default privileges to anon and authenticated.
revoke execute on function public.queue_talent_open(int) from public, anon, authenticated;
grant execute on function public.queue_talent_open(int) to service_role;
