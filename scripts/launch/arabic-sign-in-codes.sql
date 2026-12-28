-- Arabic sign-in codes for accounts created in English, for launching with English hidden (SITE_LOCALES=ar).
--
-- Supabase Auth writes the code email in the account's own user_metadata.locale and ignores the language the sign-in
-- page asks for once the account exists. With English hidden the site never writes 'en' there again, so this runs
-- once: on production, by the owner, after deploying with English hidden. Running it again changes nothing.
-- profiles.locale is left alone: the app sends every other email in Arabic by itself.
update auth.users
set raw_user_meta_data = raw_user_meta_data || '{"locale": "ar"}'
where raw_user_meta_data ->> 'locale' = 'en';

-- When English is shown again (SITE_LOCALES=ar,en), give people back the language they chose:
--   update auth.users u set raw_user_meta_data = u.raw_user_meta_data || '{"locale": "en"}'
--   from public.profiles p where p.id = u.id and p.locale = 'en';
