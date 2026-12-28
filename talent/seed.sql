-- A-10 · Fake talent data for local and CI (npm run db:reset) and hisn-dev. NEVER apply it to hisn-talent.
-- Ids match tests/fixtures/seed.ts: SEED.user(1) sent answers twice, SEED.user(2) sent then withdrew, SEED.user(3)
-- sent once. The profile columns equal those users' profiles in supabase/seed.sql. Answers use the keys and codes of
-- docs/tasks/abdulaziz.md A-11: u01 and u02 as students, u03 as a graduate. The CV files themselves don't exist.
begin;

with student as (
  select '{
    "full_name_en": "Test Student", "nationality": "SAUDI", "phone": "0550000001", "city": "DAMMAM",
    "heard_from": "HISN_EVENT", "status": "STUDENT_UG", "training_done": "NO_SEEKING", "training_start": "SUMMER_2027",
    "university": "KFUPM", "major_exact": "Electrical Engineering", "graduation_year": "2028", "gpa_scale": "4",
    "gpa": 3.45, "experience_years": "NONE", "defense_experience": "NONE", "skills": ["ELECTRONICS", "EMBEDDED"],
    "tools": "MATLAB, Python", "english_level": "ADVANCED", "english_test": "NONE",
    "experience_summary": "خبرة تجريبية", "opportunity_types": ["INTERNSHIP", "COOP"],
    "sector_interests": ["ELECTRONICS_RADAR"], "employer_types": ["NATIONAL"], "work_start": "NOT_SEEKING",
    "work_cities": ["DHAHRAN", "RIYADH"], "linkedin": "https://www.linkedin.com/in/test-student"
  }'::jsonb as answers
), graduate as (
  select '{
    "full_name_en": "Test Graduate", "nationality": "SAUDI", "phone": "0550000003", "city": "RIYADH",
    "heard_from": "FRIEND", "status": "EMPLOYED", "job_title": "Systems Engineer", "employer": "Test Company",
    "employer_sector": "OTHER_COMPANY", "career_level": "MID", "university": "KSU",
    "major_exact": "Mechanical Engineering", "graduation_year": "2020", "gpa_scale": "NA",
    "experience_years": "Y5_10", "defense_experience": "NONE", "skills": ["MECH_DESIGN", "PROJECT_MGMT"],
    "tools": "SolidWorks, ANSYS", "certifications": "PMP", "english_level": "FLUENT", "english_test": "IELTS",
    "english_score": 7.5, "experience_summary": "خبرة تجريبية", "opportunity_types": ["FULL_TIME"],
    "sector_interests": ["AEROSPACE", "MANUFACTURING"], "employer_types": ["NATIONAL", "GLOBAL"], "work_start": "M3",
    "work_cities": ["RIYADH"], "linkedin": "https://www.linkedin.com/in/test-graduate"
  }'::jsonb as answers
)
insert into public.talent_entries (user_id, kind, email, full_name_ar, major_code, academic_level_code, gender, answers,
                                   cv_path, fields_version, consent, consent_version, consent_locale, consented_at, created_at)
select '00000000-0000-4000-8000-000000000001'::uuid, 'submission', 'u01@test.local', 'مستخدم 01', 'EE', 'BACHELOR', 'male',
       answers, '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-00000000c101.pdf',
       'final-1', true, 'v1', 'ar', now() - interval '10 days', now() - interval '10 days' from student
union all
-- the newer answers: another city and another CV
select '00000000-0000-4000-8000-000000000001', 'submission', 'u01@test.local', 'مستخدم 01', 'EE', 'BACHELOR', 'male',
       answers || '{"city": "DHAHRAN"}', '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-00000000c102.pdf',
       'final-1', true, 'v1', 'ar', now() - interval '5 days', now() - interval '5 days' from student
union all
select '00000000-0000-4000-8000-000000000002', 'submission', 'u02@test.local', 'مستخدم 02', 'TELE', 'MASTER', 'female',
       answers || '{"status": "STUDENT_PG"}', '00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-00000000c201.pdf',
       'final-1', true, 'v1', 'ar', now() - interval '8 days', now() - interval '8 days' from student
union all
select '00000000-0000-4000-8000-000000000003', 'submission', 'u03@test.local', 'مستخدم 03', 'ME', 'PHD', 'male',
       answers, '00000000-0000-4000-8000-000000000003/00000000-0000-4000-8000-00000000c301.pdf',
       'final-1', true, 'v1', 'en', now() - interval '6 days', now() - interval '6 days' from graduate;

insert into public.talent_entries (user_id, kind, consented_at, created_at)
values ('00000000-0000-4000-8000-000000000002', 'withdrawal', now() - interval '3 days', now() - interval '3 days');

-- The matching log rows in the site's own database. hisn-dev has no u01–u03 profiles, so nothing is added there.
insert into public.talent_submission_log (user_id, submitted_at, withdrawn_at)
select log.user_id, log.submitted_at, log.withdrawn_at
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, now() - interval '5 days', null::timestamptz),
  ('00000000-0000-4000-8000-000000000002'::uuid, now() - interval '8 days', now() - interval '3 days'),
  ('00000000-0000-4000-8000-000000000003'::uuid, now() - interval '6 days', null::timestamptz)
) as log(user_id, submitted_at, withdrawn_at)
join public.profiles on profiles.id = log.user_id;

commit;
