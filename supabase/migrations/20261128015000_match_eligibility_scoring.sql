-- ============================================================
-- Migration: On-demand auto-matching eligibility & scoring (Phase 2)
-- ============================================================
-- Server-side eligibility hard filters and 6-factor weighted scoring.
-- Matching functions are strictly server-only (revoked from anon/authenticated).
-- Existing requests table, triggers, and constraints are untouched.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Distance interface (straight-line km now; swappable for routing API later)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_distance_km(
  p_lat1 double precision,
  p_lng1 double precision,
  p_lat2 double precision,
  p_lng2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_lat1 IS NULL OR p_lng1 IS NULL OR p_lat2 IS NULL OR p_lng2 IS NULL THEN NULL
    ELSE public.haversine_distance(p_lat1, p_lng1, p_lat2, p_lng2) / 1000.0
  END;
$$;

COMMENT ON FUNCTION public.match_distance_km(double precision, double precision, double precision, double precision) IS
  'Straight-line distance in kilometers wrapping public.haversine_distance. Designed as a clean interface replaceable by a travel-time/maps API later.';

-- ------------------------------------------------------------
-- 2. Service duration resolver (exact parity with book_visit_with_consent & constants.js)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_service_duration_minutes(p_service text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT x.minutes
      FROM (VALUES
        (1, 'General Consultation', 30),
        (2, 'General Care', 30),
        (3, 'Vital Signs Monitoring', 30),
        (4, 'Vital Signs & Wellness', 30),
        (5, 'Medication Administration', 30),
        (6, 'Elderly Care', 60),
        (7, 'Nursing Care', 60),
        (8, 'Post-Operative Care', 60),
        (9, 'Post-Operative Nursing', 60),
        (10, 'Physical Therapy', 60),
        (11, 'Wound Dressing', 60),
        (12, 'Wound Care', 60),
        (13, 'Complex Wound Care', 60)
      ) AS x(mapping_order, service_name, minutes)
      WHERE p_service IS NOT NULL
        AND btrim(p_service) <> ''
        AND (
          lower(btrim(p_service)) LIKE '%' || lower(x.service_name) || '%'
          OR lower(x.service_name) LIKE '%' || lower(btrim(p_service)) || '%'
        )
      ORDER BY x.mapping_order
      LIMIT 1
    ),
    30
  );
$$;

COMMENT ON FUNCTION public.match_service_duration_minutes(text) IS
  'Resolves any service label to its canonical visit duration (30 or 60 minutes), matching constants.js and book_visit_with_consent.';

-- ------------------------------------------------------------
-- 3. Privacy-safe approximate area extractor (Muntinlupa barangay)
-- ------------------------------------------------------------
-- Checks Ayala Alabang before Alabang to avoid substring misattribution.
CREATE OR REPLACE FUNCTION public.extract_approximate_area(p_address text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT b.barangay
      FROM (VALUES
        (1, 'Ayala Alabang'),
        (2, 'Alabang'),
        (3, 'Bayanan'),
        (4, 'Buli'),
        (5, 'Cupang'),
        (6, 'Poblacion'),
        (7, 'Putatan'),
        (8, 'Sucat'),
        (9, 'Tunasan')
      ) AS b(match_order, barangay)
      WHERE p_address IS NOT NULL
        AND lower(p_address) LIKE '%' || lower(b.barangay) || '%'
      ORDER BY b.match_order
      LIMIT 1
    ),
    'Muntinlupa City'
  );
$$;

COMMENT ON FUNCTION public.extract_approximate_area(text) IS
  'Extracts a coarse Muntinlupa barangay name from a street address so provider offers never expose the exact home address before acceptance.';

-- ------------------------------------------------------------
-- 4. Patient-facing RPC: services offered by active approved/verified providers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_matchable_services()
RETURNS TABLE (
  service text,
  duration_minutes integer,
  provider_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (timezone('Asia/Manila', now()))::date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    btrim(svc.service_name) AS service,
    public.match_service_duration_minutes(btrim(svc.service_name)) AS duration_minutes,
    count(DISTINCT p.user_id)::integer AS provider_count
  FROM public.providers AS p
  JOIN public.users AS u ON u.id = p.user_id
  CROSS JOIN LATERAL unnest(COALESCE(p.services, ARRAY[]::text[])) AS svc(service_name)
  WHERE u.role = 'provider'
    AND NOT COALESCE(u.is_banned, false)
    AND COALESCE(p.is_approved, false) IS TRUE
    AND p.professional_id_status = 'verified'
    AND (p.license_expiry IS NULL OR p.license_expiry >= v_today)
    AND btrim(svc.service_name) <> ''
  GROUP BY btrim(svc.service_name)
  ORDER BY provider_count DESC, service ASC;
END;
$$;

COMMENT ON FUNCTION public.get_matchable_services() IS
  'Returns distinct exact services offered by at least one approved, verified, non-banned provider along with resolved visit duration.';

REVOKE ALL ON FUNCTION public.get_matchable_services() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_matchable_services() TO authenticated;

-- ------------------------------------------------------------
-- 5. Hard-filter eligibility (pass/fail; NEVER overridden by score)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.find_eligible_match_providers(
  p_patient_id uuid,
  p_service text,
  p_duration_minutes integer,
  p_visit_date date,
  p_visit_time time,
  p_dest_lat double precision,
  p_dest_lng double precision,
  p_radius_multiplier numeric DEFAULT 1.00,
  p_exclude_match_request_id uuid DEFAULT NULL
)
RETURNS TABLE (
  provider_id uuid,
  distance_km double precision,
  effective_radius_km double precision,
  rating numeric,
  services text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg public.match_config%ROWTYPE;
  v_today date := (timezone('Asia/Manila', now()))::date;
  v_visit_isodow integer := extract(isodow FROM p_visit_date)::integer;
  v_visit_end time := p_visit_time + make_interval(mins => p_duration_minutes);
  v_service text := btrim(COALESCE(p_service, ''));
  v_multiplier double precision := GREATEST(COALESCE(p_radius_multiplier, 1.00)::double precision, 1.0);
BEGIN
  SELECT * INTO v_cfg FROM public.match_config WHERE id = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match configuration row is missing' USING ERRCODE = 'P0002';
  END IF;

  -- Clinic schedule guard: Mon-Sat, 09:00-17:00 fitting full duration
  IF v_service = ''
     OR p_visit_date IS NULL
     OR p_visit_time IS NULL
     OR p_duration_minutes IS NULL
     OR p_duration_minutes <= 0
     OR v_visit_isodow NOT BETWEEN 1 AND 6
     OR p_visit_time < time '09:00'
     OR v_visit_end > time '17:00'
     OR p_dest_lat IS NULL OR p_dest_lng IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.user_id AS provider_id,
    dist.km AS distance_km,
    (p.service_radius_km::double precision * v_multiplier) AS effective_radius_km,
    COALESCE(p.rating, 0.0) AS rating,
    COALESCE(p.services, ARRAY[]::text[]) AS services
  FROM public.providers AS p
  JOIN public.users AS u ON u.id = p.user_id
  CROSS JOIN LATERAL (
    SELECT public.match_distance_km(p.base_lat, p.base_lng, p_dest_lat, p_dest_lng) AS km
  ) AS dist
  WHERE
    -- (1) Account role, approval, credential verification, non-banned, non-expired license
    u.role = 'provider'
    AND NOT COALESCE(u.is_banned, false)
    AND COALESCE(p.is_approved, false) IS TRUE
    AND p.professional_id_status = 'verified'
    AND (p.license_expiry IS NULL OR p.license_expiry >= v_today)
    -- (2) Provider cannot match with themselves
    AND p.user_id <> p_patient_id
    -- (3) Provider must be opted online and within inactivity / missed-offer bounds
    AND COALESCE(p.is_online, false) IS TRUE
    AND p.last_seen_at IS NOT NULL
    AND p.last_seen_at >= now() - make_interval(mins => v_cfg.online_inactivity_minutes)
    AND p.consecutive_missed_offers < v_cfg.max_consecutive_missed_offers
    -- (4) Exact service match (no synonym mapping)
    AND v_service = ANY(COALESCE(p.services, ARRAY[]::text[]))
    -- (5) Provider base location and travel radius check
    AND dist.km IS NOT NULL
    AND p.service_radius_km IS NOT NULL
    AND p.service_radius_km > 0
    AND dist.km <= (p.service_radius_km::double precision * v_multiplier)
    -- (6) Provider working hours check (day in working_hours.days and [start, end] window)
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(p.working_hours -> 'days') AS d(day_num)
      WHERE d.day_num::integer = v_visit_isodow
    )
    AND p_visit_time >= (p.working_hours ->> 'start')::time
    AND v_visit_end <= (p.working_hours ->> 'end')::time
    -- (7) No overlapping active visit for this provider (reuses request_slot_range)
    AND NOT EXISTS (
      SELECT 1
      FROM public.requests AS r
      WHERE r.provider_id = p.user_id
        AND r.status IN ('Pending', 'Accepted', 'On The Way', 'Arrived')
        AND public.request_slot_range(r.date, r.time, r.duration_minutes)
            && public.request_slot_range(p_visit_date, p_visit_time, p_duration_minutes)
    )
    -- (8) No existing active visit between this patient and provider (requests_one_live_per_pair)
    AND NOT EXISTS (
      SELECT 1
      FROM public.requests AS r
      WHERE r.patient_id = p_patient_id
        AND r.provider_id = p.user_id
        AND r.status IN ('Pending', 'Accepted', 'On The Way', 'Arrived')
    )
    -- (9) Not already offered for this match_request
    AND (
      p_exclude_match_request_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.match_offers AS mo
        WHERE mo.match_request_id = p_exclude_match_request_id
          AND mo.provider_id = p.user_id
      )
    );
END;
$$;

COMMENT ON FUNCTION public.find_eligible_match_providers(uuid, text, integer, date, time, double precision, double precision, numeric, uuid) IS
  'Server-only hard eligibility filter for auto-matching. Pass/fail rules cannot be overridden by score.';

-- ------------------------------------------------------------
-- 6. 6-factor weighted scoring (all factors normalized to [0, 1])
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.score_match_candidates(
  p_patient_id uuid,
  p_service text,
  p_duration_minutes integer,
  p_visit_date date,
  p_visit_time time,
  p_dest_lat double precision,
  p_dest_lng double precision,
  p_radius_multiplier numeric DEFAULT 1.00,
  p_exclude_match_request_id uuid DEFAULT NULL
)
RETURNS TABLE (
  provider_id uuid,
  distance_km numeric(6,2),
  score numeric(6,4),
  score_breakdown jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg public.match_config%ROWTYPE;
  v_service text := btrim(COALESCE(p_service, ''));
BEGIN
  SELECT * INTO v_cfg FROM public.match_config WHERE id = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match configuration row is missing' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  WITH eligible AS (
    SELECT *
    FROM public.find_eligible_match_providers(
      p_patient_id,
      v_service,
      p_duration_minutes,
      p_visit_date,
      p_visit_time,
      p_dest_lat,
      p_dest_lng,
      p_radius_multiplier,
      p_exclude_match_request_id
    )
  ),
  factors AS (
    SELECT
      e.provider_id,
      e.distance_km AS raw_distance_km,
      e.effective_radius_km,
      e.rating AS raw_rating,
      cardinality(e.services) AS service_count,
      -- Factor 1: Proximity (1.0 at 0 km, 0.0 at effective radius edge)
      GREATEST(
        0.0,
        LEAST(1.0, 1.0 - (e.distance_km / NULLIF(e.effective_radius_km, 0.0)))
      ) AS f_proximity,
      -- Factor 2: Continuity (1.0 if patient had a past Completed visit with this provider, else 0.0)
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.requests AS r
          WHERE r.patient_id = p_patient_id
            AND r.provider_id = e.provider_id
            AND r.status = 'Completed'
        ) THEN 1.0
        ELSE 0.0
      END AS f_continuity,
      -- Factor 3: Rating (rating / 5.0; neutral 0.60 prior when unrated)
      CASE
        WHEN COALESCE(e.rating, 0.0) > 0 THEN
          GREATEST(0.0, LEAST(1.0, e.rating::double precision / 5.0))
        ELSE 0.60
      END AS f_rating,
      -- Raw stats for skill match, acceptance rate, and workload fairness
      (
        SELECT count(*)::integer
        FROM public.requests AS r
        WHERE r.provider_id = e.provider_id
          AND r.status = 'Completed'
          AND btrim(r.service) = v_service
      ) AS completed_same_service,
      (
        SELECT count(*)::integer
        FROM public.match_offers AS mo
        WHERE mo.provider_id = e.provider_id
          AND mo.status = 'accepted'
      ) AS offers_accepted,
      (
        SELECT count(*)::integer
        FROM public.match_offers AS mo
        WHERE mo.provider_id = e.provider_id
          AND mo.status IN ('accepted', 'declined', 'expired')
      ) AS offers_decided,
      (
        SELECT count(*)::integer
        FROM public.requests AS r
        WHERE r.provider_id = e.provider_id
          AND r.status IN ('Accepted', 'On The Way', 'Arrived', 'Completed')
          AND r.date >= (p_visit_date - v_cfg.workload_window_days)
          AND r.date <= (p_visit_date + v_cfg.workload_window_days)
      ) AS recent_visits
    FROM eligible AS e
  ),
  scored AS (
    SELECT
      f.provider_id,
      f.raw_distance_km,
      f.effective_radius_km,
      f.raw_rating,
      f.service_count,
      f.completed_same_service,
      f.offers_accepted,
      f.offers_decided,
      f.recent_visits,
      f.f_proximity,
      f.f_continuity,
      f.f_rating,
      -- Factor 4: Skill match (0.50 base exact match + up to 0.30 service experience + up to 0.20 specialization)
      GREATEST(
        0.0,
        LEAST(
          1.0,
          0.50
          + (LEAST(f.completed_same_service, 5)::double precision / 5.0) * 0.30
          + (1.0 / GREATEST(f.service_count, 1)::double precision) * 0.20
        )
      ) AS f_skill_match,
      -- Factor 5: Dynamic Bayesian acceptance rate from match_offers (ignores 'lost' offers)
      GREATEST(
        0.0,
        LEAST(
          1.0,
          (f.offers_accepted::double precision + v_cfg.acceptance_prior_accepted::double precision)
          / (f.offers_decided::double precision + v_cfg.acceptance_prior_total::double precision)
        )
      ) AS f_acceptance_rate,
      -- Factor 6: Workload fairness (1.0 at 0 recent visits, smooth decay as workload grows)
      GREATEST(
        0.0,
        LEAST(
          1.0,
          1.0 / (1.0 + (f.recent_visits::double precision / 5.0))
        )
      ) AS f_workload_fairness
    FROM factors AS f
  )
  SELECT
    s.provider_id,
    ROUND(s.raw_distance_km::numeric, 2)::numeric(6,2) AS distance_km,
    ROUND(
      LEAST(
        1.0,
        GREATEST(
          0.0,
          v_cfg.weight_proximity::double precision * s.f_proximity
          + v_cfg.weight_continuity::double precision * s.f_continuity
          + v_cfg.weight_rating::double precision * s.f_rating
          + v_cfg.weight_skill_match::double precision * s.f_skill_match
          + v_cfg.weight_acceptance_rate::double precision * s.f_acceptance_rate
          + v_cfg.weight_workload_fairness::double precision * s.f_workload_fairness
        )
      )::numeric,
      4
    )::numeric(6,4) AS score,
    jsonb_build_object(
      'proximity', jsonb_build_object(
        'value', ROUND(s.f_proximity::numeric, 4),
        'weight', v_cfg.weight_proximity,
        'distance_km', ROUND(s.raw_distance_km::numeric, 2),
        'effective_radius_km', ROUND(s.effective_radius_km::numeric, 2)
      ),
      'continuity', jsonb_build_object(
        'value', ROUND(s.f_continuity::numeric, 4),
        'weight', v_cfg.weight_continuity,
        'prior_completed', (s.f_continuity > 0)
      ),
      'rating', jsonb_build_object(
        'value', ROUND(s.f_rating::numeric, 4),
        'weight', v_cfg.weight_rating,
        'raw_rating', s.raw_rating
      ),
      'skill_match', jsonb_build_object(
        'value', ROUND(s.f_skill_match::numeric, 4),
        'weight', v_cfg.weight_skill_match,
        'completed_same_service', s.completed_same_service,
        'service_count', s.service_count
      ),
      'acceptance_rate', jsonb_build_object(
        'value', ROUND(s.f_acceptance_rate::numeric, 4),
        'weight', v_cfg.weight_acceptance_rate,
        'accepted', s.offers_accepted,
        'decided', s.offers_decided
      ),
      'workload_fairness', jsonb_build_object(
        'value', ROUND(s.f_workload_fairness::numeric, 4),
        'weight', v_cfg.weight_workload_fairness,
        'recent_visits', s.recent_visits
      )
    ) AS score_breakdown
  FROM scored AS s
  ORDER BY
    score DESC,
    distance_km ASC,
    s.raw_rating DESC,
    s.provider_id ASC;
END;
$$;

COMMENT ON FUNCTION public.score_match_candidates(uuid, text, integer, date, time, double precision, double precision, numeric, uuid) IS
  'Server-only 6-factor scoring function reading weights from public.match_config and returning ranked eligible providers with auditable score_breakdown.';

-- Matching logic runs server-side only (never directly callable by anon or authenticated clients).
REVOKE ALL ON FUNCTION public.find_eligible_match_providers(uuid, text, integer, date, time, double precision, double precision, numeric, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.score_match_candidates(uuid, text, integer, date, time, double precision, double precision, numeric, uuid)
  FROM PUBLIC, anon, authenticated;

COMMIT;
