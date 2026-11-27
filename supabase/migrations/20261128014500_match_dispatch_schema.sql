-- ============================================================
-- Migration: On-demand auto-matching dispatch schema (Phase 1)
-- ============================================================
-- Adds a server-driven dispatch layer in front of public.requests
-- without modifying requests, its lifecycle triggers, or its
-- slot/pair exclusivity constraints.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Provider availability & working-hours columns
-- ------------------------------------------------------------
-- Existing columns reused as-is:
--   base_lat, base_lng, service_radius_km, rating, services,
--   is_approved, professional_id_status, license_expiry.
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz,
  ADD COLUMN IF NOT EXISTS working_hours jsonb NOT NULL
    DEFAULT '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb,
  ADD COLUMN IF NOT EXISTS consecutive_missed_offers integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_offlined_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_offline_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'providers_consecutive_missed_offers_check'
      AND conrelid = 'public.providers'::regclass
  ) THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_consecutive_missed_offers_check
      CHECK (consecutive_missed_offers >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'providers_auto_offline_reason_check'
      AND conrelid = 'public.providers'::regclass
  ) THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_auto_offline_reason_check
      CHECK (auto_offline_reason IS NULL OR auto_offline_reason IN ('inactivity', 'missed_offers'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'providers_working_hours_check'
      AND conrelid = 'public.providers'::regclass
  ) THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_working_hours_check
      CHECK (
        jsonb_typeof(working_hours) = 'object'
        AND working_hours ? 'days'
        AND working_hours ? 'start'
        AND working_hours ? 'end'
        AND jsonb_typeof(working_hours -> 'days') = 'array'
        AND jsonb_typeof(working_hours -> 'start') = 'string'
        AND jsonb_typeof(working_hours -> 'end') = 'string'
      );
  END IF;
END $$;

COMMENT ON COLUMN public.providers.is_online IS
  'Whether the provider is opted in to receive on-demand auto-match offers.';
COMMENT ON COLUMN public.providers.last_seen_at IS
  'Last active provider heartbeat or online toggle timestamp, used for inactivity auto-offline.';
COMMENT ON COLUMN public.providers.working_hours IS
  'Provider dispatch schedule as JSON: {"days":[1..6],"start":"HH:MM","end":"HH:MM"} (ISO day-of-week 1=Mon..6=Sat).';
COMMENT ON COLUMN public.providers.consecutive_missed_offers IS
  'Consecutive timed-out/missed match offers; resets on accept, decline, or going online.';
COMMENT ON COLUMN public.providers.auto_offlined_at IS
  'Timestamp of the last automatic offline transition (inactivity or missed offers).';
COMMENT ON COLUMN public.providers.auto_offline_reason IS
  'Reason for the last automatic offline transition: inactivity or missed_offers.';

CREATE INDEX IF NOT EXISTS providers_match_online_idx
  ON public.providers (is_online, is_approved, professional_id_status)
  WHERE is_online IS TRUE AND is_approved IS TRUE;

-- ------------------------------------------------------------
-- 2. Single-row dispatch & scoring configuration
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  -- Scoring weights (each normalized factor is in [0, 1]; weights must sum to 1.0)
  weight_proximity numeric(5,4) NOT NULL DEFAULT 0.3000,
  weight_continuity numeric(5,4) NOT NULL DEFAULT 0.2500,
  weight_rating numeric(5,4) NOT NULL DEFAULT 0.1500,
  weight_skill_match numeric(5,4) NOT NULL DEFAULT 0.1500,
  weight_acceptance_rate numeric(5,4) NOT NULL DEFAULT 0.1000,
  weight_workload_fairness numeric(5,4) NOT NULL DEFAULT 0.0500,
  -- Dispatch settings
  batch_size integer NOT NULL DEFAULT 1,
  offer_ttl_seconds integer NOT NULL DEFAULT 60,
  radius_expand_factor numeric(4,2) NOT NULL DEFAULT 1.50,
  max_radius_expansions integer NOT NULL DEFAULT 1,
  -- Online presence & auto-offline thresholds
  online_inactivity_minutes integer NOT NULL DEFAULT 120,
  max_consecutive_missed_offers integer NOT NULL DEFAULT 3,
  -- Bayesian prior for provider acceptance rate and workload window
  acceptance_prior_accepted numeric(6,2) NOT NULL DEFAULT 3.00,
  acceptance_prior_total numeric(6,2) NOT NULL DEFAULT 4.00,
  workload_window_days integer NOT NULL DEFAULT 7,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_config_weights_nonneg CHECK (
    weight_proximity >= 0
    AND weight_continuity >= 0
    AND weight_rating >= 0
    AND weight_skill_match >= 0
    AND weight_acceptance_rate >= 0
    AND weight_workload_fairness >= 0
  ),
  CONSTRAINT match_config_weights_sum CHECK (
    abs(
      (weight_proximity + weight_continuity + weight_rating
       + weight_skill_match + weight_acceptance_rate + weight_workload_fairness) - 1.0
    ) <= 0.001
  ),
  CONSTRAINT match_config_dispatch_bounds CHECK (
    batch_size BETWEEN 1 AND 10
    AND offer_ttl_seconds BETWEEN 15 AND 300
    AND radius_expand_factor >= 1.00 AND radius_expand_factor <= 5.00
    AND max_radius_expansions BETWEEN 0 AND 3
    AND online_inactivity_minutes BETWEEN 5 AND 1440
    AND max_consecutive_missed_offers BETWEEN 1 AND 20
    AND acceptance_prior_accepted >= 0
    AND acceptance_prior_total > 0
    AND acceptance_prior_accepted <= acceptance_prior_total
    AND workload_window_days BETWEEN 1 AND 90
  )
);

INSERT INTO public.match_config (id)
VALUES (true)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.match_config IS
  'Single-row configuration for on-demand auto-matching weights, offer TTL, batch size, radius widening, and auto-offline thresholds.';

-- ------------------------------------------------------------
-- 3. Patient auto-match requests (patient-only RLS)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service text NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
  visit_date date NOT NULL,
  visit_time time NOT NULL,
  notes text,
  dest_lat double precision NOT NULL CHECK (dest_lat BETWEEN -90 AND 90),
  dest_lng double precision NOT NULL CHECK (dest_lng BETWEEN -180 AND 180),
  dest_address text,
  approximate_area text NOT NULL DEFAULT 'Muntinlupa City',
  consent_accepted boolean NOT NULL DEFAULT true CHECK (consent_accepted IS TRUE),
  status text NOT NULL DEFAULT 'searching'
    CHECK (status IN ('searching', 'matched', 'expired', 'cancelled')),
  radius_multiplier numeric(4,2) NOT NULL DEFAULT 1.00
    CHECK (radius_multiplier >= 1.00 AND radius_multiplier <= 5.00),
  radius_expanded_count integer NOT NULL DEFAULT 0 CHECK (radius_expanded_count >= 0),
  dispatch_round integer NOT NULL DEFAULT 0 CHECK (dispatch_round >= 0),
  matched_provider_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  matched_request_id uuid REFERENCES public.requests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  matched_at timestamptz,
  cancelled_at timestamptz,
  expired_at timestamptz
);

COMMENT ON TABLE public.match_requests IS
  'On-demand caregiver search requests submitted by patients; providers cannot read this table directly.';

-- At most one active search per patient to prevent duplicate concurrent dispatches.
CREATE UNIQUE INDEX IF NOT EXISTS match_requests_one_searching_per_patient
  ON public.match_requests (patient_id)
  WHERE status = 'searching';

CREATE INDEX IF NOT EXISTS match_requests_patient_created_idx
  ON public.match_requests (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS match_requests_searching_idx
  ON public.match_requests (status, created_at)
  WHERE status = 'searching';

-- ------------------------------------------------------------
-- 4. Provider dispatch offers (denormalized privacy-safe fields)
-- ------------------------------------------------------------
-- Providers subscribe to Realtime on this table filtered by provider_id.
-- Only safe display fields (service, duration, date/time, approximate area,
-- distance_km) are stored here; full address, pin, notes, and patient identity
-- stay hidden in match_requests until acceptance creates a normal requests row.
CREATE TABLE IF NOT EXISTS public.match_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_request_id uuid NOT NULL REFERENCES public.match_requests(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'lost')),
  round_number integer NOT NULL DEFAULT 1 CHECK (round_number >= 1),
  rank_position integer NOT NULL DEFAULT 1 CHECK (rank_position >= 1),
  service text NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
  visit_date date NOT NULL,
  visit_time time NOT NULL,
  approximate_area text NOT NULL DEFAULT 'Muntinlupa City',
  distance_km numeric(6,2) NOT NULL CHECK (distance_km >= 0),
  score numeric(6,4) NOT NULL CHECK (score >= 0 AND score <= 1),
  score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_offers_unique_request_provider UNIQUE (match_request_id, provider_id)
);

COMMENT ON TABLE public.match_offers IS
  'Time-limited provider offers for on-demand auto-matching. Stores only privacy-safe preview fields.';

CREATE INDEX IF NOT EXISTS match_offers_provider_status_idx
  ON public.match_offers (provider_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS match_offers_pending_expiry_idx
  ON public.match_offers (expires_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS match_offers_request_status_idx
  ON public.match_offers (match_request_id, status);

-- ------------------------------------------------------------
-- 5. updated_at maintenance triggers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_match_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_match_config_updated_at ON public.match_config;
CREATE TRIGGER trg_match_config_updated_at
  BEFORE UPDATE ON public.match_config
  FOR EACH ROW EXECUTE FUNCTION public.set_match_updated_at();

DROP TRIGGER IF EXISTS trg_match_requests_updated_at ON public.match_requests;
CREATE TRIGGER trg_match_requests_updated_at
  BEFORE UPDATE ON public.match_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_match_updated_at();

DROP TRIGGER IF EXISTS trg_match_offers_updated_at ON public.match_offers;
CREATE TRIGGER trg_match_offers_updated_at
  BEFORE UPDATE ON public.match_offers
  FOR EACH ROW EXECUTE FUNCTION public.set_match_updated_at();

-- ------------------------------------------------------------
-- 6. Row-Level Security & least-privilege grants
-- ------------------------------------------------------------
-- All writes to match_requests and match_offers go strictly through
-- SECURITY DEFINER RPCs with explicit auth.uid() checks.
ALTER TABLE public.match_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_offers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.match_config, public.match_requests, public.match_offers
  FROM PUBLIC, anon, authenticated;

GRANT SELECT, UPDATE ON public.match_config TO authenticated;
GRANT SELECT ON public.match_requests TO authenticated;
GRANT SELECT ON public.match_offers TO authenticated;

-- match_config policies
DROP POLICY IF EXISTS "match_config_select_authenticated" ON public.match_config;
CREATE POLICY "match_config_select_authenticated" ON public.match_config
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "match_config_update_admin" ON public.match_config;
CREATE POLICY "match_config_update_admin" ON public.match_config
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- match_requests policies: strictly patient-owned (+ admin); providers NEVER read.
DROP POLICY IF EXISTS "match_requests_select_patient_or_admin" ON public.match_requests;
CREATE POLICY "match_requests_select_patient_or_admin" ON public.match_requests
  FOR SELECT TO authenticated
  USING (patient_id = auth.uid() OR public.is_admin());

-- match_offers policies: strictly offered provider (+ admin); no direct writes.
DROP POLICY IF EXISTS "match_offers_select_provider_or_admin" ON public.match_offers;
CREATE POLICY "match_offers_select_provider_or_admin" ON public.match_offers
  FOR SELECT TO authenticated
  USING (provider_id = auth.uid() OR public.is_admin());

-- ------------------------------------------------------------
-- 7. Supabase Realtime publication & REPLICA IDENTITY FULL
-- ------------------------------------------------------------
ALTER TABLE public.match_requests REPLICA IDENTITY FULL;
ALTER TABLE public.match_offers REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'match_requests'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_requests;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'match_offers'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_offers;
    END IF;
  END IF;
END $$;

COMMIT;
