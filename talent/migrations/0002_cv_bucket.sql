-- A-10 · The private bucket for CV files (spec §8.9). The storage server enforces the type and the 5 MB limit.
-- HR-1: the site's key (anon) only adds files. Never add a select, update or delete policy.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('talent-cvs', 'talent-cvs', false, 5242880, '{application/pdf}');

-- <user id>/<random uuid>.pdf. Also what lets the site make a one-time upload link; the link needs no other policy.
create policy talent_cv_insert on storage.objects
  for insert to anon
  with check (bucket_id = 'talent-cvs' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$');

commit;
