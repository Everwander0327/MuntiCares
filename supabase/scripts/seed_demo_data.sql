-- MuntiCares DEMO DATA SEED (Idempotent)
-- Preserves all existing accounts and adds realistic Muntinlupa City community data
-- plus demo visits, visit notes, reviews, consents, audit logs, recent chat messages,
-- call logs, and announcements/carousel events for existing and community accounts.
--
-- Run manually:
--   .\node_modules\.bin\supabase.cmd db query --linked --yes -f supabase/scripts/seed_demo_data.sql

BEGIN;

-- ============================================================================
-- 1. COMMUNITY DIRECTORY ACCOUNTS (8 Providers: 6 Verified + 2 Pending; 10 Patients)
--    No shared demo-login credentials; random unshared passwords only for auth FK integrity.
-- ============================================================================
WITH seed_accounts (id, email, full_name, role, avatar_url, joined_at) AS (
  VALUES
    -- 6 Verified & Approved Muntinlupa Providers
    ('11111111-1111-4111-8111-000000000001'::uuid, 'clarissa.mendoza@munticares.ph',  'Nurse Clarissa Mendoza, RN', 'provider', '/images/avatars/avatar_nurse_female.jpg',       '2026-06-14 02:15:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000002'::uuid, 'rafael.villanueva@munticares.ph', 'Dr. Rafael Villanueva, MD',  'provider', '/images/avatars/avatar_doctor_male.jpg',        '2026-07-08 04:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000003'::uuid, 'marisol.bautista@munticares.ph',  'Marisol Bautista, PTRP',     'provider', '/images/avatars/avatar_doctor_female_asian.jpg','2026-08-03 01:45:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000004'::uuid, 'amina.pangilinan@munticares.ph',  'Nurse Amina Pangilinan, RN', 'provider', '/images/avatars/avatar_nurse_hijab_female.jpg', '2026-08-22 06:10:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000005'::uuid, 'jerome.dalisay@munticares.ph',    'Jerome Dalisay, PTRP',       'provider', '/images/avatars/avatar_doctor_black_male.jpg',  '2026-09-15 03:20:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000006'::uuid, 'elena.navarro@munticares.ph',     'Nurse Elena Navarro, RN',    'provider', '/images/avatars/avatar_nurse_female.jpg',       '2026-10-06 05:00:00+00'::timestamptz),
    -- 2 Pending-Approval Providers (for Admin Verification Queue demo)
    ('11111111-1111-4111-8111-000000000007'::uuid, 'paolo.reyes@munticares.ph',       'Nurse Paolo Reyes, RN',      'provider', '/images/avatars/avatar_surgeon_male.jpg',       '2026-11-24 07:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000008'::uuid, 'teresita.aquino@munticares.ph',   'Teresita Aquino, PTRP',      'provider', '/images/avatars/avatar_doctor_female_asian.jpg','2026-11-26 02:10:00+00'::timestamptz),
    -- 10 Muntinlupa Community Patients across all 9 barangays
    ('22222222-2222-4222-8222-000000000001'::uuid, 'remedios.santos@munticares.ph',   'Lola Remedios Santos',       'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-06-18 03:00:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000002'::uuid, 'ernesto.deleon@munticares.ph',    'Lolo Ernesto De Leon',       'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-07-05 05:40:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000003'::uuid, 'corazon.magsaysay@munticares.ph', 'Corazon Magsaysay',          'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-07-24 02:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000004'::uuid, 'arturo.pascual@munticares.ph',    'Arturo Pascual',             'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-08-11 08:25:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000005'::uuid, 'patricia.mercado@munticares.ph',  'Patricia Mercado',           'patient',  '/images/avatars/avatar_patient_female.jpg',     '2026-08-29 01:50:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000006'::uuid, 'danilo.tolentino@munticares.ph',  'Danilo Tolentino',           'patient',  '/images/avatars/avatar_patient_shirt_tie.jpg',  '2026-09-10 04:05:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000007'::uuid, 'natividad.ocampo@munticares.ph',  'Natividad Ocampo',           'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-09-25 06:45:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000008'::uuid, 'miguelito.soriano@munticares.ph', 'Miguelito Soriano',          'patient',  '/images/avatars/avatar_patient_hoodie.jpg',     '2026-10-14 03:35:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000009'::uuid, 'lourdes.enriquez@munticares.ph',  'Lourdes Enriquez',           'patient',  '/images/avatars/avatar_patient_female_ref.jpg', '2026-10-28 05:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000010'::uuid, 'benigno.ramos@munticares.ph',     'Benigno Ramos',              'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-11-12 02:50:00+00'::timestamptz)
)
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, confirmation_token, recovery_token,
  email_change_token_new, email_change, phone_change, reauthentication_token,
  raw_app_meta_data, raw_user_meta_data,
  is_sso_user, is_anonymous, created_at, updated_at
)
SELECT
  '00000000-0000-0000-0000-000000000000'::uuid,
  s.id,
  'authenticated',
  'authenticated',
  s.email,
  extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
  s.joined_at,
  '', '', '', '', '', '',
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', s.full_name, 'role', s.role, 'email', s.email, 'email_verified', true),
  false,
  false,
  s.joined_at,
  s.joined_at
FROM seed_accounts s
ON CONFLICT (id) DO NOTHING;

-- Keep auth.identities, account_role_choices, and public.users timestamps/avatars aligned
WITH seed_accounts (id, email, full_name, role, avatar_url, joined_at) AS (
  VALUES
    ('11111111-1111-4111-8111-000000000001'::uuid, 'clarissa.mendoza@munticares.ph',  'Nurse Clarissa Mendoza, RN', 'provider', '/images/avatars/avatar_nurse_female.jpg',       '2026-06-14 02:15:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000002'::uuid, 'rafael.villanueva@munticares.ph', 'Dr. Rafael Villanueva, MD',  'provider', '/images/avatars/avatar_doctor_male.jpg',        '2026-07-08 04:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000003'::uuid, 'marisol.bautista@munticares.ph',  'Marisol Bautista, PTRP',     'provider', '/images/avatars/avatar_doctor_female_asian.jpg','2026-08-03 01:45:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000004'::uuid, 'amina.pangilinan@munticares.ph',  'Nurse Amina Pangilinan, RN', 'provider', '/images/avatars/avatar_nurse_hijab_female.jpg', '2026-08-22 06:10:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000005'::uuid, 'jerome.dalisay@munticares.ph',    'Jerome Dalisay, PTRP',       'provider', '/images/avatars/avatar_doctor_black_male.jpg',  '2026-09-15 03:20:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000006'::uuid, 'elena.navarro@munticares.ph',     'Nurse Elena Navarro, RN',    'provider', '/images/avatars/avatar_nurse_female.jpg',       '2026-10-06 05:00:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000007'::uuid, 'paolo.reyes@munticares.ph',       'Nurse Paolo Reyes, RN',      'provider', '/images/avatars/avatar_surgeon_male.jpg',       '2026-11-24 07:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000008'::uuid, 'teresita.aquino@munticares.ph',   'Teresita Aquino, PTRP',      'provider', '/images/avatars/avatar_doctor_female_asian.jpg','2026-11-26 02:10:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000001'::uuid, 'remedios.santos@munticares.ph',   'Lola Remedios Santos',       'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-06-18 03:00:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000002'::uuid, 'ernesto.deleon@munticares.ph',    'Lolo Ernesto De Leon',       'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-07-05 05:40:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000003'::uuid, 'corazon.magsaysay@munticares.ph', 'Corazon Magsaysay',          'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-07-24 02:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000004'::uuid, 'arturo.pascual@munticares.ph',    'Arturo Pascual',             'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-08-11 08:25:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000005'::uuid, 'patricia.mercado@munticares.ph',  'Patricia Mercado',           'patient',  '/images/avatars/avatar_patient_female.jpg',     '2026-08-29 01:50:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000006'::uuid, 'danilo.tolentino@munticares.ph',  'Danilo Tolentino',           'patient',  '/images/avatars/avatar_patient_shirt_tie.jpg',  '2026-09-10 04:05:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000007'::uuid, 'natividad.ocampo@munticares.ph',  'Natividad Ocampo',           'patient',  '/images/avatars/avatar_patient_grandma.jpg',    '2026-09-25 06:45:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000008'::uuid, 'miguelito.soriano@munticares.ph', 'Miguelito Soriano',          'patient',  '/images/avatars/avatar_patient_hoodie.jpg',     '2026-10-14 03:35:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000009'::uuid, 'lourdes.enriquez@munticares.ph',  'Lourdes Enriquez',           'patient',  '/images/avatars/avatar_patient_female_ref.jpg', '2026-10-28 05:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000010'::uuid, 'benigno.ramos@munticares.ph',     'Benigno Ramos',              'patient',  '/images/avatars/avatar_patient_grandpa.jpg',    '2026-11-12 02:50:00+00'::timestamptz)
)
INSERT INTO public.account_role_choices (user_id, role, selected_at)
SELECT id, role, joined_at FROM seed_accounts
ON CONFLICT (user_id) DO NOTHING;

UPDATE public.users u
SET
  created_at = s.joined_at,
  avatar_url = s.avatar_url,
  full_name  = s.full_name
FROM (
  VALUES
    ('11111111-1111-4111-8111-000000000001'::uuid, 'Nurse Clarissa Mendoza, RN', '/images/avatars/avatar_nurse_female.jpg',       '2026-06-14 02:15:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000002'::uuid, 'Dr. Rafael Villanueva, MD',  '/images/avatars/avatar_doctor_male.jpg',        '2026-07-08 04:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000003'::uuid, 'Marisol Bautista, PTRP',     '/images/avatars/avatar_doctor_female_asian.jpg','2026-08-03 01:45:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000004'::uuid, 'Nurse Amina Pangilinan, RN', '/images/avatars/avatar_nurse_hijab_female.jpg', '2026-08-22 06:10:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000005'::uuid, 'Jerome Dalisay, PTRP',       '/images/avatars/avatar_doctor_black_male.jpg',  '2026-09-15 03:20:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000006'::uuid, 'Nurse Elena Navarro, RN',    '/images/avatars/avatar_nurse_female.jpg',       '2026-10-06 05:00:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000007'::uuid, 'Nurse Paolo Reyes, RN',      '/images/avatars/avatar_surgeon_male.jpg',       '2026-11-24 07:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000008'::uuid, 'Teresita Aquino, PTRP',      '/images/avatars/avatar_doctor_female_asian.jpg','2026-11-26 02:10:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000001'::uuid, 'Lola Remedios Santos',       '/images/avatars/avatar_patient_grandma.jpg',    '2026-06-18 03:00:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000002'::uuid, 'Lolo Ernesto De Leon',       '/images/avatars/avatar_patient_grandpa.jpg',    '2026-07-05 05:40:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000003'::uuid, 'Corazon Magsaysay',          '/images/avatars/avatar_patient_grandma.jpg',    '2026-07-24 02:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000004'::uuid, 'Arturo Pascual',             '/images/avatars/avatar_patient_grandpa.jpg',    '2026-08-11 08:25:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000005'::uuid, 'Patricia Mercado',           '/images/avatars/avatar_patient_female.jpg',     '2026-08-29 01:50:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000006'::uuid, 'Danilo Tolentino',           '/images/avatars/avatar_patient_shirt_tie.jpg',  '2026-09-10 04:05:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000007'::uuid, 'Natividad Ocampo',           '/images/avatars/avatar_patient_grandma.jpg',    '2026-09-25 06:45:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000008'::uuid, 'Miguelito Soriano',          '/images/avatars/avatar_patient_hoodie.jpg',     '2026-10-14 03:35:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000009'::uuid, 'Lourdes Enriquez',           '/images/avatars/avatar_patient_female_ref.jpg', '2026-10-28 05:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000010'::uuid, 'Benigno Ramos',              '/images/avatars/avatar_patient_grandpa.jpg',    '2026-11-12 02:50:00+00'::timestamptz)
) AS s(id, full_name, avatar_url, joined_at)
WHERE u.id = s.id;

-- Give existing providers/patients clean default avatars if currently null (non-destructive)
UPDATE public.users SET avatar_url = '/images/avatars/avatar_doctor_male.jpg'   WHERE id = '9edbe187-8c04-4e3c-a07e-cfe68431b31c' AND avatar_url IS NULL;
UPDATE public.users SET avatar_url = '/images/avatars/avatar_surgeon_male.jpg'  WHERE id = '5957f9f3-1cca-45b4-9332-2a4970b555d6' AND avatar_url IS NULL;
UPDATE public.users SET avatar_url = '/images/avatars/avatar_patient_hoodie.jpg' WHERE id = '111e03fd-7b4c-40c7-8c27-950edbb16a3f' AND avatar_url IS NULL;
UPDATE public.users SET avatar_url = '/images/avatars/avatar_patient_shirt_tie.jpg' WHERE id = '86a9fa82-9462-41e2-b04c-501c927d6fab' AND avatar_url IS NULL;
UPDATE public.users SET avatar_url = '/images/avatars/avatar_patient_hoodie_ref.jpg' WHERE id = '0eaaaab3-eac3-4555-979c-c4429a56903a' AND avatar_url IS NULL;

-- ============================================================================
-- 2. PROVIDER PROFILES (Polish 2 existing + populate 8 community providers)
-- ============================================================================
UPDATE public.providers
SET
  bio = CASE WHEN bio = 'asdasdsadasdfasdf' OR trim(coalesce(bio,'')) = '' THEN
    'Licensed Muntinlupa home-care nurse specializing in sterile wound dressing, post-operative recovery, and vital signs monitoring across Cupang, Alabang, and nearby barangays.'
    ELSE bio END,
  languages = CASE WHEN array_length(languages, 1) IS NULL THEN ARRAY['English', 'Tagalog'] ELSE languages END,
  license_expiry = COALESCE(license_expiry, '2028-09-30'::date)
WHERE user_id = '9edbe187-8c04-4e3c-a07e-cfe68431b31c';

UPDATE public.providers
SET
  bio = CASE WHEN bio = 'registered doctor' OR trim(coalesce(bio,'')) = '' THEN
    'Registered home-visit physician providing non-emergency consultations, elderly wellness assessments, and chronic disease follow-ups throughout Muntinlupa City.'
    ELSE bio END,
  languages = CASE WHEN array_length(languages, 1) IS NULL THEN ARRAY['English', 'Tagalog'] ELSE languages END,
  license_expiry = COALESCE(license_expiry, '2028-06-15'::date),
  location = CASE WHEN location = 'Muntinlupa City' THEN 'Filinvest Corporate City, Alabang, Muntinlupa City' ELSE location END
WHERE user_id = '5957f9f3-1cca-45b4-9332-2a4970b555d6';

UPDATE public.providers p
SET
  services = d.services,
  location = d.location,
  phone = d.phone,
  bio = d.bio,
  is_profile_complete = true,
  is_approved = d.is_approved,
  professional_id_status = d.id_status,
  license_number = d.license_no,
  license_expiry = d.license_exp,
  service_radius_km = d.radius_km,
  languages = d.languages,
  base_lat = d.lat,
  base_lng = d.lng,
  created_at = d.joined_at
FROM (
  VALUES
    ('11111111-1111-4111-8111-000000000001'::uuid,
      ARRAY['Wound Care','Post-Surgery Recovery','Vital Signs Monitoring','Medication Administration'],
      'Civic Drive, Filinvest City, Alabang, Muntinlupa City', '09175521041',
      'PRC-licensed Registered Nurse with 8 years of surgical ward and home-care experience. Gentle sterile wound care, diabetic foot dressing, and post-discharge monitoring across Alabang, Cupang, and Ayala Alabang.',
      true, 'verified', 'RN-0842195', '2028-11-30'::date, 10, ARRAY['English','Tagalog'], 14.4235, 121.0419, '2026-06-14 02:15:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000002'::uuid,
      ARRAY['General Consultation','Elderly Care','Vital Signs Monitoring','Post-Operative Care'],
      'Madrigal Avenue, Ayala Alabang, Muntinlupa City', '09178214490',
      'Family medicine physician focusing on senior home consultations, hypertension and diabetes follow-up care, and post-hospitalization recovery plans for Muntinlupa households.',
      true, 'verified', 'MD-0149832', '2029-03-31'::date, 12, ARRAY['English','Tagalog'], 14.4212, 121.0218, '2026-07-08 04:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000003'::uuid,
      ARRAY['Physical Therapy','Stroke Rehab','Elderly Care'],
      'Rizal Street, Barangay Poblacion, Muntinlupa City', '09184329915',
      'Licensed Physical Therapist specializing in post-stroke neuro-rehabilitation, balance and gait retraining for seniors, and post-orthopedic mobility recovery at home.',
      true, 'verified', 'PT-0039214', '2028-08-31'::date, 10, ARRAY['English','Tagalog'], 14.3915, 121.0432, '2026-08-03 01:45:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000004'::uuid,
      ARRAY['Nursing Care','Wound Dressing','Medication Administration','Elderly Care'],
      'National Road, Barangay Putatan, Muntinlupa City', '09196452281',
      'Compassionate community RN trained in geriatric home nursing, insulin and oral medication management, catheter maintenance, and surgical incision dressing.',
      true, 'verified', 'RN-0913407', '2029-01-31'::date, 8, ARRAY['English','Tagalog'], 14.3987, 121.0445, '2026-08-22 06:10:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000005'::uuid,
      ARRAY['Physical Therapy','Post-Operative Care','Stroke Rehab','Vital Signs Monitoring'],
      'Victoria Homes, Barangay Tunasan, Muntinlupa City', '09173198854',
      'Home-based orthopedic and neurological physical therapist helping knee replacement, spine recovery, and stroke patients regain safe independence at home.',
      true, 'verified', 'PT-0045120', '2028-10-31'::date, 10, ARRAY['English','Tagalog'], 14.3792, 121.0478, '2026-09-15 03:20:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000006'::uuid,
      ARRAY['Elderly Care','Dementia Care','Nursing Care','Vital Signs Monitoring'],
      'East Service Road, Barangay Sucat, Muntinlupa City', '09187643012',
      'Senior care and memory-support nurse experienced in dementia-friendly home routines, caregiver coaching, and routine cardiopulmonary vital signs tracking.',
      true, 'verified', 'RN-0778421', '2028-12-31'::date, 9, ARRAY['English','Tagalog'], 14.4448, 121.0489, '2026-10-06 05:00:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000007'::uuid,
      ARRAY['Wound Care','Vital Signs Monitoring','Medication Administration'],
      'Bayanan Main Road, Barangay Bayanan, Muntinlupa City', '09174402918',
      'Registered Nurse based in Barangay Bayanan applying to provide home wound care, blood pressure/glucose checks, and medication adherence support.',
      false, 'pending', 'RN-0956118', '2029-05-31'::date, 8, ARRAY['English','Tagalog'], 14.4079, 121.0471, '2026-11-24 07:30:00+00'::timestamptz),
    ('11111111-1111-4111-8111-000000000008'::uuid,
      ARRAY['Physical Therapy','Elderly Care','Stroke Rehab'],
      'M. L. Quezon Avenue, Barangay Buli, Muntinlupa City', '09195281140',
      'Licensed Physical Therapist in Barangay Buli specializing in gentle geriatric strength conditioning, arthritis mobility exercises, and post-stroke home therapy.',
      false, 'pending', 'PT-0052890', '2029-07-31'::date, 8, ARRAY['English','Tagalog'], 14.4368, 121.0504, '2026-11-26 02:10:00+00'::timestamptz)
) AS d(user_id, services, location, phone, bio, is_approved, id_status, license_no, license_exp, radius_km, languages, lat, lng, joined_at)
WHERE p.user_id = d.user_id;

-- ============================================================================
-- 3. PATIENT PROFILES & MEDICAL HISTORIES (10 community + enrich existing)
-- ============================================================================
UPDATE public.patients p
SET
  phone = d.phone,
  address = d.address,
  unit = d.unit,
  subdivision = d.subdivision,
  date_of_birth = d.dob,
  emergency_contact = d.ec_name || ' - ' || d.ec_phone,
  emergency_contact_name = d.ec_name,
  emergency_contact_phone = d.ec_phone,
  caregiver_name = d.cg_name,
  caregiver_relationship = d.cg_rel,
  caregiver_phone = d.cg_phone,
  caregiver_can_consent = d.cg_consent,
  preferred_language = d.lang,
  access_needs = d.access_needs,
  latitude = d.lat,
  longitude = d.lng,
  geocoded_at = d.joined_at,
  privacy_consent_at = d.joined_at,
  is_profile_complete = true,
  created_at = d.joined_at
FROM (
  VALUES
    ('22222222-2222-4222-8222-000000000001'::uuid, '09172234101', 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'Blk 4 Lot 12', 'Alabang Hills Village', '1948-05-14'::date, 'Maricel Santos', '09172234102', 'Maricel Santos', 'Daughter', '09172234102', true, 'fil', ARRAY['wheelchair','stairs'], 14.4241, 121.0389, '2026-06-18 03:00:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000002'::uuid, '09178841205', '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', '18 Narra St', 'Ayala Alabang Village', '1945-11-02'::date, 'Marco De Leon', '09178841206', 'Marco De Leon', 'Son', '09178841206', true, 'en', ARRAY['hearing','wheelchair'], 14.4198, 121.0235, '2026-07-05 05:40:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000003'::uuid, '09185549012', '42 Sampaguita Street, Bayanan, Muntinlupa City (Gate/Notes: Green gate near barangay hall)', '42 Sampaguita St', 'Bayanan Proper', '1956-03-21'::date, 'Liza Magsaysay', '09185549013', 'Liza Magsaysay', 'Daughter', '09185549013', true, 'fil', ARRAY['vision'], 14.4092, 121.0455, '2026-07-24 02:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000004'::uuid, '09193317720', '77 Espeleta Street, Barangay Buli, Muntinlupa City', '77 Espeleta St', 'Buli', '1952-08-19'::date, 'Noel Pascual', '09193317721', 'Noel Pascual', 'Son', '09193317721', true, 'fil', ARRAY['oxygen','bedbound'], 14.4352, 121.0491, '2026-08-11 08:25:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000005'::uuid, '09176128834', 'Unit 3B Katarungan Residences, Poblacion, Muntinlupa City', 'Unit 3B', 'Katarungan Village', '1989-02-09'::date, 'Carlo Mercado', '09176128835', NULL, NULL, NULL, false, 'en', ARRAY[]::text[], 14.3931, 121.0419, '2026-08-29 01:50:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000006'::uuid, '09182046619', 'Blk 9 Lot 5 Soldiers Hills Village, Putatan, Muntinlupa City', 'Blk 9 Lot 5', 'Soldiers Hills Village', '1961-10-12'::date, 'Teresita Tolentino', '09182046620', 'Teresita Tolentino', 'Spouse', '09182046620', false, 'en', ARRAY['stairs'], 14.3974, 121.0462, '2026-09-10 04:05:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000007'::uuid, '09179415508', '15 Purok 4, Barangay Sucat, Muntinlupa City (Gate/Notes: Beside Sucat chapel)', '15 Purok 4', 'Sucat', '1950-12-03'::date, 'Grace Ocampo', '09179415509', 'Grace Ocampo', 'Daughter', '09179415509', true, 'fil', ARRAY['wheelchair','vision'], 14.4461, 121.0472, '2026-09-25 06:45:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000008'::uuid, '09194473021', '28 Parkhomes Subdivision, Barangay Tunasan, Muntinlupa City', '28', 'Parkhomes Subdivision', '1978-06-30'::date, 'Mylene Soriano', '09194473022', NULL, NULL, NULL, false, 'en', ARRAY[]::text[], 14.3814, 121.0492, '2026-10-14 03:35:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000009'::uuid, '09175091147', '54 Don Jesus Blvd, Cupang, Muntinlupa City', '54', 'Cupang', '1954-07-17'::date, 'Carla Enriquez', '09175091148', 'Carla Enriquez', 'Daughter', '09175091148', true, 'fil', ARRAY['lift','wheelchair'], 14.4291, 121.0512, '2026-10-28 05:15:00+00'::timestamptz),
    ('22222222-2222-4222-8222-000000000010'::uuid, '09186732294', '102 Tierra Nueva Village, Alabang, Muntinlupa City', '102', 'Tierra Nueva Village', '1958-01-25'::date, 'Elena Ramos', '09186732295', 'Elena Ramos', 'Spouse', '09186732295', true, 'en', ARRAY['stairs'], 14.4178, 121.0436, '2026-11-12 02:50:00+00'::timestamptz)
) AS d(user_id, phone, address, unit, subdivision, dob, ec_name, ec_phone, cg_name, cg_rel, cg_phone, cg_consent, lang, access_needs, lat, lng, joined_at)
WHERE p.user_id = d.user_id;

-- Medical histories for community patients + enrich existing patient medical histories
INSERT INTO public.medical_histories (patient_id, allergies, chronic_conditions, past_surgeries, medications, blood_type, updated_at)
VALUES
  -- Existing patients (upsert enriched clinical details)
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456'::uuid, 'No known drug allergies', 'Type 2 Diabetes Mellitus, Mild Hypertension', 'Appendectomy (2019)', 'Metformin 500mg twice daily, Losartan 50mg once daily', 'O+', now() - interval '3 days'),
  ('111e03fd-7b4c-40c7-8c27-950edbb16a3f'::uuid, 'Penicillin (mild rash)', 'Seasonal Allergic Rhinitis', 'None', 'Cetirizine 10mg as needed', 'A+', now() - interval '4 days'),
  ('86a9fa82-9462-41e2-b04c-501c927d6fab'::uuid, 'No known allergies', 'Hypertension Stage 1', 'Right Knee Arthroscopy (2024)', 'Amlodipine 5mg once daily', 'B+', now() - interval '5 days'),
  ('8b1e338d-dd1f-4992-92e9-b3eb911d6004'::uuid, 'Aspirin, Shellfish', 'Mild Persistent Asthma, Post-Pneumonia Recovery', 'None', 'Salbutamol inhaler PRN, Budesonide/Formoterol BID', 'AB+', now() - interval '2 days'),
  ('0eaaaab3-eac3-4555-979c-c4429a56903a'::uuid, 'No known allergies', 'Lower Back Strain', 'None', 'Celecoxib 200mg PRN with meals', 'O+', now() - interval '2 days'),
  -- Community patients
  ('22222222-2222-4222-8222-000000000001'::uuid, 'Sulfa drugs', 'Hypertension, Knee Osteoarthritis', 'Cataract Extraction (2022)', 'Losartan 50mg OD, Amlodipine 5mg OD, Calcium + Vitamin D', 'O+', '2026-06-18 03:10:00+00'),
  ('22222222-2222-4222-8222-000000000002'::uuid, 'No known drug allergies', 'Post-Ischemic Stroke (Left Hemiparesis), Atrial Fibrillation', 'None', 'Apixaban 5mg BID, Atorvastatin 40mg ON, Bisoprolol 2.5mg OD', 'A+', '2026-07-05 05:50:00+00'),
  ('22222222-2222-4222-8222-000000000003'::uuid, 'Ibuprofen', 'Type 2 Diabetes Mellitus, Diabetic Peripheral Neuropathy', 'Cholecystectomy (2017)', 'Metformin 850mg BID, Sitagliptin 100mg OD, Vitamin B-Complex', 'B+', '2026-07-24 02:30:00+00'),
  ('22222222-2222-4222-8222-000000000004'::uuid, 'No known allergies', 'COPD Gold Stage III, Post-Pneumonia', 'None', 'Tiotropium inhaler OD, Supplemental O2 2LPM PRN', 'O-', '2026-08-11 08:40:00+00'),
  ('22222222-2222-4222-8222-000000000005'::uuid, 'Latex (mild contact sensitivity)', 'None', 'Cesarean Section (Nov 2026)', 'Ferrous Sulfate + Folic Acid OD, Paracetamol 500mg PRN', 'A+', '2026-11-10 04:00:00+00'),
  ('22222222-2222-4222-8222-000000000006'::uuid, 'No known allergies', 'Hypertension, Hyperlipidemia', 'Right Total Knee Replacement (Oct 2026)', 'Telmisartan 40mg OD, Rosuvastatin 10mg ON', 'B+', '2026-10-18 06:00:00+00'),
  ('22222222-2222-4222-8222-000000000007'::uuid, 'Codeine', 'Early-Stage Alzheimer''s Disease, Hypertension', 'None', 'Donepezil 5mg ON, Losartan 50mg OD', 'O+', '2026-09-25 07:00:00+00'),
  ('22222222-2222-4222-8222-000000000008'::uuid, 'No known allergies', 'L4-L5 Lumbar Disc Herniation', 'None', 'Eperisone 50mg TID, Vitamin B1+B6+B12 OD', 'A-', '2026-10-14 03:50:00+00'),
  ('22222222-2222-4222-8222-000000000009'::uuid, 'NSAIDs (avoid)', 'Chronic Kidney Disease Stage 3, Hypertension', 'AV Fistula Evaluation (2025)', 'Amlodipine 10mg OD, Ketoanalogues TID, Sodium Bicarbonate', 'O+', '2026-10-28 05:30:00+00'),
  ('22222222-2222-4222-8222-000000000010'::uuid, 'No known allergies', 'Coronary Artery Disease, Type 2 Diabetes', 'Coronary Artery Bypass Graft (Oct 2026)', 'Aspirin 80mg OD, Clopidogrel 75mg OD, Atorvastatin 40mg ON, Metoprolol 25mg BID', 'AB+', '2026-11-12 03:10:00+00')
ON CONFLICT (patient_id) DO UPDATE SET
  allergies = EXCLUDED.allergies,
  chronic_conditions = EXCLUDED.chronic_conditions,
  past_surgeries = EXCLUDED.past_surgeries,
  medications = EXCLUDED.medications,
  blood_type = EXCLUDED.blood_type,
  updated_at = EXCLUDED.updated_at;

-- ============================================================================
-- 4. SERVICE REQUESTS (~36 visits across Jun–Nov 2026, Today 2026-11-27, & Upcoming)
--    Zero slot overlaps per provider among Pending/Accepted/On The Way/Arrived!
-- ============================================================================
INSERT INTO public.requests (
  id, patient_id, provider_id, service, status, date, time, duration_minutes,
  notes, dest_lat, dest_lng, dest_address, dest_source, dest_version, dest_updated_at,
  route_started_at, arrived_at, created_at
)
VALUES
  -- JUNE 2026 (3 Completed)
  ('33333333-3333-4333-8333-000000000001'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Vital Signs Monitoring', 'Completed', '2026-06-22', '09:30:00', 30, 'Monthly blood pressure and wellness check for Lola Remedios.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-06-20 02:00:00+00', '2026-06-22 01:05:00+00', '2026-06-22 01:25:00+00', '2026-06-20 02:00:00+00'),
  ('33333333-3333-4333-8333-000000000002'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Medication Administration', 'Completed', '2026-06-26', '10:00:00', 30, 'Pillbox reconciliation and antihypertensive adherence review.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-06-24 03:15:00+00', '2026-06-26 01:40:00+00', '2026-06-26 01:58:00+00', '2026-06-24 03:15:00+00'),
  ('33333333-3333-4333-8333-000000000003'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Wound Care', 'Completed', '2026-06-29', '14:00:00', 60, 'Minor shin abrasion sterile dressing change.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-06-28 05:00:00+00', '2026-06-29 05:35:00+00', '2026-06-29 05:56:00+00', '2026-06-28 05:00:00+00'),

  -- JULY 2026 (4 Completed)
  ('33333333-3333-4333-8333-000000000004'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000002', 'General Consultation', 'Completed', '2026-07-11', '09:00:00', 30, 'Post-discharge home assessment after mild ischemic stroke.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-07-09 04:00:00+00', '2026-07-11 00:40:00+00', '2026-07-11 00:57:00+00', '2026-07-09 04:00:00+00'),
  ('33333333-3333-4333-8333-000000000005'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000002', 'Elderly Care', 'Completed', '2026-07-17', '11:00:00', 60, 'Comprehensive senior wellness review and joint mobility evaluation.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-07-15 06:20:00+00', '2026-07-17 02:35:00+00', '2026-07-17 02:55:00+00', '2026-07-15 06:20:00+00'),
  ('33333333-3333-4333-8333-000000000006'::uuid, '22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', 'Wound Care', 'Completed', '2026-07-26', '13:30:00', 60, 'Diabetic foot dressing inspection and capillary glucose reading.', 14.4092, 121.0455, '42 Sampaguita Street, Bayanan, Muntinlupa City', 'booking', 1, '2026-07-25 01:30:00+00', '2026-07-26 05:10:00+00', '2026-07-26 05:27:00+00', '2026-07-25 01:30:00+00'),
  ('33333333-3333-4333-8333-000000000007'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000002', 'Vital Signs Monitoring', 'Completed', '2026-07-30', '10:30:00', 30, 'Heart rate, INR follow-up discussion, and BP monitoring.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-07-28 03:45:00+00', '2026-07-30 02:10:00+00', '2026-07-30 02:28:00+00', '2026-07-28 03:45:00+00'),

  -- AUGUST 2026 (6 Completed)
  ('33333333-3333-4333-8333-000000000008'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', 'Stroke Rehab', 'Completed', '2026-08-06', '09:30:00', 60, 'Initial post-stroke range-of-motion and transfer training session.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-08-04 02:00:00+00', '2026-08-06 01:05:00+00', '2026-08-06 01:26:00+00', '2026-08-04 02:00:00+00'),
  ('33333333-3333-4333-8333-000000000009'::uuid, '22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000001', 'Vital Signs Monitoring', 'Completed', '2026-08-14', '10:00:00', 30, 'SpO2, lung auscultation, and oxygen concentrator safety check.', 14.4352, 121.0491, '77 Espeleta Street, Barangay Buli, Muntinlupa City', 'booking', 1, '2026-08-12 05:10:00+00', '2026-08-14 01:35:00+00', '2026-08-14 01:55:00+00', '2026-08-12 05:10:00+00'),
  ('33333333-3333-4333-8333-000000000010'::uuid, '22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000004', 'Wound Dressing', 'Completed', '2026-08-24', '14:00:00', 60, 'Follow-up sterile foot dressing change; healing progressing well.', 14.4092, 121.0455, '42 Sampaguita Street, Bayanan, Muntinlupa City', 'booking', 1, '2026-08-23 02:00:00+00', '2026-08-24 05:40:00+00', '2026-08-24 05:57:00+00', '2026-08-23 02:00:00+00'),
  ('33333333-3333-4333-8333-000000000011'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', 'Physical Therapy', 'Completed', '2026-08-25', '09:30:00', 60, 'Left upper extremity neuromuscular re-education and balance drills.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-08-24 04:00:00+00', '2026-08-25 01:05:00+00', '2026-08-25 01:28:00+00', '2026-08-24 04:00:00+00'),
  ('33333333-3333-4333-8333-000000000012'::uuid, '22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000004', 'Nursing Care', 'Completed', '2026-08-28', '11:00:00', 60, 'Bedside nursing assessment and breathing exercises coaching.', 14.4352, 121.0491, '77 Espeleta Street, Barangay Buli, Muntinlupa City', 'booking', 1, '2026-08-26 07:00:00+00', '2026-08-28 02:40:00+00', '2026-08-28 02:56:00+00', '2026-08-26 07:00:00+00'),
  ('33333333-3333-4333-8333-000000000013'::uuid, '22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000002', 'General Consultation', 'Completed', '2026-08-31', '15:00:00', 30, 'Prenatal wellness and blood pressure follow-up at home.', 14.3931, 121.0419, 'Unit 3B Katarungan Residences, Poblacion, Muntinlupa City', 'booking', 1, '2026-08-30 01:20:00+00', '2026-08-31 06:40:00+00', '2026-08-31 06:58:00+00', '2026-08-30 01:20:00+00'),

  -- SEPTEMBER 2026 (7 Completed)
  ('33333333-3333-4333-8333-000000000014'::uuid, '22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000003', 'Physical Therapy', 'Completed', '2026-09-12', '10:00:00', 60, 'Pre-operative quadriceps strengthening prior to knee surgery.', 14.3974, 121.0462, 'Blk 9 Lot 5 Soldiers Hills Village, Putatan, Muntinlupa City', 'booking', 1, '2026-09-11 03:00:00+00', '2026-09-12 01:35:00+00', '2026-09-12 01:55:00+00', '2026-09-11 03:00:00+00'),
  ('33333333-3333-4333-8333-000000000015'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000005', 'Stroke Rehab', 'Completed', '2026-09-18', '09:00:00', 60, 'Assisted standing and walker gait progression in living room.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-09-16 05:00:00+00', '2026-09-18 00:35:00+00', '2026-09-18 00:54:00+00', '2026-09-16 05:00:00+00'),
  ('33333333-3333-4333-8333-000000000016'::uuid, '22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000004', 'Medication Administration', 'Completed', '2026-09-20', '14:30:00', 30, 'Insulin pen injection technique refresher with daughter Liza.', 14.4092, 121.0455, '42 Sampaguita Street, Bayanan, Muntinlupa City', 'booking', 1, '2026-09-18 08:15:00+00', '2026-09-20 06:10:00+00', '2026-09-20 06:28:00+00', '2026-09-18 08:15:00+00'),
  ('33333333-3333-4333-8333-000000000017'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'Vital Signs Monitoring', 'Completed', '2026-09-22', '09:30:00', 30, 'Quarterly BP log review and hydration check.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-09-20 02:30:00+00', '2026-09-22 01:08:00+00', '2026-09-22 01:26:00+00', '2026-09-20 02:30:00+00'),
  ('33333333-3333-4333-8333-000000000018'::uuid, '22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000004', 'Elderly Care', 'Completed', '2026-09-27', '10:30:00', 60, 'Home safety walkthrough and memory-support daily routine setup.', 14.4461, 121.0472, '15 Purok 4, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-09-25 09:00:00+00', '2026-09-27 02:05:00+00', '2026-09-27 02:27:00+00', '2026-09-25 09:00:00+00'),
  ('33333333-3333-4333-8333-000000000019'::uuid, '22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000002', 'General Consultation', 'Completed', '2026-09-28', '13:30:00', 30, 'Pulmonary follow-up and nebulization regimen review.', 14.4352, 121.0491, '77 Espeleta Street, Barangay Buli, Muntinlupa City', 'booking', 1, '2026-09-26 04:00:00+00', '2026-09-28 05:10:00+00', '2026-09-28 05:29:00+00', '2026-09-26 04:00:00+00'),
  ('33333333-3333-4333-8333-000000000020'::uuid, '22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000005', 'Physical Therapy', 'Completed', '2026-09-30', '15:00:00', 60, 'Joint flexibility and crutch training before hospital admission.', 14.3974, 121.0462, 'Blk 9 Lot 5 Soldiers Hills Village, Putatan, Muntinlupa City', 'booking', 1, '2026-09-28 06:00:00+00', '2026-09-30 06:35:00+00', '2026-09-30 06:55:00+00', '2026-09-28 06:00:00+00'),

  -- OCTOBER 2026 (8 Completed)
  ('33333333-3333-4333-8333-000000000021'::uuid, '22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', 'Dementia Care', 'Completed', '2026-10-09', '10:00:00', 60, 'Structured cognitive engagement and caregiver communication guidance.', 14.4461, 121.0472, '15 Purok 4, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-10-07 03:30:00+00', '2026-10-09 01:40:00+00', '2026-10-09 01:58:00+00', '2026-10-07 03:30:00+00'),
  ('33333333-3333-4333-8333-000000000022'::uuid, '22222222-2222-4222-8222-000000000008', '11111111-1111-4111-8111-000000000005', 'Physical Therapy', 'Completed', '2026-10-16', '14:00:00', 60, 'Lumbar traction exercises, core stabilization, and posture coaching.', 14.3814, 121.0492, '28 Parkhomes Subdivision, Barangay Tunasan, Muntinlupa City', 'booking', 1, '2026-10-14 07:00:00+00', '2026-10-16 05:35:00+00', '2026-10-16 05:56:00+00', '2026-10-14 07:00:00+00'),
  ('33333333-3333-4333-8333-000000000023'::uuid, '22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000003', 'Post-Operative Care', 'Completed', '2026-10-21', '09:30:00', 60, 'Early post-TKR knee flexion exercises and ice compression protocol.', 14.3974, 121.0462, 'Blk 9 Lot 5 Soldiers Hills Village, Putatan, Muntinlupa City', 'booking', 1, '2026-10-19 04:20:00+00', '2026-10-21 01:05:00+00', '2026-10-21 01:27:00+00', '2026-10-19 04:20:00+00'),
  ('33333333-3333-4333-8333-000000000024'::uuid, '22222222-2222-4222-8222-000000000009', '11111111-1111-4111-8111-000000000006', 'Vital Signs Monitoring', 'Completed', '2026-10-29', '11:00:00', 30, 'Blood pressure, ankle edema check, and fluid intake tracking.', 14.4291, 121.0512, '54 Don Jesus Blvd, Cupang, Muntinlupa City', 'booking', 1, '2026-10-28 06:00:00+00', '2026-10-29 02:40:00+00', '2026-10-29 02:58:00+00', '2026-10-28 06:00:00+00'),
  ('33333333-3333-4333-8333-000000000025'::uuid, '22222222-2222-4222-8222-000000000008', '11111111-1111-4111-8111-000000000005', 'Physical Therapy', 'Completed', '2026-10-23', '14:00:00', 60, 'Session 2 lumbar decompression and sciatica relief stretches.', 14.3814, 121.0492, '28 Parkhomes Subdivision, Barangay Tunasan, Muntinlupa City', 'booking', 1, '2026-10-21 02:40:00+00', '2026-10-23 05:35:00+00', '2026-10-23 05:56:00+00', '2026-10-21 02:40:00+00'),
  ('33333333-3333-4333-8333-000000000026'::uuid, '22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', 'Elderly Care', 'Completed', '2026-10-26', '10:00:00', 60, 'Fall-prevention mobility check and medication organizer setup.', 14.4461, 121.0472, '15 Purok 4, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-10-24 03:00:00+00', '2026-10-26 01:35:00+00', '2026-10-26 01:55:00+00', '2026-10-24 03:00:00+00'),
  ('33333333-3333-4333-8333-000000000027'::uuid, '22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', 'Wound Care', 'Completed', '2026-10-27', '13:30:00', 60, 'Final wound healing confirmation; skin fully epithelialized.', 14.4092, 121.0455, '42 Sampaguita Street, Bayanan, Muntinlupa City', 'booking', 1, '2026-10-25 04:15:00+00', '2026-10-27 05:10:00+00', '2026-10-27 05:27:00+00', '2026-10-25 04:15:00+00'),
  ('33333333-3333-4333-8333-000000000028'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000002', 'General Consultation', 'Completed', '2026-10-30', '11:00:00', 30, 'Hypertension medication dosage follow-up and lab review.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-10-29 01:00:00+00', '2026-10-30 02:40:00+00', '2026-10-30 02:56:00+00', '2026-10-29 01:00:00+00'),

  -- NOVEMBER 2026 COMPLETED VISITS (involving EXISTING patients & providers + community!)
  ('33333333-3333-4333-8333-000000000029'::uuid, '22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000001', 'Post-Surgery Recovery', 'Completed', '2026-11-14', '10:00:00', 60, 'Post-C-section surgical incision cleaning and waterproof dressing.', 14.3931, 121.0419, 'Unit 3B Katarungan Residences, Poblacion, Muntinlupa City', 'booking', 1, '2026-11-12 05:00:00+00', '2026-11-14 01:35:00+00', '2026-11-14 01:57:00+00', '2026-11-12 05:00:00+00'),
  ('33333333-3333-4333-8333-000000000030'::uuid, '22222222-2222-4222-8222-000000000010', '11111111-1111-4111-8111-000000000002', 'Post-Operative Care', 'Completed', '2026-11-16', '09:30:00', 60, 'Post-CABG sternal incision inspection and cardiac medication check.', 14.4178, 121.0436, '102 Tierra Nueva Village, Alabang, Muntinlupa City', 'booking', 1, '2026-11-14 03:20:00+00', '2026-11-16 01:05:00+00', '2026-11-16 01:28:00+00', '2026-11-14 03:20:00+00'),
  -- Existing Provider John Lawrence Soriano (9edbe187) completed visits
  ('33333333-3333-4333-8333-000000000031'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Vital Signs Monitoring', 'Completed', '2026-11-19', '10:00:00', 30, 'Fasting blood glucose check, BP monitoring, and foot exam.', 14.427804, 121.050312, '111, Ponsones Compound, Cupang, Muntinlupa City (Near Iglesia ni Cristo Cupang)', 'booking', 1, '2026-11-18 07:00:00+00', '2026-11-19 01:40:00+00', '2026-11-19 01:55:00+00', '2026-11-18 07:00:00+00'),
  ('33333333-3333-4333-8333-000000000032'::uuid, '111e03fd-7b4c-40c7-8c27-950edbb16a3f', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Wound Care', 'Completed', '2026-11-20', '14:00:00', 60, 'Forearm laceration suture check and sterile gauze re-dressing.', 14.427802, 121.050178, '129, M. L. Quezon Street, Mullet Compound, Cupang, Muntinlupa City', 'booking', 1, '2026-11-19 04:00:00+00', '2026-11-20 05:40:00+00', '2026-11-20 05:56:00+00', '2026-11-19 04:00:00+00'),
  ('33333333-3333-4333-8333-000000000033'::uuid, '22222222-2222-4222-8222-000000000009', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Vital Signs Monitoring', 'Completed', '2026-11-22', '09:30:00', 30, 'Weekly renal diet BP log and lower-limb edema assessment.', 14.4291, 121.0512, '54 Don Jesus Blvd, Cupang, Muntinlupa City', 'booking', 1, '2026-11-20 06:30:00+00', '2026-11-22 01:10:00+00', '2026-11-22 01:26:00+00', '2026-11-20 06:30:00+00'),
  ('33333333-3333-4333-8333-000000000034'::uuid, '86a9fa82-9462-41e2-b04c-501c927d6fab', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Physical Therapy', 'Completed', '2026-11-23', '11:00:00', 60, 'Knee strengthening and mobility range check in Barangay Sucat.', 14.399956, 121.040558, '#66, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-11-21 08:00:00+00', '2026-11-23 02:35:00+00', '2026-11-23 02:56:00+00', '2026-11-21 08:00:00+00'),
  -- Existing Provider kaylle pabilar (5957f9f3) completed visits
  ('33333333-3333-4333-8333-000000000035'::uuid, '8b1e338d-dd1f-4992-92e9-b3eb911d6004', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Vital Signs Monitoring', 'Completed', '2026-11-24', '10:00:00', 30, 'Respiratory check, pulse oximetry, and inhaler technique review.', 14.385237, 121.046323, '#24 St. Bernadette Street, JPA Subdivision, Tunasan, Muntinlupa City', 'booking', 1, '2026-11-23 07:00:00+00', '2026-11-24 01:35:00+00', '2026-11-24 01:55:00+00', '2026-11-23 07:00:00+00'),
  ('33333333-3333-4333-8333-000000000036'::uuid, '0eaaaab3-eac3-4555-979c-c4429a56903a', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Physical Therapy', 'Completed', '2026-11-25', '13:30:00', 60, 'Lower back ergonomic stretch routine and heat pack guidance.', 14.408465, 121.039790, '8, Holiday Hills, Southdrive St, Putatan, Muntinlupa City', 'booking', 1, '2026-11-23 08:15:00+00', '2026-11-25 05:05:00+00', '2026-11-25 05:27:00+00', '2026-11-23 08:15:00+00'),
  ('33333333-3333-4333-8333-000000000037'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000002', 'General Consultation', 'Completed', '2026-11-21', '15:00:00', 30, 'Quarterly diabetes management review and HbA1c lab interpretation.', 14.427804, 121.050312, '111, Ponsones Compound, Cupang, Muntinlupa City', 'booking', 1, '2026-11-19 06:00:00+00', '2026-11-21 06:35:00+00', '2026-11-21 06:56:00+00', '2026-11-19 06:00:00+00'),

  -- TODAY (2026-11-27) & UPCOMING ACTIVE VISITS (Ready for live demo actions!)
  -- Provider John Lawrence Soriano (9edbe187): 1 Accepted today, 1 Pending today, 1 Pending tomorrow, 1 Accepted Nov 29
  ('33333333-3333-4333-8333-000000000038'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Wound Care', 'Accepted', '2026-11-27', '10:00:00', 60, 'Scheduled sterile wound dressing change and glucose check. Gate landmark: Iglesia ni Cristo Cupang.', 14.427804, 121.050312, '111, Ponsones Compound, Cupang, Muntinlupa City (Gate/Notes: Iglesia ni Cristo Cupang)', 'booking', 1, '2026-11-26 02:30:00+00', NULL, NULL, '2026-11-26 02:30:00+00'),
  ('33333333-3333-4333-8333-000000000039'::uuid, '22222222-2222-4222-8222-000000000001', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Vital Signs Monitoring', 'Pending', '2026-11-27', '14:00:00', 30, 'Afternoon BP & pulse check for Lola Remedios; daughter Maricel will be at home.', 14.4241, 121.0389, 'Blk 4 Lot 12 Acacia Lane, Alabang Hills Village, Alabang, Muntinlupa City', 'booking', 1, '2026-11-26 09:00:00+00', NULL, NULL, '2026-11-26 09:00:00+00'),
  ('33333333-3333-4333-8333-000000000040'::uuid, '8b1e338d-dd1f-4992-92e9-b3eb911d6004', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Post-Surgery Recovery', 'Pending', '2026-11-28', '09:30:00', 60, 'Follow-up respiratory wellness check and wheelchair transfer assistance.', 14.385237, 121.046323, '#24 St. Bernadette Street, JPA Subdivision, Tunasan, Muntinlupa City (Leaf Residence)', 'booking', 1, '2026-11-26 11:15:00+00', NULL, NULL, '2026-11-26 11:15:00+00'),
  ('33333333-3333-4333-8333-000000000041'::uuid, '0eaaaab3-eac3-4555-979c-c4429a56903a', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Elderly Care', 'Accepted', '2026-11-29', '11:00:00', 60, 'Home mobility check and vitals baseline near Alphamart, Holiday Hills.', 14.408465, 121.039790, '8, Holiday Hills, Southdrive St, Putatan, Muntinlupa City (Near Alphamart)', 'booking', 1, '2026-11-26 12:00:00+00', NULL, NULL, '2026-11-26 12:00:00+00'),

  -- Provider kaylle pabilar (5957f9f3): 1 Accepted today, 1 Pending today, 1 Accepted tomorrow
  ('33333333-3333-4333-8333-000000000042'::uuid, '111e03fd-7b4c-40c7-8c27-950edbb16a3f', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Vital Signs Monitoring', 'Accepted', '2026-11-27', '11:00:00', 30, 'Routine morning vitals and allergy symptom follow-up.', 14.427802, 121.050178, '129, M. L. Quezon Street, Mullet Compound, Cupang, Muntinlupa City', 'booking', 1, '2026-11-26 04:00:00+00', NULL, NULL, '2026-11-26 04:00:00+00'),
  ('33333333-3333-4333-8333-000000000043'::uuid, '22222222-2222-4222-8222-000000000010', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Post-Surgery Recovery', 'Pending', '2026-11-27', '15:00:00', 60, 'Post-CABG chest incision check and blood pressure log review.', 14.4178, 121.0436, '102 Tierra Nueva Village, Alabang, Muntinlupa City', 'booking', 1, '2026-11-26 10:30:00+00', NULL, NULL, '2026-11-26 10:30:00+00'),
  ('33333333-3333-4333-8333-000000000044'::uuid, '86a9fa82-9462-41e2-b04c-501c927d6fab', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Elderly Care', 'Accepted', '2026-11-28', '10:00:00', 60, 'Home wellness consultation and blood pressure medication check.', 14.399956, 121.040558, '#66, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-11-26 13:10:00+00', NULL, NULL, '2026-11-26 13:10:00+00'),

  -- Additional upcoming visits for Patient John Lawrence (psychosis0327) & Community Providers
  ('33333333-3333-4333-8333-000000000045'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000001', 'Vital Signs Monitoring', 'Pending', '2026-11-29', '14:00:00', 30, 'Weekend blood sugar and blood pressure follow-up check.', 14.427804, 121.050312, '111, Ponsones Compound, Cupang, Muntinlupa City', 'booking', 1, '2026-11-26 15:00:00+00', NULL, NULL, '2026-11-26 15:00:00+00'),
  ('33333333-3333-4333-8333-000000000046'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', 'Stroke Rehab', 'Accepted', '2026-11-27', '10:30:00', 60, 'Weekly assisted walking and upper-limb therapy session.', 14.4198, 121.0235, '18 Narra Street, Ayala Alabang Village, Ayala Alabang, Muntinlupa City', 'booking', 1, '2026-11-25 09:00:00+00', NULL, NULL, '2026-11-25 09:00:00+00'),
  ('33333333-3333-4333-8333-000000000047'::uuid, '22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000005', 'Physical Therapy', 'Accepted', '2026-11-28', '13:30:00', 60, 'Week 6 post-knee replacement stair climbing and gait training.', 14.3974, 121.0462, 'Blk 9 Lot 5 Soldiers Hills Village, Putatan, Muntinlupa City', 'booking', 1, '2026-11-26 06:00:00+00', NULL, NULL, '2026-11-26 06:00:00+00'),
  ('33333333-3333-4333-8333-000000000048'::uuid, '22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', 'Dementia Care', 'Pending', '2026-11-29', '09:30:00', 60, 'Morning memory-care activity session and BP monitoring.', 14.4461, 121.0472, '15 Purok 4, Barangay Sucat, Muntinlupa City', 'booking', 1, '2026-11-26 16:20:00+00', NULL, NULL, '2026-11-26 16:20:00+00')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 5. CONSENT ACCESS (RA 10173 Granular Expiring Grants)
-- ============================================================================
INSERT INTO public.consent_access (patient_id, provider_id, is_enabled, permissions, expires_at, last_access, created_at)
VALUES
  -- Existing patient John Lawrence (psychosis0327): active full, active partial (30d), active history-only, and 1 paused
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '2 hours', now() - interval '9 days'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000002', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '30 days', now() - interval '5 days',  now() - interval '8 days'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000001', true,  '{"medical_history": true, "visit_notes": false, "documents": false}'::jsonb, now() + interval '90 days', NULL,                       now() - interval '1 day'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000004', false, '{"medical_history": false, "visit_notes": false, "documents": false}'::jsonb,now() + interval '30 days', now() - interval '14 days', now() - interval '20 days'),
  -- Other existing patients ↔ existing providers
  ('111e03fd-7b4c-40c7-8c27-950edbb16a3f', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '6 days',  now() - interval '8 days'),
  ('111e03fd-7b4c-40c7-8c27-950edbb16a3f', '5957f9f3-1cca-45b4-9332-2a4970b555d6', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', now() - interval '1 day',   now() - interval '2 days'),
  ('86a9fa82-9462-41e2-b04c-501c927d6fab', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', now() - interval '4 days',  now() - interval '6 days'),
  ('86a9fa82-9462-41e2-b04c-501c927d6fab', '5957f9f3-1cca-45b4-9332-2a4970b555d6', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', NULL,                       now() - interval '1 day'),
  ('8b1e338d-dd1f-4992-92e9-b3eb911d6004', '5957f9f3-1cca-45b4-9332-2a4970b555d6', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '3 days',  now() - interval '4 days'),
  ('8b1e338d-dd1f-4992-92e9-b3eb911d6004', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', NULL,                       now() - interval '1 day'),
  ('0eaaaab3-eac3-4555-979c-c4429a56903a', '5957f9f3-1cca-45b4-9332-2a4970b555d6', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', now() - interval '2 days',  now() - interval '4 days'),
  ('0eaaaab3-eac3-4555-979c-c4429a56903a', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', NULL,                       now() - interval '1 day'),
  -- Community patients ↔ providers
  ('22222222-2222-4222-8222-000000000001', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', NULL,                       now() - interval '1 day'),
  ('22222222-2222-4222-8222-000000000009', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '5 days',  now() - interval '7 days'),
  ('22222222-2222-4222-8222-000000000010', '5957f9f3-1cca-45b4-9332-2a4970b555d6', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', NULL,                       now() - interval '1 day'),
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '180 days',now() - interval '20 days', '2026-06-20 02:00:00+00'),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', true,  '{"medical_history": true, "visit_notes": true, "documents": false}'::jsonb,  now() + interval '90 days', now() - interval '2 days',  '2026-08-04 02:00:00+00'),
  ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000005', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '5 days',  '2026-09-28 06:00:00+00'),
  ('22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', true,  '{"medical_history": true, "visit_notes": true, "documents": true}'::jsonb,   now() + interval '90 days', now() - interval '3 days',  '2026-10-07 03:30:00+00')
ON CONFLICT (patient_id, provider_id) DO UPDATE SET
  is_enabled = EXCLUDED.is_enabled,
  permissions = EXCLUDED.permissions,
  expires_at = EXCLUDED.expires_at,
  last_access = COALESCE(EXCLUDED.last_access, public.consent_access.last_access);

-- Document / Visit Note Access Audit Trail (RA 10173 Transparency Log)
INSERT INTO public.document_access_events (id, patient_id, provider_id, provider_name, document_title, category, accessed_at)
VALUES
  ('44444444-4444-4444-8444-000000000001'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'John Lawrence Soriano', 'Pre-visit Vital Signs & Wound History', 'visit_notes', now() - interval '2 hours'),
  ('44444444-4444-4444-8444-000000000002'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000002', 'Dr. Rafael Villanueva, MD', 'HbA1c Follow-Up Consultation Note', 'visit_notes', now() - interval '5 days'),
  ('44444444-4444-4444-8444-000000000003'::uuid, '111e03fd-7b4c-40c7-8c27-950edbb16a3f', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'John Lawrence Soriano', 'Suture Care Progress Note', 'visit_notes', now() - interval '6 days'),
  ('44444444-4444-4444-8444-000000000004'::uuid, '8b1e338d-dd1f-4992-92e9-b3eb911d6004', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'kaylle pabilar', 'Respiratory & Pulse Oximetry Summary', 'visit_notes', now() - interval '3 days')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 6. VISIT NOTES (14 Clinical Notes with Vitals, Pain Scale, and Services Rendered)
-- ============================================================================
INSERT INTO public.visit_notes (
  id, patient_id, provider_id, vitals_bp, vitals_temp, vitals_hr, vitals_rr, vitals_spo2,
  pain_scale, services_rendered, notes, created_at
)
VALUES
  ('55555555-5555-4555-8555-000000000001'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '126/80', '36.6', '74', '16', '99', 1, 'Vital Signs Monitoring', 'Fasting capillary blood glucose 118 mg/dL. Patient tolerating Metformin 500mg BID well with no dizziness. Feet intact with normal pulses. Scheduled wound care follow-up next week.', '2026-11-19 02:45:00+00'),
  ('55555555-5555-4555-8555-000000000002'::uuid, 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000002', '124/78', '36.5', '72', '16', '99', 0, 'Routine Checkup', 'Reviewed recent HbA1c (6.7%) and daily BP log. Well-controlled on current regimen. Encouraged 20-minute daily walking and continued low-sodium diet.', '2026-11-21 07:35:00+00'),
  ('55555555-5555-4555-8555-000000000003'::uuid, '111e03fd-7b4c-40c7-8c27-950edbb16a3f', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '118/76', '36.7', '70', '16', '99', 2, 'Wound Care', 'Cleaned right forearm suture site with sterile normal saline. Edges well-approximated with no erythema, warmth, or purulent discharge. Applied fresh sterile non-adherent gauze.', '2026-11-20 06:50:00+00'),
  ('55555555-5555-4555-8555-000000000004'::uuid, '22222222-2222-4222-8222-000000000009', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '134/84', '36.4', '76', '18', '98', 1, 'Vital Signs Monitoring', 'Mild +1 bilateral ankle edema, improved from last week. Daughter Carla tracking daily fluid limit accurately. Advised keeping legs elevated during afternoon rest.', '2026-11-22 02:15:00+00'),
  ('55555555-5555-4555-8555-000000000005'::uuid, '86a9fa82-9462-41e2-b04c-501c927d6fab', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '128/82', '36.6', '75', '17', '99', 2, 'Physical Therapy', 'Completed straight-leg raises, mini-squats, and hamstring flexibility exercises. Right knee ROM improved to 125 degrees with minimal stiffness.', '2026-11-23 03:55:00+00'),
  ('55555555-5555-4555-8555-000000000006'::uuid, '8b1e338d-dd1f-4992-92e9-b3eb911d6004', '5957f9f3-1cca-45b4-9332-2a4970b555d6', '116/74', '36.6', '80', '18', '97', 1, 'Vital Signs Monitoring', 'Lungs clear bilaterally on auscultation, no wheezing at rest. Verified proper spacer technique for controller inhaler. Oxygen concentrator kept on standby only.', '2026-11-24 02:30:00+00'),
  ('55555555-5555-4555-8555-000000000007'::uuid, '0eaaaab3-eac3-4555-979c-c4429a56903a', '5957f9f3-1cca-45b4-9332-2a4970b555d6', '120/78', '36.5', '72', '16', '99', 3, 'Physical Therapy', 'Guided gentle lumbar flexion/extension stretches and desk ergonomics adjustments. Pain reduced from 5/10 to 3/10 post-session.', '2026-11-25 06:30:00+00'),
  ('55555555-5555-4555-8555-000000000008'::uuid, '22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', '132/82', '36.5', '74', '17', '98', 2, 'Vital Signs Monitoring', 'BP steady on Losartan/Amlodipine. Lola Remedios alert, cheerful, and eating well. Reminded caregiver Maricel to monitor evening readings.', '2026-09-22 02:05:00+00'),
  ('55555555-5555-4555-8555-000000000009'::uuid, '22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', '130/78', '36.4', '68', '16', '98', 1, 'Physical Therapy', 'Lolo Ernesto stood independently with quad cane for 45 seconds and completed 20 assisted steps across living room. Family coached on safe pivot transfers.', '2026-08-25 02:30:00+00'),
  ('55555555-5555-4555-8555-000000000010'::uuid, '22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', '128/80', '36.6', '78', '17', '99', 0, 'Wound Care', 'Right plantar ulcer completely closed and dry. Educated patient and daughter on daily mirror foot checks and cushioned footwear.', '2026-10-27 06:30:00+00'),
  ('55555555-5555-4555-8555-000000000011'::uuid, '22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000001', '114/72', '36.7', '76', '16', '99', 2, 'Wound Care', 'Post-C-section Pfannenstiel incision clean, dry, and intact. Replaced waterproof dressing; advised avoiding heavy lifting for 4 more weeks.', '2026-11-14 02:55:00+00'),
  ('55555555-5555-4555-8555-000000000012'::uuid, '22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000003', '126/80', '36.6', '72', '16', '99', 3, 'Physical Therapy', 'Post-TKR knee flexion reached 105 degrees today; zero swelling increase after 15 min cryotherapy. Cleared for supervised step-up practice.', '2026-10-21 02:30:00+00'),
  ('55555555-5555-4555-8555-000000000013'::uuid, '22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', '130/80', '36.5', '70', '16', '98', 0, 'Routine Checkup', 'Patient calm and engaged during photo-reminiscence routine. Updated daily visual calendar with daughter Grace to reduce late-afternoon sundowning.', '2026-10-26 02:55:00+00'),
  ('55555555-5555-4555-8555-000000000014'::uuid, '22222222-2222-4222-8222-000000000010', '11111111-1111-4111-8111-000000000002', '122/76', '36.5', '66', '16', '99', 1, 'Routine Checkup', 'Post-CABG sternal incision healing cleanly without tenderness or drainage. Cardiac rate regular at 66 bpm on Metoprolol. Reinforced sternal precautions.', '2026-11-16 02:30:00+00')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 7. PROVIDER REVIEWS (20 realistic reviews tied 1-to-1 to Completed requests)
-- ============================================================================
INSERT INTO public.provider_reviews (patient_id, provider_id, request_id, rating, review_text, created_at)
VALUES
  -- Reviews for Existing Provider: John Lawrence Soriano (9edbe187) -> 4.8 avg
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '33333333-3333-4333-8333-000000000031', 5, 'Dumating on time sa Cupang at napakalinaw magpaliwanag ng blood sugar readings. Sobrang maalaga at magaan ang kamay!', '2026-11-19 04:00:00+00'),
  ('111e03fd-7b4c-40c7-8c27-950edbb16a3f', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '33333333-3333-4333-8333-000000000032', 5, 'Very gentle during my wound dressing change and brought complete sterile supplies. Loved tracking his arrival live on the map.', '2026-11-20 08:15:00+00'),
  ('22222222-2222-4222-8222-000000000009', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '33333333-3333-4333-8333-000000000033', 5, 'Napakabait po kay Nanay Lourdes. Binigyan din kami ng clear notes para sa BP log niya.', '2026-11-22 04:30:00+00'),
  ('86a9fa82-9462-41e2-b04c-501c927d6fab', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', '33333333-3333-4333-8333-000000000034', 4, 'Patient and thorough knee rehab session in Sucat. Slight traffic delay on Service Road, which he updated us about right away in chat.', '2026-11-23 06:00:00+00'),

  -- Reviews for Existing Provider: kaylle pabilar (5957f9f3) -> 5.0 avg
  ('8b1e338d-dd1f-4992-92e9-b3eb911d6004', '5957f9f3-1cca-45b4-9332-2a4970b555d6', '33333333-3333-4333-8333-000000000035', 5, 'Very attentive and respectful of our wheelchair and oxygen setup in Tunasan. Checked my SpO2 carefully and answered every question.', '2026-11-24 04:15:00+00'),
  ('0eaaaab3-eac3-4555-979c-c4429a56903a', '5957f9f3-1cca-45b4-9332-2a4970b555d6', '33333333-3333-4333-8333-000000000036', 5, 'Super helpful home session for my lower back strain. Clear step-by-step stretches I can safely do every morning.', '2026-11-25 08:00:00+00'),

  -- Reviews for Nurse Clarissa Mendoza, RN (0001) -> 4.8 avg
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', '33333333-3333-4333-8333-000000000001', 5, 'Nurse Clarissa is wonderful with Lola Remedios. Always calm, punctual, and explains every reading in Tagalog.', '2026-06-22 04:00:00+00'),
  ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', '33333333-3333-4333-8333-000000000006', 5, 'Sobrang linis at maingat mag-dressing ng diabetic foot wound. Malaking tulong na hindi na namin kailangang bumiyahe sa clinic.', '2026-07-26 07:00:00+00'),
  ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000001', '33333333-3333-4333-8333-000000000009', 4, 'Very knowledgeable and reassuring during Tatay''s oxygen check in Buli.', '2026-08-14 04:30:00+00'),
  ('22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000001', '33333333-3333-4333-8333-000000000029', 5, 'Lifesaver after my C-section! Painless dressing change right at home in Poblacion.', '2026-11-14 05:10:00+00'),

  -- Reviews for Dr. Rafael Villanueva, MD (0002) -> 5.0 avg
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000002', '33333333-3333-4333-8333-000000000004', 5, 'Dr. Villanueva took his time reviewing Dad''s hospital discharge summary and coordinated everything with our family.', '2026-07-11 03:30:00+00'),
  ('22222222-2222-4222-8222-000000000010', '11111111-1111-4111-8111-000000000002', '33333333-3333-4333-8333-000000000030', 5, 'Thorough post-bypass house call in Alabang. Gave us immense peace of mind.', '2026-11-16 04:00:00+00'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000002', '33333333-3333-4333-8333-000000000037', 5, 'Clear, practical advice on managing diabetes without feeling rushed. Highly recommended.', '2026-11-21 09:00:00+00'),

  -- Reviews for Marisol Bautista, PTRP (0003) -> 4.7 avg
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000003', '33333333-3333-4333-8333-000000000008', 5, 'Encouraging and patient with Lolo Ernesto. We already see real progress in his balance.', '2026-08-06 04:00:00+00'),
  ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000003', '33333333-3333-4333-8333-000000000023', 5, 'Helped me hit 105 degrees knee bend safely after surgery. Always arrives prepared.', '2026-10-21 04:30:00+00'),
  ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000003', '33333333-3333-4333-8333-000000000014', 4, 'Great pre-surgery exercises and clear instructions for home practice.', '2026-09-12 04:00:00+00'),

  -- Reviews for Nurse Amina Pangilinan, RN (0004) -> 5.0 avg
  ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000004', '33333333-3333-4333-8333-000000000010', 5, 'Napakagaan ng kamay ni Nurse Amina at laging nagpapaalala ng tamang pag-aalaga sa sugat.', '2026-08-24 08:00:00+00'),
  ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000004', '33333333-3333-4333-8333-000000000012', 5, 'Very compassionate bedside care for our father in Buli. Taught us breathing drills we use daily.', '2026-08-28 05:00:00+00'),

  -- Reviews for Jerome Dalisay, PTRP (0005) -> 4.5 avg
  ('22222222-2222-4222-8222-000000000008', '11111111-1111-4111-8111-000000000005', '33333333-3333-4333-8333-000000000022', 5, 'My lower back pain dropped noticeably after two sessions. Super professional!', '2026-10-16 08:00:00+00'),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000005', '33333333-3333-4333-8333-000000000015', 4, 'Structured gait training and helpful tips for arranging furniture safely.', '2026-09-18 03:30:00+00'),

  -- Reviews for Nurse Elena Navarro, RN (0006) -> 5.0 avg
  ('22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000006', '33333333-3333-4333-8333-000000000021', 5, 'Nurse Elena has extraordinary patience with Mama Natividad. Our afternoons are much calmer now.', '2026-10-09 04:30:00+00'),
  ('22222222-2222-4222-8222-000000000009', '11111111-1111-4111-8111-000000000006', '33333333-3333-4333-8333-000000000024', 5, 'Detailed vitals check and practical hydration tips for Mom''s kidney care.', '2026-10-29 05:15:00+00')
ON CONFLICT (request_id) DO NOTHING;

-- Sync provider ratings from actual reviews (automatically fires compute_provider_trust_score -> trust_score = 100!)
UPDATE public.providers p
SET rating = sub.avg_rating
FROM (
  SELECT provider_id, ROUND(AVG(rating)::numeric, 1) AS avg_rating
  FROM public.provider_reviews
  GROUP BY provider_id
) sub
WHERE p.user_id = sub.provider_id;

-- ============================================================================
-- 8. RECENT CALLS & CHAT MESSAGES (< 24 hours old due to RA 10173 24h chat retention!)
--    Delete any previously seeded demo messages/calls before inserting fresh timestamps
--    so re-running the script always keeps chat threads fresh within the 24-hour window.
-- ============================================================================
DELETE FROM public.messages
WHERE content IN (
  'Good morning! Just confirming our 10:00 AM wound care visit today in Cupang. Still good on your end?',
  'Good morning po! Yes, ready na po kami here at 111 Ponsones Compound, near Iglesia ni Cristo Cupang.',
  'Great! I have sterile saline, non-adherent gauze, and my glucometer packed. I will tap Start Travel once I head out so you can track my ETA live.',
  'Salamat po! Let me know if you need gate directions when you get near M. L. Quezon St.',
  'Hi Nurse Clarissa, I booked a Vital Signs Monitoring slot for Sunday afternoon. Looking forward to it!',
  'Hello John! Received your request for Sunday 2:00 PM in Cupang — I will confirm your slot shortly.',
  'Good morning rence! Confirming your 11:00 AM Vital Signs Monitoring home visit today.',
  'Morning po! Ready here at Mullet Compound, Cupang. See you at 11!',
  'Hi John Lawrence, I submitted a request for tomorrow morning in Tunasan. Note that I use a wheelchair and keep my oxygen concentrator in the living room.',
  'Hello po, this is Maricel (Lola Remedios''s daughter). Hoping you can take our 2:00 PM BP check in Alabang Hills today!'
) OR call_id IN (
  '66666666-6666-4666-8666-000000000001'::uuid,
  '66666666-6666-4666-8666-000000000002'::uuid
);

INSERT INTO public.calls (id, caller_id, callee_id, call_type, status, ringing_at, answered_at, ended_at, duration_seconds, end_reason, seen_at, created_at)
VALUES
  ('66666666-6666-4666-8666-000000000001'::uuid, '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', 'video', 'ended', now() - interval '3 hours 10 minutes', now() - interval '3 hours 9 minutes 45 seconds', now() - interval '3 hours 3 minutes 15 seconds', 390, 'completed', now() - interval '3 hours', now() - interval '3 hours 10 minutes'),
  ('66666666-6666-4666-8666-000000000002'::uuid, '5957f9f3-1cca-45b4-9332-2a4970b555d6', '111e03fd-7b4c-40c7-8c27-950edbb16a3f', 'audio', 'ended', now() - interval '2 hours 20 minutes', now() - interval '2 hours 19 minutes 50 seconds', now() - interval '2 hours 16 minutes 20 seconds', 210, 'completed', now() - interval '2 hours 15 minutes', now() - interval '2 hours 20 minutes')
ON CONFLICT (id) DO UPDATE SET
  ringing_at = EXCLUDED.ringing_at,
  answered_at = EXCLUDED.answered_at,
  ended_at = EXCLUDED.ended_at,
  seen_at = EXCLUDED.seen_at,
  created_at = EXCLUDED.created_at;

INSERT INTO public.messages (sender_id, receiver_id, content, is_read, message_type, call_id, created_at)
VALUES
  -- Thread 1: Provider John Lawrence Soriano <-> Patient John Lawrence (psychosis0327)
  ('9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', 'Good morning! Just confirming our 10:00 AM wound care visit today in Cupang. Still good on your end?', true, 'text', NULL, now() - interval '3 hours 30 minutes'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Good morning po! Yes, ready na po kami here at 111 Ponsones Compound, near Iglesia ni Cristo Cupang.', true, 'text', NULL, now() - interval '3 hours 20 minutes'),
  ('9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', 'Video teleconsultation (6m 30s)', true, 'call', '66666666-6666-4666-8666-000000000001'::uuid, now() - interval '3 hours 3 minutes'),
  ('9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', 'Great! I have sterile saline, non-adherent gauze, and my glucometer packed. I will tap Start Travel once I head out so you can track my ETA live.', false, 'text', NULL, now() - interval '45 minutes'),
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Salamat po! Let me know if you need gate directions when you get near M. L. Quezon St.', false, 'text', NULL, now() - interval '25 minutes'),

  -- Thread 2: Patient John Lawrence <-> Nurse Clarissa Mendoza
  ('c0ea5a18-78f0-4d97-9902-32d39cd6c456', '11111111-1111-4111-8111-000000000001', 'Hi Nurse Clarissa, I booked a Vital Signs Monitoring slot for Sunday afternoon. Looking forward to it!', true, 'text', NULL, now() - interval '2 hours 5 minutes'),
  ('11111111-1111-4111-8111-000000000001', 'c0ea5a18-78f0-4d97-9902-32d39cd6c456', 'Hello John! Received your request for Sunday 2:00 PM in Cupang — I will confirm your slot shortly.', false, 'text', NULL, now() - interval '1 hour 10 minutes'),

  -- Thread 3: Provider kaylle pabilar <-> Patient rence soriano (siege0327)
  ('5957f9f3-1cca-45b4-9332-2a4970b555d6', '111e03fd-7b4c-40c7-8c27-950edbb16a3f', 'Voice teleconsultation (3m 30s)', true, 'call', '66666666-6666-4666-8666-000000000002'::uuid, now() - interval '2 hours 16 minutes'),
  ('5957f9f3-1cca-45b4-9332-2a4970b555d6', '111e03fd-7b4c-40c7-8c27-950edbb16a3f', 'Good morning rence! Confirming your 11:00 AM Vital Signs Monitoring home visit today.', true, 'text', NULL, now() - interval '1 hour 40 minutes'),
  ('111e03fd-7b4c-40c7-8c27-950edbb16a3f', '5957f9f3-1cca-45b4-9332-2a4970b555d6', 'Morning po! Ready here at Mullet Compound, Cupang. See you at 11!', false, 'text', NULL, now() - interval '50 minutes'),

  -- Thread 4: Patient Raily (mkxgamer193) -> Provider John Lawrence Soriano
  ('8b1e338d-dd1f-4992-92e9-b3eb911d6004', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Hi John Lawrence, I submitted a request for tomorrow morning in Tunasan. Note that I use a wheelchair and keep my oxygen concentrator in the living room.', false, 'text', NULL, now() - interval '1 hour 15 minutes'),

  -- Thread 5: Lola Remedios Santos -> Provider John Lawrence Soriano
  ('22222222-2222-4222-8222-000000000001', '9edbe187-8c04-4e3c-a07e-cfe68431b31c', 'Hello po, this is Maricel (Lola Remedios''s daughter). Hoping you can take our 2:00 PM BP check in Alabang Hills today!', false, 'text', NULL, now() - interval '35 minutes');

-- ============================================================================
-- 9. ANNOUNCEMENTS & CAROUSEL EVENTS (All independent MuntiCares items, no fabricated LGU claims)
-- ============================================================================
INSERT INTO public.announcements (id, title, message, target_audience, created_by, created_at)
VALUES
  ('77777777-7777-4777-8777-000000000001'::uuid,
    'Weekend Blood Pressure & Glucose Home Checkup Drive',
    E'[MC_EVENT:{"tag":"Senior Care & Wellness","image":"/images/carousel/home-care.jpg","link":"/patient/providers","date":"2026-11-29"}]\nBook a 30-minute Vital Signs Monitoring visit across all 9 Muntinlupa barangays with our verified home-care nurses this weekend.',
    'all', '8a1b0477-3ab9-4842-b56d-32f9231ebe16', now() - interval '1 day'),
  ('77777777-7777-4777-8777-000000000002'::uuid,
    'Review Your Health Record Consent Settings Before Visits',
    E'[MC_EVENT:{"tag":"Health Advisory","image":"/images/carousel/mobile-clinic.jpg","link":"/patient/consent","date":"2026-11-27"}]\nUnder RA 10173 deny-by-default privacy controls, you choose which verified providers can view your medical history, documents, or visit notes—and when access expires.',
    'patients', '8a1b0477-3ab9-4842-b56d-32f9231ebe16', now() - interval '2 days'),
  ('77777777-7777-4777-8777-000000000003'::uuid,
    'Post-Visit Clinical Notes & Vital Signs Checklist',
    E'[MC_EVENT:{"tag":"Provider Update","image":"/images/carousel/provider-digital-records.jpg","link":"/provider/schedule","date":"2026-11-27"}]\nRemember to log blood pressure, SpO2, heart rate, temperature, and pain scale in Visit Notes after completing each visit when patient consent is enabled.',
    'providers', '8a1b0477-3ab9-4842-b56d-32f9231ebe16', now() - interval '2 days'),
  ('77777777-7777-4777-8777-000000000004'::uuid,
    'Home-Care Service Hours & Non-Emergency Reminder',
    'MuntiCares home visits are available daily from 9:00 AM to 5:00 PM in 30-minute and 60-minute slots across Alabang, Ayala Alabang, Bayanan, Buli, Cupang, Poblacion, Putatan, Sucat, and Tunasan. MuntiCares coordinates non-emergency home care only—for life-threatening emergencies, please call 911 or proceed to the nearest hospital ER immediately.',
    'all', '8a1b0477-3ab9-4842-b56d-32f9231ebe16', now() - interval '3 days'),
  ('77777777-7777-4777-8777-000000000005'::uuid,
    'Live Visit Tracking & Automatic GPS Cleanup',
    'When you tap "Start Travel (On The Way)", keep your browser tab open so patients can track your live route and estimated arrival time. GPS location coordinates are automatically deleted as soon as the visit is marked Completed.',
    'providers', '8a1b0477-3ab9-4842-b56d-32f9231ebe16', now() - interval '4 days')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  message = EXCLUDED.message,
  target_audience = EXCLUDED.target_audience,
  created_at = EXCLUDED.created_at;

COMMIT;

-- Verification summary
SELECT
  (SELECT count(*)::int FROM public.users WHERE role = 'patient') AS total_patients,
  (SELECT count(*)::int FROM public.users WHERE role = 'provider') AS total_providers,
  (SELECT count(*)::int FROM public.providers WHERE is_approved = true) AS approved_providers,
  (SELECT count(*)::int FROM public.providers WHERE is_profile_complete = true AND is_approved = false) AS pending_approvals,
  (SELECT count(*)::int FROM public.requests) AS total_requests,
  (SELECT count(*)::int FROM public.requests WHERE status = 'Pending') AS pending_requests,
  (SELECT count(*)::int FROM public.requests WHERE status = 'Accepted') AS accepted_requests,
  (SELECT count(*)::int FROM public.requests WHERE status = 'Completed') AS completed_requests,
  (SELECT count(*)::int FROM public.medical_histories) AS medical_histories,
  (SELECT count(*)::int FROM public.consent_access) AS consent_records,
  (SELECT count(*)::int FROM public.document_access_events) AS audit_events,
  (SELECT count(*)::int FROM public.visit_notes) AS visit_notes,
  (SELECT count(*)::int FROM public.provider_reviews) AS provider_reviews,
  (SELECT count(*)::int FROM public.messages) AS messages,
  (SELECT count(*)::int FROM public.calls) AS calls,
  (SELECT count(*)::int FROM public.announcements) AS announcements;
