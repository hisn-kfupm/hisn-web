-- The door team, «فريق الحضور» (spec §7.13): volunteers an admin adds by email. They see today's events, search one
-- event's registered people by name, and mark or undo attendance there. Names only.
--
-- A volunteer gets no policy on any table: profiles, registrations and the rest stay as closed to them as to any
-- visitor, and the functions below are all they have. Each one checks the caller itself. Being in the team never makes
-- anyone an admin (HR-4).

create table public.door_team (
  user_id uuid primary key references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

-- the admin reads it; it changes only through add_door_volunteer and remove_door_volunteer
alter table public.door_team enable row level security;
revoke all on public.door_team from anon, authenticated;
grant select on public.door_team to authenticated;
create policy door_team_select_admin on public.door_team
  for select to authenticated
  using (is_admin());

-- works_door: an admin, or a volunteer in the team now --------------------------------------------------------------------

create function public.works_door()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (select 1 from public.door_team where user_id = auth.uid())
$$;

-- is_door_event: whether a volunteer works at an event now. A published one that starts today in Riyadh, or whose
-- check-in is open: an evening event goes on after midnight, and one just after midnight opens the evening before. --------

create function public.is_door_event(p_status text, p_starts_at timestamptz, p_ends_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_status = 'published'
     and ((p_starts_at at time zone 'Asia/Riyadh')::date = (now() at time zone 'Asia/Riyadh')::date
          or (now() >= p_starts_at - interval '3 hours' and now() < p_ends_at))
$$;

-- fold_name: a name as the search compares it. The same rules as normalise() in lib/i18n/fold.ts: no vowel marks or
-- tatweel, one alef, ة = ه, ى = ي, lower case, single spaces. --------------------------------------------------------------

create function public.fold_name(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select trim(regexp_replace(
    translate(regexp_replace(lower(p_name), '[\u064B-\u0652\u0670\u0640]', '', 'g'), 'أإآةى', 'اااهي'),
    '\s+', ' ', 'g'))
$$;

-- add_door_volunteer, remove_door_volunteer: admins only. The volunteer needs an account with a profile first, so a
-- mistyped address is refused instead of waiting for whoever owns it. The address compared is the account's own. ----------

create function public.add_door_volunteer(p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select u.id into v_user
    from auth.users u
    join public.profiles p on p.id = u.id
   where lower(u.email) = lower(trim(p_email)) and not u.is_sso_user;
  if not found then
    return 'no_account';
  end if;

  insert into public.door_team (user_id) values (v_user) on conflict do nothing;
  return case when found then 'added' else 'already' end;
end;
$$;

create function public.remove_door_volunteer(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  delete from public.door_team where user_id = p_user_id;
  return case when found then 'removed' else 'not_found' end;
end;
$$;

-- door_events: today's events, soonest first. No counts and no meeting link. ----------------------------------------------

create function public.door_events()
returns table (id bigint, title text, starts_at timestamptz, ends_at timestamptz, format text, location text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
    select e.id, e.title, e.starts_at, e.ends_at, e.format, e.location
      from public.events e
     where public.is_door_event(e.status, e.starts_at, e.ends_at)
     order by e.starts_at, e.id;
end;
$$;

-- door_search: the people registered for one of today's events whose name has every word typed; 20 at most, and nothing
-- for fewer than two letters, so it is a search and not a list to copy. ---------------------------------------------------

create function public.door_search(p_event_id bigint, p_name text)
returns table (registration_id bigint, full_name_ar text, attended boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text := public.fold_name(p_name);
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_name is null or char_length(v_name) < 2 then
    return;
  end if;

  return query
    select r.id, p.full_name_ar, r.attended_at is not null
      from public.registrations r
      join public.events e on e.id = r.event_id
      join public.profiles p on p.id = r.user_id
     where r.event_id = p_event_id
       and r.status = 'registered'
       and public.is_door_event(e.status, e.starts_at, e.ends_at)
       and not exists (
         select 1 from unnest(string_to_array(v_name, ' ')) as word
          where strpos(public.fold_name(p.full_name_ar), word) = 0
       )
     order by p.full_name_ar, r.id
     limit 20;
end;
$$;

-- door_checked_in: the name and time the scanner shows after a scan. Only for someone already marked, so an id alone
-- gives no name; a volunteer sees only today's events. ----------------------------------------------------------------------

create function public.door_checked_in(p_registration_id bigint)
returns table (full_name_ar text, attended_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
    select p.full_name_ar, r.attended_at
      from public.registrations r
      join public.events e on e.id = r.event_id
      join public.profiles p on p.id = r.user_id
     where r.id = p_registration_id
       and r.attended_at is not null
       and (public.is_admin() or public.is_door_event(e.status, e.starts_at, e.ends_at));
end;
$$;

-- check_in, mark_attended, unmark_attended: as in A-22, and now for the door team too. A volunteer gets 'not_open' at any
-- event but today's, and 'own' for their own registration, which someone else has to mark; nothing changes for the
-- admin. -------------------------------------------------------------------------------------------------------------------

create or replace function public.check_in(p_registration_id bigint, p_version int, p_event_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := public.is_admin();
  v_user uuid;
  v_event bigint;
  v_event_status text;
  v_format text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_status text;
  v_version int;
  v_attended_at timestamptz;
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- A volunteer works at today's events only. Checked before the registration is read: at any other event every code has
  -- the same answer, so trying ids says nothing about who is registered on other days.
  if not v_admin and not exists (
    select 1 from public.events e where e.id = p_event_id and public.is_door_event(e.status, e.starts_at, e.ends_at)
  ) then
    return 'not_open';
  end if;

  -- The checks, in this order; the first that matches is the answer. A registration never moves to another event or
  -- person, so both can be read before the lock.
  select event_id, user_id into v_event, v_user from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  if v_event is distinct from p_event_id then
    return 'wrong_event';
  end if;

  if not v_admin and v_user = auth.uid() then
    return 'own';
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

create or replace function public.mark_attended(p_registration_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := public.is_admin();
  v_user uuid;
  v_event bigint;
  v_event_status text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_status text;
  v_attended_at timestamptz;
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select event_id, user_id into v_event, v_user from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  select status, starts_at, ends_at into v_event_status, v_starts_at, v_ends_at from public.events where id = v_event for update;

  -- a volunteer works at today's events only, and never on their own registration
  if not v_admin and not public.is_door_event(v_event_status, v_starts_at, v_ends_at) then
    return 'not_open';
  end if;

  if not v_admin and v_user = auth.uid() then
    return 'own';
  end if;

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

create or replace function public.unmark_attended(p_registration_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin boolean := public.is_admin();
  v_user uuid;
  v_event bigint;
  v_event_status text;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_attended_at timestamptz;
begin
  if not public.works_door() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select event_id, user_id into v_event, v_user from public.registrations where id = p_registration_id;
  if not found then
    return 'not_found';
  end if;

  select status, starts_at, ends_at into v_event_status, v_starts_at, v_ends_at from public.events where id = v_event for update;

  -- a volunteer works at today's events only, and never on their own registration
  if not v_admin and not public.is_door_event(v_event_status, v_starts_at, v_ends_at) then
    return 'not_open';
  end if;

  if not v_admin and v_user = auth.uid() then
    return 'own';
  end if;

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

-- Who may call what: Postgres and Supabase grant execute on a new function to everyone, so every restriction is an
-- explicit revoke. (check_in, mark_attended and unmark_attended keep A-22's grants.)

revoke execute on function public.works_door() from public, anon;
grant execute on function public.works_door() to authenticated;

revoke execute on function public.add_door_volunteer(text) from public, anon;
grant execute on function public.add_door_volunteer(text) to authenticated;

revoke execute on function public.remove_door_volunteer(uuid) from public, anon;
grant execute on function public.remove_door_volunteer(uuid) to authenticated;

revoke execute on function public.door_events() from public, anon;
grant execute on function public.door_events() to authenticated;

revoke execute on function public.door_search(bigint, text) from public, anon;
grant execute on function public.door_search(bigint, text) to authenticated;

revoke execute on function public.door_checked_in(bigint) from public, anon;
grant execute on function public.door_checked_in(bigint) to authenticated;

-- used only inside the functions above, which run as their owner
revoke execute on function public.is_door_event(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.fold_name(text) from public, anon, authenticated;
