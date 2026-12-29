-- «هندسة أخرى» (ENG_OTHER) may carry the person's own major, as «أخرى» (OTHER) must: the profile now asks for it, and
-- its copy here would otherwise be refused. Run on hisn-talent before the site that asks for it is deployed; it only
-- loosens a check, so the site before it keeps working. The rest of the check is 0001's, unchanged.
begin;

alter table public.talent_entries
  drop constraint talent_kind_shape,
  add constraint talent_kind_shape check (
    (
      kind = 'submission'
      and email is not null
      and full_name_ar is not null
      and major_code is not null
      and (
        (major_code = 'OTHER' and major_other is not null and char_length(trim(major_other)) between 2 and 80)
        or (major_code = 'ENG_OTHER' and (major_other is null or char_length(trim(major_other)) between 2 and 80))
        or (major_code not in ('OTHER', 'ENG_OTHER') and major_other is null)
      )
      and academic_level_code is not null
      and gender is not null
      and answers is not null
      and jsonb_typeof(answers) = 'object'
      and pg_column_size(answers) < 20000
      -- the person's own folder in talent-cvs, so no row can point at someone else's file
      and (
        cv_path is null
        or cv_path ~ ('^' || user_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
      )
      and fields_version is not null
      and consent is true
      and consent_version is not null
      and consent_locale is not null
    )
    or (
      kind = 'withdrawal'
      and num_nonnulls(email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path,
                       fields_version, consent, consent_version, consent_locale) = 0
    )
  );

commit;
