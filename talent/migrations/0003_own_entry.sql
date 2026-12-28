-- A-10 · The one read (spec §9.2): a person's own latest answers, for editing them. Null after a withdrawal.
-- The database can't check who is asking: the server action passes the id from the verified session (A-11), and the
-- key never reaches a browser. It returns one person and these three values only; never widen it (HR-1).
begin;

create function public.own_talent_entry(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when latest.kind = 'submission' then
    jsonb_build_object('answers', latest.answers, 'fields_version', latest.fields_version, 'cv_path', latest.cv_path)
  end
  from (
    select kind, answers, fields_version, cv_path
    from public.talent_entries
    where user_id = p_user_id
    order by created_at desc, id desc
    limit 1
  ) as latest
$$;

revoke execute on function public.own_talent_entry(uuid) from public, authenticated, service_role;
grant execute on function public.own_talent_entry(uuid) to anon;

commit;
