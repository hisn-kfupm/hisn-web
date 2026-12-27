-- A-31 · The profile's degrees and majors become the talent form's lists (spec revision 2.5).
-- Allowed codes must equal data/majors.json and data/academic-levels.json (tests/unit/codes-match.test.ts).
-- This removes codes, so it isn't expand-only. Allowed once, here: the site hasn't launched, and the only profiles
-- are test accounts. After launch, codes are append-only.
-- One transaction: the CLI applies each migration file in one, so a failure changes nothing.

-- The old checks go first: they would refuse the new codes below.
alter table public.profiles
  drop constraint profiles_major_code_check,
  drop constraint profiles_academic_level_code_check;

-- Existing profiles move to the nearest new major. Codes that aren't listed keep their name.
update public.profiles set major_code = 'ENG_OTHER' where major_code = 'MARE';
update public.profiles set major_code = 'SCI' where major_code in ('PHYS', 'CHEM', 'MATH', 'STAT');
update public.profiles set major_code = 'FIN' where major_code = 'ACC';
-- profiles_major_other_chk still holds: OTHER needs its free text, so both columns change together.
update public.profiles set major_code = 'OTHER', major_other = 'الاقتصاد' where major_code = 'ECON';
update public.profiles set major_code = 'OTHER', major_other = 'العلاقات الدولية والعلوم السياسية' where major_code = 'IRPS';

alter table public.profiles
  add constraint profiles_major_code_check check (major_code in (
    'EE', 'TELE', 'ME', 'AE', 'CE', 'CIE', 'IE', 'CHE', 'MATE', 'CIVE', 'ARCH', 'ENG_OTHER',
    'CS', 'SWE', 'SEC', 'AIDS', 'IS', 'GIS', 'SCI',
    'BA', 'PM', 'SCM', 'FIN', 'HR', 'MKT', 'LAW', 'TRANS', 'MIL', 'OTHER'
  )),
  add constraint profiles_academic_level_code_check check (academic_level_code in ('DIPLOMA', 'BACHELOR', 'MASTER', 'PHD'));
