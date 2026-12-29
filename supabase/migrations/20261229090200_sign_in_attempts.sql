-- The site's own limit on sign-in code attempts, per visitor (spec §7.1; lib/auth/code-attempts.ts). Server only.

-- One row per code checked in the last ten minutes that was not right. No IP address and no email: both columns are
-- keyed hashes. visitor: the visitor's network; address: the visitor and the email together.
create table public.sign_in_attempts (
  id bigint generated always as identity primary key,
  visitor text,
  address text not null,
  created_at timestamptz not null default now()
);
create index sign_in_attempts_created_at_idx on public.sign_in_attempts (created_at);
create index sign_in_attempts_address_idx on public.sign_in_attempts (address);
create index sign_in_attempts_visitor_idx on public.sign_in_attempts (visitor);

-- no policies: only the service key gets past row-level security
alter table public.sign_in_attempts enable row level security;
revoke all on public.sign_in_attempts from anon, authenticated;

-- start_code_attempt: counts an attempt and answers its id, or null when there were too many in ten minutes: 5 for this
-- address, 30 from this visitor. A refused attempt is not counted, so the wait never grows. One visitor's calls run one
-- at a time (the lock), so attempts sent together can't all see the same count.
create function public.start_code_attempt(p_visitor text, p_address text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('sign_in_attempts ' || coalesce(p_visitor, p_address), 0));

  -- the old rows, whoever's; skip locked: another visitor's call may be deleting the same ones
  delete from public.sign_in_attempts
   where id in (select id from public.sign_in_attempts where created_at <= now() - interval '10 minutes' limit 1000 for update skip locked);

  if (select count(*) from public.sign_in_attempts where address = p_address and created_at > now() - interval '10 minutes') >= 5
     or (select count(*) from public.sign_in_attempts where visitor = p_visitor and created_at > now() - interval '10 minutes') >= 30 then
    return null;
  end if;

  insert into public.sign_in_attempts (visitor, address, created_at) values (p_visitor, p_address, clock_timestamp()) returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.start_code_attempt(text, text) from public, anon, authenticated;
grant execute on function public.start_code_attempt(text, text) to service_role;
