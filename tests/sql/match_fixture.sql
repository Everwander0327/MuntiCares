-- Isolated PostgreSQL fixture for on-demand auto-matching contract tests.
-- Mirrors live MuntiCares core tables and Supabase auth.uid() claim resolution.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;

CREATE SCHEMA IF NOT EXISTS auth;

-- Mirrors Supabase auth.uid(): reads request.jwt.claim.sub or request.jwt.claims->>'sub'.
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'),
      ''
    )
  )::uuid;
$$;

CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  full_name text NOT NULL DEFAULT 'Test User',
  email text,
  role text NOT NULL DEFAULT 'patient',
  is_banned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), public.is_admin() TO anon, authenticated, service_role;

CREATE TABLE public.providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  services text[] NOT NULL DEFAULT '{}',
  rating numeric NOT NULL DEFAULT 0.0,
  location text NOT NULL DEFAULT 'Muntinlupa City',
  created_at timestamptz NOT NULL DEFAULT now(),
  phone text,
  bio text,
  is_profile_complete boolean NOT NULL DEFAULT true,
  is_approved boolean NOT NULL DEFAULT false,
  professional_id_path text,
  trust_score smallint NOT NULL DEFAULT 0,
  professional_id_status text NOT NULL DEFAULT 'none',
  professional_id_paths text[] DEFAULT '{}',
  license_number text,
  license_expiry date,
  service_radius_km integer NOT NULL DEFAULT 10 CHECK (service_radius_km BETWEEN 1 AND 100),
  languages text[] DEFAULT '{}',
  base_lat double precision,
  base_lng double precision
);

CREATE TABLE public.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service text NOT NULL,
  date date NOT NULL,
  time time NOT NULL,
  status text NOT NULL DEFAULT 'Pending',
  notes text,
  dest_lat double precision,
  dest_lng double precision,
  dest_address text,
  dest_source text,
  dest_version integer DEFAULT 1,
  dest_updated_at timestamptz,
  route_started_at timestamptz,
  arrived_at timestamptz,
  arrival_lat double precision,
  arrival_lng double precision,
  arrival_distance_m double precision,
  arrival_verified boolean DEFAULT false,
  arrival_accuracy_m double precision,
  arrival_override_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.consent_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  is_enabled boolean NOT NULL DEFAULT false,
  permissions jsonb,
  expires_at timestamptz
);

CREATE TABLE public.web_push_subscriptions (
  endpoint text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  subscription jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.web_push_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_jobs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.providers, public.requests, public.consent_access TO authenticated;
GRANT SELECT ON public.users TO authenticated;
GRANT ALL ON public.web_push_subscriptions, public.web_push_jobs TO service_role;
