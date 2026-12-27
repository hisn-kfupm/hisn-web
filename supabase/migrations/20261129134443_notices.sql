-- D2-14 · Sending the announcement and the cancelled and changed notices in batches (spec §7.11, §10.3).
-- Server only: lib/email/announce.ts calls these with the service key. Each one that takes rows locks the event row
-- first, so the start and the claims of one event happen one at a time: a start is all or nothing, two calls
-- sending at once never take the same rows, and a batch key, once given to a set of rows, stays with exactly
-- those rows. The provider (Resend) treats a repeated key as the same request, so a key must never name two
-- different sets of emails.

-- cancellation_recipients: who a cancellation notice would reach now --------------------------------------------
-- The event's registered and waitlisted not yet told of a cancellation for their registration as it is now: no
-- sent or queued cancellation email newer than their last confirmation or waitlist email (a person who left and
-- registered again keeps the same registration row, and gets a new one of those). So an event published again and
-- cancelled a second time reaches everyone registered since the first, and anyone whose earlier email failed or
-- was skipped (review fix, 1 Dec). In registration order. Internal: start_notice and the count below use it.

create function public.cancellation_recipients(p_event_id bigint)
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
        where d.registration_id = r.id and d.kind = 'event_cancelled' and d.status in ('sent', 'queued')
          and not exists (
            select 1 from public.email_deliveries a
             where a.registration_id = r.id and a.kind in ('confirmation', 'waitlist_joined') and a.created_at > d.created_at))
   order by r.id;
$$;

-- cancellation_recipient_count: how many that is (the admin panel offers a cancellation notice while it is above 0)

create function public.cancellation_recipient_count(p_event_id bigint)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return (select count(*)::int from public.cancellation_recipients(p_event_id));
end;
$$;

-- start_notice: queue a notice's emails --------------------------------------------------------------------------
-- announcement: once per event, to the recipients given (lib/email/audience.ts: the audience with its languages),
-- and only for a published event. event_cancelled: for a cancelled event, to cancellation_recipients; not while a
-- cancellation is still queued ('in_progress'), and 'already_started' when one was sent and nobody is left to tell.
-- A new one supersedes the failed rows of the earlier ones (those people are in it), so "resend to failed only"
-- never sends anyone two. event_changed: to the registered of a published event; not while a change notice is
-- still queued, and a new one supersedes the failed rows of the earlier ones (their details are out of date). The
-- two notices go in each person's profiles.locale. All rows of one start share created_at (the transaction's
-- time), which is how lib/email/announce.ts tells the latest notice apart. Answers how many rows were queued.

create function public.start_notice(p_event_id bigint, p_kind text, p_recipients jsonb default null)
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
     where event_id = p_event_id and kind = 'event_cancelled' and status = 'failed';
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

-- claim_notice_batch: the next batch to send -------------------------------------------------------------------
-- 1. An announcement or a change notice whose event is not published waits: nothing is handed out. Once the event
--    is cancelled it stops for good: its queued rows not held by a call are skipped (a batch being sent finishes).
--    A cancellation notice whose event is no longer cancelled (published again) stops the same way; the trigger
--    below has already skipped its rows when the status changed, so this only guards against a row left behind.
-- 2. A batch that already has its key and is not held by a call goes first, under that key: one a resend keyed
--    (never tried), or one claimed over 5 minutes ago and still queued (its call stopped mid-send; the provider
--    drops it if it was sent). The second is "retaken": it may have gone out already.
-- 3. Otherwise up to p_size rows never keyed, oldest first, become the next batch of run p_run (null: the latest
--    run, or 1), numbered after that run's last batch.
-- The batch's rows are claimed now (attempted_at, which finish_notice_batch checks). For an announcement, a row
-- whose address is now unsubscribed is skipped (unsubscribes are re-checked before each batch, a retaken one
-- included); a batch left with nothing to send is passed over. Answers the rows to send, oldest first.

create function public.claim_notice_batch(p_event_id bigint, p_kind text, p_run integer, p_size integer)
returns table(id bigint, event_id bigint, registration_id bigint, kind text, email text, locale text, status text,
              batch_key text, created_at timestamptz, attempted_at timestamptz, retaken boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_status text;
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

  select status into v_status from public.events where id = p_event_id for update;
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

  if v_run is null then
    select coalesce(max((regexp_match(batch_key, '-run-(\d+)-batch-\d+$'))[1]::int), 1) into v_run
      from public.email_deliveries where event_id = p_event_id and kind = p_kind and batch_key is not null;
  end if;

  loop
    select d.batch_key, d.attempted_at is not null into v_key, v_retaken
      from public.email_deliveries d
     where d.event_id = p_event_id and d.kind = p_kind and d.status = 'queued' and d.batch_key is not null
       and (d.attempted_at is null or d.attempted_at < now() - interval '5 minutes')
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

    update public.email_deliveries set attempted_at = now()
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

-- requeue_failed_notice: "resend to failed only" ------------------------------------------------------------------
-- Puts the failed rows of this event and kind back in the queue under the next run (the latest + 1, spec §10.3),
-- keyed here already: batches of up to p_size, oldest first, numbered from 1. Keys are never cleared, so no number
-- is ever given out twice. Skipped rows stay skipped. Answers the new run.

create function public.requeue_failed_notice(p_event_id bigint, p_kind text, p_size integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run integer;
begin
  if p_kind is null or p_kind not in ('announcement', 'event_cancelled', 'event_changed') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 or p_size > 100 then
    raise exception 'invalid_size' using errcode = '22023';
  end if;
  perform 1 from public.events where id = p_event_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select coalesce(max((regexp_match(batch_key, '-run-(\d+)-batch-\d+$'))[1]::int), 0) + 1 into v_run
    from public.email_deliveries where event_id = p_event_id and kind = p_kind and batch_key is not null;

  update public.email_deliveries d
     set status = 'queued', attempted_at = null, error = null,
         batch_key = format('%s-event-%s-run-%s-batch-%s', p_kind, p_event_id, v_run, (f.n - 1) / p_size + 1)
    from (select id, row_number() over (order by id) as n
            from public.email_deliveries
           where event_id = p_event_id and kind = p_kind and status = 'failed') as f
   where d.id = f.id;
  return v_run;
end;
$$;

-- finish_notice_batch: a batch's results ---------------------------------------------------------------------------
-- [{ id, status: 'sent' | 'failed' | 'skipped', provider_message_id?, error? }] for the batch p_key as claimed at
-- p_claimed_at. Only rows still queued and still held by that claim change: a call that finishes after its batch
-- was claimed again (it took over 5 minutes) changes nothing, and no other kind of row is ever touched.

create function public.finish_notice_batch(p_key text, p_claimed_at timestamptz, p_results jsonb)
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
     set status = r.status, provider_message_id = r.provider_message_id, error = r.error
    from jsonb_to_recordset(p_results) as r(id bigint, status text, provider_message_id text, error text)
   where d.id = r.id and d.status = 'queued' and d.batch_key = p_key and d.attempted_at = p_claimed_at
     and d.kind in ('announcement', 'event_cancelled', 'event_changed');
end;
$$;

-- A cancelled event published again: its cancellation emails stop at once -------------------------------------
-- When an event's status leaves 'cancelled', its queued cancellation emails not held by a call are skipped (a
-- batch being sent finishes), so «أُلغيت الفعالية» never goes out about an event that is on again (review fix,
-- 1 Dec). Security definer: the admin publishes with their own session, which cannot write email_deliveries.

create function public.skip_cancellation_on_republish()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.email_deliveries set status = 'skipped', error = 'the event was published again'
   where event_id = new.id and kind = 'event_cancelled' and status = 'queued'
     and (attempted_at is null or attempted_at < now() - interval '5 minutes');
  return null;
end;
$$;

create trigger events_skip_cancellation_on_republish
  after update of status on public.events
  for each row
  when (old.status = 'cancelled' and new.status <> 'cancelled')
  execute function public.skip_cancellation_on_republish();

-- Who may call what. Postgres grants execute on a new function to public, and Supabase's default privileges grant
-- it to anon, authenticated and service_role, so every restriction is an explicit revoke.

revoke execute on function public.cancellation_recipients(bigint) from public, anon, authenticated;
grant execute on function public.cancellation_recipients(bigint) to service_role;

revoke execute on function public.cancellation_recipient_count(bigint) from public, anon, authenticated;
grant execute on function public.cancellation_recipient_count(bigint) to service_role;

-- a trigger function is never called directly
revoke execute on function public.skip_cancellation_on_republish() from public, anon, authenticated, service_role;

revoke execute on function public.start_notice(bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.start_notice(bigint, text, jsonb) to service_role;

revoke execute on function public.claim_notice_batch(bigint, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_notice_batch(bigint, text, integer, integer) to service_role;

revoke execute on function public.requeue_failed_notice(bigint, text, integer) from public, anon, authenticated;
grant execute on function public.requeue_failed_notice(bigint, text, integer) to service_role;

revoke execute on function public.finish_notice_batch(text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.finish_notice_batch(text, timestamptz, jsonb) to service_role;
