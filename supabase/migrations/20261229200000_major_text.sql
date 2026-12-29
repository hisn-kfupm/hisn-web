-- «هندسة أخرى» (ENG_OTHER) asks for the person's own major, as «أخرى» (OTHER) does. The site requires it from both
-- (lib/profile/schema.ts); here ENG_OTHER may also have none, for the profiles saved before the question existed.
-- Only loosens a check, so the site in production before the deploy keeps working.
alter table public.profiles
  drop constraint profiles_major_other_chk,
  add constraint profiles_major_other_chk check (
    (major_code = 'OTHER' and major_other is not null and char_length(trim(major_other)) between 2 and 80)
    or (major_code = 'ENG_OTHER' and (major_other is null or char_length(trim(major_other)) between 2 and 80))
    or (major_code not in ('OTHER', 'ENG_OTHER') and major_other is null)
  );
