-- The site's own limit on sign-in code attempts, per visitor (spec §7.1; lib/auth/code-attempts.ts). Server only.

-- One row per code in the last ten minutes that is being checked or was wrong; a right one's row is deleted. No IP address
-- and no email: both columns are keyed hashes. address: whose tries they are, for which email. visitor: the network they
-- came from; null when the browser is known to be the one that asked for the code, which is counted by itself.
create table public.sign_in_attempts (
  id bigint generated always as identity primary key,
  visitor text,
  address text not null,
  -- the answer came and the code was wrong
  wrong boolean not null default false,
  created_at timestamptz not null default now()
);
create index sign_in_attempts_created_at_idx on public.sign_in_attempts (created_at);
create index sign_in_attempts_address_idx on public.sign_in_attempts (address);
create index sign_in_attempts_visitor_idx on public.sign_in_attempts (visitor) where wrong;

-- no policies: only the service key gets past row-level security
alter table public.sign_in_attempts enable row level security;
revoke all on public.sign_in_attempts from anon, authenticated;

-- start_code_attempt: counts an attempt and answers its id, or null when there were too many in ten minutes: 5 for this
-- address, or 500 wrong ones from this network. A refused attempt is not counted, so the wait never grows.
-- For one address, codes still being checked count too, and its calls run one at a time (the lock): else many sent
-- together would all pass. For the network only answered, wrong ones do: a whole campus may share one, and hundreds of
-- people may be entering right codes at once.
create function public.start_code_attempt(p_visitor text, p_address text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('sign_in_attempts ' || p_address, 0));

  -- the old rows, whoever's; skip locked: another call may be deleting the same ones
  delete from public.sign_in_attempts
   where id in (select id from public.sign_in_attempts where created_at <= now() - interval '10 minutes' limit 1000 for update skip locked);

  if (select count(*) from public.sign_in_attempts where address = p_address and created_at > now() - interval '10 minutes') >= 5
     or (select count(*) from public.sign_in_attempts where visitor = p_visitor and wrong and created_at > now() - interval '10 minutes') >= 500 then
    return null;
  end if;

  insert into public.sign_in_attempts (visitor, address, created_at) values (p_visitor, p_address, clock_timestamp()) returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.start_code_attempt(text, text) from public, anon, authenticated;
grant execute on function public.start_code_attempt(text, text) to service_role;
