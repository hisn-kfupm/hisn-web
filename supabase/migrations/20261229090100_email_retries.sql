-- Emails about a registration are tried up to three times (spec §10.3, §11): confirmation, promoted, waitlist_joined and
-- cancel_confirmation (lib/email/outbox.ts), and the change and cancellation notices (lib/email/announce.ts). Again 5
-- minutes after the first attempt and an hour after the second, by the cron; after that the admin can resend.
--
-- Never sent twice. An attempt is counted, under the row's lock, before it sends. One the provider clearly refused can't
-- have gone out, so another is safe. One whose answer was lost may have: it is only ever tried again under the same
-- idempotency key, and only while Resend still remembers that key (24 hours; here 23).

-- When the first attempt that may have gone out was made; null while none can have. Set before each attempt, and taken
-- back when the provider refused it.
alter table public.email_deliveries add column maybe_sent_at timestamptz;

-- Whether an email tried p_attempts times, last at p_attempted_at, may be tried again now. Internal.
create function public.retry_due(p_attempts int, p_attempted_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_attempted_at is null
      or p_attempted_at <= now() - case when p_attempts >= 2 then interval '1 hour' else interval '5 minutes' end
$$;

-- Whether an email that may have gone out is past its key: it can't be tried again without risking a second one. Internal.
create function public.key_expired(p_maybe_sent_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(p_maybe_sent_at <= now() - interval '23 hours', false)
$$;

-- claim_delivery: the next email about a registration to send ------------------------------------------------------
-- The oldest one that is new, was tried and may be again, or was left by a sender that stopped, among these
-- registrations, this event or those queued before a time. It is counted, marked as possibly sent and given its key
-- (batch_key) before it is answered; maybe_sent says whether an earlier attempt may have gone out. No row: nothing left.
-- On the way:
-- - one that may have gone out and is past its key, or whose third sender stopped, is failed;
-- - one tried before that no longer holds is skipped: a newer email about the same registration was queued (the person
--   cancelled, or got a seat), or the event is no longer on or is over.
-- A failure from before attempts were counted (attempts 0) is left to the admin.

create function public.claim_delivery(p_registration_ids bigint[] default null, p_event_id bigint default null, p_created_before timestamptz default null)
returns table(id bigint, event_id bigint, registration_id bigint, kind text, email text, locale text, status text,
              batch_key text, created_at timestamptz, attempted_at timestamptz, attempts int, maybe_sent boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  d public.email_deliveries;
begin
  loop
    select * into d
      from public.email_deliveries e
     where e.kind in ('confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation')
       and (p_registration_ids is null or e.registration_id = any (p_registration_ids))
       and (p_event_id is null or e.event_id = p_event_id)
       and (p_created_before is null or e.created_at < p_created_before)
       and (e.status = 'queued' or (e.status = 'failed' and e.attempts in (1, 2) and not public.key_expired(e.maybe_sent_at)))
       and public.retry_due(e.attempts, e.attempted_at)
     order by e.id
     limit 1
       for update skip locked;
    if not found then
      return;
    end if;

    if public.key_expired(d.maybe_sent_at) or (d.attempts >= 3 and d.attempted_at is not null) then
      update public.email_deliveries set status = 'failed', error = coalesce(error, 'stopped while sending') where id = d.id;
      continue;
    end if;

    if d.attempts > 0 and (
      exists (select 1 from public.email_deliveries newer
               where newer.registration_id = d.registration_id and newer.id > d.id
                 and newer.kind in ('confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation'))
      or (d.kind <> 'cancel_confirmation'
          and not exists (select 1 from public.events ev where ev.id = d.event_id and ev.status = 'published' and ev.ends_at > now()))
    ) then
      update public.email_deliveries set status = 'skipped', error = 'out of date before it could be sent' where id = d.id;
      continue;
    end if;

    return query
      update public.email_deliveries u
         set status = 'queued', attempts = u.attempts + 1, attempted_at = now(), maybe_sent_at = coalesce(u.maybe_sent_at, now()),
             -- with the address, so another database's row of the same number never shares the key
             batch_key = format('%s-%s-%s', u.kind, u.id, left(encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex'), 16))
       where u.id = d.id
      returning u.id, u.event_id, u.registration_id, u.kind, u.email, u.locale, u.status, u.batch_key, u.created_at, u.attempted_at,
                u.attempts, d.maybe_sent_at is not null;
    return;
  end loop;
end;
$$;

-- The notices --------------------------------------------------------------------------------------------------------
-- As in 20261129134443_notices.sql, with their attempts counted and "may have gone out" kept, for the change and
-- cancellation notices only. The announcement is as it was: its attempts stay 0 and maybe_sent_at null.

-- cancellation_recipients: someone whose cancellation may have gone out counts as told, so a second one doesn't reach
-- them. And someone given a seat from the waitlist since they were told ('promoted') is to be told again, like someone
-- who registered since. Only those two conditions are new.
create or replace function public.cancellation_recipients(p_event_id bigint)
returns table(registration_id bigint, email text, locale text)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, p.email, p.locale
    from public.registrations r
    join public.profiles p on p.id = r.user_id
   where r.event_id = p_event_id
     and r.status in ('registered', 'waitlisted')
     and not exists (
       select 1 from public.email_deliveries d
        where d.registration_id = r.id and d.kind = 'event_cancelled'
          and (d.status in ('sent', 'queued') or (d.status = 'failed' and d.maybe_sent_at is not null))
          and not exists (
            select 1 from public.email_deliveries a
             where a.registration_id = r.id and a.kind in ('confirmation', 'waitlist_joined', 'promoted') and a.created_at > d.created_at))
   order by r.id;
$$;

-- start_notice: a new cancellation supersedes the failed emails that can't have gone out, and any earlier one of the
-- people in it, so nobody is sent both. Only that condition is new.
create or replace function public.start_notice(p_event_id bigint, p_kind text, p_recipients jsonb default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_started timestamptz;
  v_count integer;
begin
  if p_kind is null or p_kind not in ('announcement', 'event_cancelled', 'event_changed') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;

  select status, announcement_started_at into v_status, v_started from public.events where id = p_event_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_kind = 'announcement' then
    if v_started is not null then
      raise exception 'already_started' using errcode = 'P0001';
    end if;
    if v_status <> 'published' then
      raise exception 'not_published' using errcode = 'P0001';
    end if;
    if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' then
      raise exception 'invalid_recipients' using errcode = '22023';
    end if;
    update public.events set announcement_started_at = now() where id = p_event_id;
    insert into public.email_deliveries (event_id, kind, email, locale)
    select p_event_id, 'announcement', r.value ->> 'email', r.value ->> 'locale'
      from jsonb_array_elements(p_recipients) with ordinality as r(value, n)
     order by r.n;
    get diagnostics v_count = row_count;
    return v_count;
  end if;

  if p_kind = 'event_cancelled' then
    if v_status <> 'cancelled' then
      raise exception 'not_cancelled' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.email_deliveries where event_id = p_event_id and kind = 'event_cancelled' and status = 'queued') then
      raise exception 'in_progress' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.cancellation_recipients(p_event_id))
       and exists (select 1 from public.email_deliveries where event_id = p_event_id and kind = 'event_cancelled') then
      raise exception 'already_started' using errcode = 'P0001';
    end if;
    update public.email_deliveries set status = 'skipped', error = 'superseded by a later cancellation notice'
     where event_id = p_event_id and kind = 'event_cancelled' and status = 'failed'
       and (maybe_sent_at is null or registration_id in (select c.registration_id from public.cancellation_recipients(p_event_id) as c));
    insert into public.email_deliveries (event_id, registration_id, kind, email, locale)
    select p_event_id, c.registration_id, 'event_cancelled', c.email, c.locale
      from public.cancellation_recipients(p_event_id) as c
     order by c.registration_id;
    get diagnostics v_count = row_count;
    return v_count;
  end if;

  if v_status <> 'published' then
    raise exception 'not_published' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.email_deliveries where event_id = p_event_id and kind = 'event_changed' and status = 'queued') then
    raise exception 'in_progress' using errcode = 'P0001';
  end if;
  update public.email_deliveries set status = 'skipped', error = 'superseded by a later change notice'
   where event_id = p_event_id and kind = 'event_changed' and status = 'failed';

  insert into public.email_deliveries (event_id, registration_id, kind, email, locale)
  select r.event_id, r.id, 'event_changed', p.email, p.locale
    from public.registrations r
    join public.profiles p on p.id = r.user_id
   where r.event_id = p_event_id and r.status = 'registered'
   order by r.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- claim_notice_batch: a claim counts an attempt, and marks its rows as possibly sent; retaken now also says that an
-- earlier attempt may have gone out. A row that stopped or may be tried again waits its turn (retry_due). Once the event
-- is over, a change notice that was tried before, or was queued before the end, is skipped.
create or replace function public.claim_notice_batch(p_event_id bigint, p_kind text, p_run integer, p_size integer)
returns table(id bigint, event_id bigint, registration_id bigint, kind text, email text, locale text, status text,
              batch_key text, created_at timestamptz, attempted_at timestamptz, retaken boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_status text;
  v_ends_at timestamptz;
  v_run integer := p_run;
  v_key text;
  v_retaken boolean;
  v_ids bigint[];
begin
  if p_kind is null or p_kind not in ('announcement', 'event_cancelled', 'event_changed') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 or p_size > 100 then
    raise exception 'invalid_size' using errcode = '22023';
  end if;
  if v_run is not null and v_run < 1 then
    raise exception 'invalid_run' using errcode = '22023';
  end if;

  select status, ends_at into v_status, v_ends_at from public.events where id = p_event_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_kind in ('announcement', 'event_changed') and v_status <> 'published' then
    if v_status = 'cancelled' then
      update public.email_deliveries set status = 'skipped', error = 'the event was cancelled'
       where event_id = p_event_id and kind = p_kind and status = 'queued'
         and (attempted_at is null or attempted_at < now() - interval '5 minutes');
    end if;
    return;
  end if;
  if p_kind = 'event_cancelled' and v_status <> 'cancelled' then
    update public.email_deliveries set status = 'skipped', error = 'the event was published again'
     where event_id = p_event_id and kind = 'event_cancelled' and status = 'queued'
       and (attempted_at is null or attempted_at < now() - interval '5 minutes');
    return;
  end if;

  if p_kind = 'event_changed' and v_ends_at <= now() then
    update public.email_deliveries set status = 'skipped', error = 'the event is over'
     where event_id = p_event_id and kind = p_kind and status = 'queued'
       and (attempted_at is null or attempted_at <= now() - interval '5 minutes')
       and (attempts > 0 or created_at < v_ends_at);
  end if;

  -- given up: a third sender stopped, or it may have gone out and is past its key (an announcement has neither)
  update public.email_deliveries set status = 'failed', error = coalesce(error, 'stopped while sending')
   where event_id = p_event_id and kind = p_kind and status = 'queued' and public.retry_due(attempts, attempted_at)
     and (public.key_expired(maybe_sent_at) or (attempts >= 3 and attempted_at is not null));

  if v_run is null then
    select coalesce(max((regexp_match(batch_key, '-run-(\d+)-batch-\d+$'))[1]::int), 1) into v_run
      from public.email_deliveries where event_id = p_event_id and kind = p_kind and batch_key is not null;
  end if;

  loop
    select d.batch_key, d.attempted_at is not null or d.maybe_sent_at is not null into v_key, v_retaken
      from public.email_deliveries d
     where d.event_id = p_event_id and d.kind = p_kind and d.status = 'queued' and d.batch_key is not null
       and public.retry_due(d.attempts, d.attempted_at)
     order by d.id
     limit 1;

    if v_key is null then
      select array_agg(id) into v_ids
        from (select id from public.email_deliveries
               where event_id = p_event_id and kind = p_kind and status = 'queued' and batch_key is null
               order by id
               limit p_size) as next;
      if v_ids is null then
        return;
      end if;
      v_retaken := false;
      select format('%s-event-%s-run-%s-batch-%s', p_kind, p_event_id, v_run, coalesce(max(k.m[2]::int), 0) + 1)
        into v_key
        from (select regexp_match(batch_key, '-run-(\d+)-batch-(\d+)$') as m
                from public.email_deliveries
               where event_id = p_event_id and kind = p_kind and batch_key is not null) as k
       where k.m[1]::int = v_run;
      update public.email_deliveries set batch_key = v_key where id = any (v_ids) and status = 'queued' and batch_key is null;
    end if;

    update public.email_deliveries
       set attempted_at = now(),
           attempts = attempts + case when p_kind = 'announcement' then 0 else 1 end,
           maybe_sent_at = case when p_kind = 'announcement' then null else coalesce(maybe_sent_at, now()) end
     where event_id = p_event_id and kind = p_kind and batch_key = v_key and status = 'queued';

    if p_kind = 'announcement' then
      update public.email_deliveries d set status = 'skipped'
       where d.event_id = p_event_id and d.kind = p_kind and d.batch_key = v_key and d.status = 'queued'
         and exists (select 1 from public.email_unsubscribes u where u.email = d.email);
    end if;

    if exists (select 1 from public.email_deliveries where event_id = p_event_id and kind = p_kind and batch_key = v_key and status = 'queued') then
      return query
        select d.id, d.event_id, d.registration_id, d.kind, d.email, d.locale, d.status, d.batch_key, d.created_at, d.attempted_at, v_retaken
          from public.email_deliveries d
         where d.event_id = p_event_id and d.kind = p_kind and d.batch_key = v_key and d.status = 'queued'
         order by d.id;
      return;
    end if;
    v_key := null;
  end loop;
end;
$$;

-- finish_notice_batch: maybe_sent false in a result says that no attempt can have gone out.
create or replace function public.finish_notice_batch(p_key text, p_claimed_at timestamptz, p_results jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_results is null or jsonb_typeof(p_results) <> 'array' then
    raise exception 'invalid_results' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_results) as r(id bigint, status text) where r.status is null or r.status not in ('sent', 'failed', 'skipped')) then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.email_deliveries d
     set status = r.status, provider_message_id = r.provider_message_id, error = r.error,
         maybe_sent_at = case when r.maybe_sent is false then null else d.maybe_sent_at end
    from jsonb_to_recordset(p_results) as r(id bigint, status text, provider_message_id text, error text, maybe_sent boolean)
   where d.id = r.id and d.status = 'queued' and d.batch_key = p_key and d.attempted_at = p_claimed_at
     and d.kind in ('announcement', 'event_cancelled', 'event_changed');
end;
$$;

-- requeue_notice: puts failed rows back in the queue; the body of the two functions below. Internal. -------------------
-- p_due_only: the cron's turn, only rows with an attempt left whose turn has come; otherwise all of them, the admin's.
-- Rows that can't have gone out (and every announcement) get new keys, under the next run, as before. Rows that may have
-- keep the key they had, so the provider drops what it already took; past the key's time they stay failed. A change is
-- not told to someone no longer registered, nor once the event is over.

create function public.requeue_notice(p_event_id bigint, p_kind text, p_size integer, p_due_only boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run integer;
  v_ends_at timestamptz;
begin
  if p_kind is null or p_kind not in ('announcement', 'event_cancelled', 'event_changed') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 or p_size > 100 then
    raise exception 'invalid_size' using errcode = '22023';
  end if;
  select ends_at into v_ends_at from public.events where id = p_event_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_kind = 'event_changed' then
    update public.email_deliveries d
       set status = 'skipped', error = case when v_ends_at <= now() then 'the event is over' else 'no longer registered' end
     where d.event_id = p_event_id and d.kind = p_kind and d.status = 'failed'
       and (v_ends_at <= now() or not exists (select 1 from public.registrations r where r.id = d.registration_id and r.status = 'registered'));
  end if;

  update public.email_deliveries
     set status = 'queued', attempted_at = null, error = null
   where event_id = p_event_id and kind = p_kind and status = 'failed'
     and maybe_sent_at is not null and not public.key_expired(maybe_sent_at)
     and (not p_due_only or (attempts in (1, 2) and public.retry_due(attempts, attempted_at)));

  select coalesce(max((regexp_match(batch_key, '-run-(\d+)-batch-\d+$'))[1]::int), 0) + 1 into v_run
    from public.email_deliveries where event_id = p_event_id and kind = p_kind and batch_key is not null;

  update public.email_deliveries d
     set status = 'queued', attempted_at = null, error = null,
         batch_key = format('%s-event-%s-run-%s-batch-%s', p_kind, p_event_id, v_run, (f.n - 1) / p_size + 1)
    from (select id, row_number() over (order by id) as n
            from public.email_deliveries
           where event_id = p_event_id and kind = p_kind and status = 'failed' and maybe_sent_at is null
             and (not p_due_only or (attempts in (1, 2) and public.retry_due(attempts, attempted_at)))) as f
   where d.id = f.id;
  return v_run;
end;
$$;

-- requeue_failed_notice: "resend to failed only", the admin's; the same arguments and answer as before.
create or replace function public.requeue_failed_notice(p_event_id bigint, p_kind text, p_size integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.requeue_notice(p_event_id, p_kind, p_size, false);
end;
$$;

-- retry_failed_notice: the cron's.
create function public.retry_failed_notice(p_event_id bigint, p_kind text, p_size integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.requeue_notice(p_event_id, p_kind, p_size, true);
end;
$$;

-- notices_due: the change and cancellation notices with something for the cron to do: a failed email whose next attempt
-- is due, or one left in the queue (its page was closed, or its sender stopped). Nothing is sent once the event is over:
-- a cancellation is left to the admin, and a change is looked at only to be skipped (claim_notice_batch, requeue_notice).
create function public.notices_due()
returns table(event_id bigint, kind text)
language sql
stable
security definer
set search_path = public
as $$
  select d.event_id, d.kind
    from public.email_deliveries d
    join public.events e on e.id = d.event_id
   where d.kind in ('event_changed', 'event_cancelled')
     and (e.ends_at > now() or (d.kind = 'event_changed' and (d.attempts > 0 or d.created_at < e.ends_at)))
     and public.retry_due(d.attempts, d.attempted_at)
     and ((d.status = 'queued' and (d.attempted_at is not null or d.created_at < now() - interval '2 minutes')
           -- an unpublished event's change waits, and is not worth a look every time
           and not (d.kind = 'event_changed' and e.status = 'draft'))
       or (d.status = 'failed' and d.attempts in (1, 2) and not public.key_expired(d.maybe_sent_at)))
   group by d.event_id, d.kind
   order by min(d.id)
$$;

-- notice_outdated: whether a failed notice email no longer holds, so that resending would drop it, or leave it waiting:
-- the same reasons as in claim_notice_batch and requeue_notice. Internal.
create function public.notice_outdated(d public.email_deliveries)
returns boolean
language sql
stable
set search_path = public
as $$
  select case d.kind
           when 'event_cancelled' then e.status <> 'cancelled'
           when 'event_changed' then e.status <> 'published' or e.ends_at <= now()
             or not exists (select 1 from public.registrations r where r.id = d.registration_id and r.status = 'registered')
           else e.status <> 'published' or exists (select 1 from public.email_unsubscribes u where u.email = d.email)
         end
    from public.events e
   where e.id = d.event_id
$$;

-- notice_failures: of the failed emails of the latest notice of this kind, those that can't be resent, for the admin's
-- page. unsure: may have arrived, and past its key; outdated: it no longer holds.
create function public.notice_failures(p_event_id bigint, p_kind text)
returns table(unsure integer, outdated integer)
language sql
stable
security definer
set search_path = public
as $$
  select (count(*) filter (where public.key_expired(d.maybe_sent_at)))::int,
         (count(*) filter (where not public.key_expired(d.maybe_sent_at) and public.notice_outdated(d)))::int
    from public.email_deliveries d
   where d.event_id = p_event_id and d.kind = p_kind and d.status = 'failed'
     -- the rows of one start share created_at
     and d.created_at = (select max(l.created_at) from public.email_deliveries l where l.event_id = p_event_id and l.kind = p_kind)
$$;

-- Who may call what: as in the other migrations, every restriction is an explicit revoke. (create or replace keeps the
-- grants of the functions that were there.)

revoke execute on function public.retry_due(int, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.key_expired(timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.requeue_notice(bigint, text, integer, boolean) from public, anon, authenticated, service_role;

revoke execute on function public.notice_outdated(public.email_deliveries) from public, anon, authenticated, service_role;

revoke execute on function public.notice_failures(bigint, text) from public, anon, authenticated;
grant execute on function public.notice_failures(bigint, text) to service_role;

revoke execute on function public.claim_delivery(bigint[], bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_delivery(bigint[], bigint, timestamptz) to service_role;

revoke execute on function public.retry_failed_notice(bigint, text, integer) from public, anon, authenticated;
grant execute on function public.retry_failed_notice(bigint, text, integer) to service_role;

revoke execute on function public.notices_due() from public, anon, authenticated;
grant execute on function public.notices_due() to service_role;
