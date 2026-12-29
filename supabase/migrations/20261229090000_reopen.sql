-- Registration that opens again gives its free seats to the people waiting first (spec §7.5).
--
-- While registration is closed, or the event is cancelled, a freed seat promotes nobody. When it opens again (the
-- closing time moved later, or the cancelled event published again) the waitlist goes first: this runs inside the
-- admin's own update, which holds the event's row. register_for_event waits for that row, so nobody new can take a seat
-- between the opening and the promotion. promote_waitlist does nothing if registration is still closed.
--
-- The capacity is not watched here: set_event_capacity promotes by itself and answers whom.
-- Security definer: the admin saves with their own session, which may not call promote_waitlist.

create function public.promote_on_reopen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.promote_waitlist(new.id);
  return null;
end;
$$;

create trigger events_promote_on_reopen
  after update of status, registration_closes_at on public.events
  for each row
  when (new.status = 'published'
        and (old.status is distinct from new.status or new.registration_closes_at > old.registration_closes_at))
  execute function public.promote_on_reopen();

-- a trigger function is never called directly
revoke execute on function public.promote_on_reopen() from public, anon, authenticated, service_role;
