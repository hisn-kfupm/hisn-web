-- A-22 · Attendance (spec §7.12, §8.4): the mark on a registration, the functions that set and clear it, and
-- has_attended(), which opens the talent form (HR-9).
--
-- Like D2-9's functions, each one that changes a mark first locks the event row (select … for update), so a scan, an
-- undo and a cancel of the same event never interleave. Tables and functions are schema-qualified, as in D2-9.

-- The mark: when, and how. Only a registered person can carry it. ----------------------------------------------------

alter table public.registrations
  add column attended_at timestamptz,
  add column attended_via text,
  add constraint registrations_attended_via_chk check (attended_via in ('door', 'online', 'manual')),
  add constraint registrations_attended_pair_chk check ((attended_at is null) = (attended_via is null)),
  add constraint registrations_attended_registered_chk check (attended_at is null or status = 'registered');

-- Leaving 'registered' clears the mark, so the cancel functions (D2-9) stay as they are.
create function public.clear_attendance()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status <> 'registered' then
    new.attended_at := null;
    new.attended_via := null;
  end if;
  return new;
end;
$$;

create trigger registrations_clear_attendance
  before update on public.registrations
  for each row execute function public.clear_attendance();

-- check_in: the door scanner (A-24). The code carries the registration and its version, so a code from before a
-- cancellation no longer works. In-person events, from 3 hours before the start until the end. ----------------------

create function public.check_in(p_registration_id bigint, p_version int, p_event_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event bigint;
  v_event_status text;
  v_format text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_status text;
  v_version int;
  v_attended_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- The checks, in this order; the first that matches is the answer. A registration never moves to another event, so
  -- its event can be read before the lock.
  select event_id into v_event from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  if v_event is distinct from p_event_id then
    return 'wrong_event';
  end if;

  select status, format, starts_at, ends_at
    into v_event_status, v_format, v_starts_at, v_ends_at
    from public.events
   where id = v_event
     for update;

  -- Read under the lock; the row may have gone (a deleted account) while waiting for it.
  select status, registration_version, attended_at
    into v_status, v_version, v_attended_at
    from public.registrations
   where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  if v_status <> 'registered' or v_version is distinct from p_version then
    return 'not_registered';
  end if;

  if v_event_status <> 'published' or v_format <> 'in_person'
     or now() < v_starts_at - interval '3 hours' or now() >= v_ends_at then
    return 'not_open';
  end if;

  if v_attended_at is not null then
    return 'already';
  end if;

  update public.registrations set attended_at = now(), attended_via = 'door' where id = p_registration_id;
  return 'checked_in';
end;
$$;

-- mark_attended: by hand, from the registrations list (A-23). Any format, from 3 hours before the start, no end. -----

create function public.mark_attended(p_registration_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event bigint;
  v_event_status text;
  v_starts_at timestamptz;
  v_status text;
  v_attended_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select event_id into v_event from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  select status, starts_at into v_event_status, v_starts_at from public.events where id = v_event for update;

  select status, attended_at
    into v_status, v_attended_at
    from public.registrations
   where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  if v_status <> 'registered' then
    return 'not_registered';
  end if;

  if v_event_status <> 'published' or now() < v_starts_at - interval '3 hours' then
    return 'not_open';
  end if;

  if v_attended_at is not null then
    return 'already';
  end if;

  update public.registrations set attended_at = now(), attended_via = 'manual' where id = p_registration_id;
  return 'marked';
end;
$$;

-- unmark_attended: undoes a mark however it was made, at any time. ---------------------------------------------------

create function public.unmark_attended(p_registration_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event bigint;
  v_attended_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select event_id into v_event from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  perform 1 from public.events where id = v_event for update;

  select attended_at into v_attended_at from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  if v_attended_at is null then
    return 'not_marked';
  end if;

  update public.registrations set attended_at = null, attended_via = null where id = p_registration_id;
  return 'unmarked';
end;
$$;

-- check_in_online: a person confirming on the event's attendance page (A-26). The database can't check the code on
-- the screen, so the server does that first and only the service key may call this. Online events, from the start until
-- 15 minutes after the end: a scan made during the event may be confirmed just after it. ----------------------------

create function public.check_in_online(p_event_id bigint, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_status text;
  v_format text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_registration bigint;
  v_attended_at timestamptz;
begin
  select status, format, starts_at, ends_at
    into v_event_status, v_format, v_starts_at, v_ends_at
    from public.events
   where id = p_event_id
     for update;

  -- An unknown event has no registrations either, so it gives the same answer.
  select id, attended_at
    into v_registration, v_attended_at
    from public.registrations
   where event_id = p_event_id and user_id = p_user_id and status = 'registered';
  if not found then
    return 'not_registered';
  end if;

  if v_event_status <> 'published' or v_format <> 'online'
     or now() < v_starts_at or now() >= v_ends_at + interval '15 minutes' then
    return 'not_open';
  end if;

  if v_attended_at is not null then
    return 'already';
  end if;

  update public.registrations set attended_at = now(), attended_via = 'online' where id = v_registration;
  return 'checked_in';
end;
$$;

-- has_attended: whether the caller was marked at any published event. A read: it takes no lock. ----------------------

create function public.has_attended()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.registrations r
      join public.events e on e.id = r.event_id
     where r.user_id = auth.uid()
       and r.status = 'registered'
       and r.attended_at is not null
       and e.status = 'published'
  )
$$;

-- Who may call what (spec §8.4), as in D2-9: Postgres and Supabase grant execute on a new function to everyone, so
-- every restriction is an explicit revoke. The three admin functions also check is_admin() themselves.

revoke execute on function public.check_in(bigint, int, bigint) from public, anon;
grant execute on function public.check_in(bigint, int, bigint) to authenticated;

revoke execute on function public.mark_attended(bigint) from public, anon;
grant execute on function public.mark_attended(bigint) to authenticated;

revoke execute on function public.unmark_attended(bigint) from public, anon;
grant execute on function public.unmark_attended(bigint) to authenticated;

revoke execute on function public.check_in_online(bigint, uuid) from public, anon, authenticated;
grant execute on function public.check_in_online(bigint, uuid) to service_role;

revoke execute on function public.has_attended() from public, anon;
grant execute on function public.has_attended() to authenticated;
