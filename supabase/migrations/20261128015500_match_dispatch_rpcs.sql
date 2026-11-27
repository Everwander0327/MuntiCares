-- ============================================================
-- Migration: On-demand auto-matching dispatch RPCs & expiry (Phase 3)
-- ============================================================
-- Implements server-side dispatch orchestration, atomic accept_match_offer
-- (with transaction-local JWT GUC clearing inside a subtransaction so
-- existing public.requests triggers remain untouched), decline/cancel/online
-- RPCs, pg_cron expiry + auto-offline sweep, and Web Push enqueueing.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Server-only Web Push enqueue helper (reuses web_push_jobs)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_match_push(
  p_user_id uuid,
  p_kind text,
  p_path text,
  p_expires_at timestamptz,
  p_extra jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  IF p_user_id IS NULL OR p_kind IS NULL OR p_path IS NULL THEN
    RETURN;
  END IF;

  -- Only enqueue for non-banned users with an active push subscription
  IF NOT EXISTS (
    SELECT 1
    FROM public.users AS u
    JOIN public.web_push_subscriptions AS s ON s.user_id = u.id
    WHERE u.id = p_user_id
      AND NOT COALESCE(u.is_banned, false)
  ) THEN
    RETURN;
  END IF;

  v_payload := COALESCE(p_extra, '{}'::jsonb)
    || jsonb_build_object('kind', p_kind, 'path', p_path);

  INSERT INTO public.web_push_jobs (user_id, payload, expires_at)
  VALUES (p_user_id, v_payload, COALESCE(p_expires_at, now() + interval '1 hour'));

  IF to_regprocedure('push_private.dispatch()') IS NOT NULL THEN
    PERFORM push_private.dispatch();
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_match_push(uuid, text, text, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 2. Server-only dispatch engine (offers next batch, widens once, or expires)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_match_offers(p_match_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg public.match_config%ROWTYPE;
  v_req public.match_requests%ROWTYPE;
  v_live_count integer := 0;
  v_next_round integer := 0;
  v_dispatched integer := 0;
  v_rank integer := 0;
  v_offer_id uuid;
  v_expires_at timestamptz;
  v_cand record;
BEGIN
  SELECT * INTO v_cfg FROM public.match_config WHERE id = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match configuration row is missing' USING ERRCODE = 'P0002';
  END IF;

  -- Lock match_request row first (canonical lock order across all match RPCs)
  SELECT * INTO v_req
  FROM public.match_requests
  WHERE id = p_match_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_req.status <> 'searching' THEN
    RETURN jsonb_build_object('ok', true, 'status', v_req.status, 'dispatched', 0);
  END IF;

  -- Do not dispatch a new batch while unexpired pending offers are still live
  SELECT count(*)::integer INTO v_live_count
  FROM public.match_offers
  WHERE match_request_id = v_req.id
    AND status = 'pending'
    AND expires_at > now();

  IF v_live_count > 0 THEN
    RETURN jsonb_build_object(
      'ok', true,
      'status', 'searching',
      'dispatched', 0,
      'active_offers', v_live_count,
      'radius_multiplier', v_req.radius_multiplier
    );
  END IF;

  LOOP
    v_dispatched := 0;
    v_rank := 0;
    v_next_round := v_req.dispatch_round + 1;
    v_expires_at := now() + make_interval(secs => v_cfg.offer_ttl_seconds);

    FOR v_cand IN
      SELECT c.provider_id, c.distance_km, c.score, c.score_breakdown
      FROM public.score_match_candidates(
        v_req.patient_id,
        v_req.service,
        v_req.duration_minutes,
        v_req.visit_date,
        v_req.visit_time,
        v_req.dest_lat,
        v_req.dest_lng,
        v_req.radius_multiplier,
        v_req.id
      ) AS c
      LIMIT v_cfg.batch_size
    LOOP
      v_rank := v_rank + 1;

      INSERT INTO public.match_offers (
        match_request_id, provider_id, status, round_number, rank_position,
        service, duration_minutes, visit_date, visit_time, approximate_area,
        distance_km, score, score_breakdown, expires_at
      ) VALUES (
        v_req.id, v_cand.provider_id, 'pending', v_next_round, v_rank,
        v_req.service, v_req.duration_minutes, v_req.visit_date, v_req.visit_time,
        v_req.approximate_area, v_cand.distance_km, v_cand.score,
        v_cand.score_breakdown, v_expires_at
      )
      RETURNING id INTO v_offer_id;

      v_dispatched := v_dispatched + 1;

      PERFORM public.enqueue_match_push(
        v_cand.provider_id,
        'match_offer',
        '/provider/dashboard?offer=' || v_offer_id::text,
        v_expires_at,
        jsonb_build_object('offerId', v_offer_id::text)
      );
    END LOOP;

    IF v_dispatched > 0 THEN
      UPDATE public.match_requests
      SET dispatch_round = v_next_round
      WHERE id = v_req.id;

      RETURN jsonb_build_object(
        'ok', true,
        'status', 'searching',
        'dispatched', v_dispatched,
        'round', v_next_round,
        'radius_multiplier', v_req.radius_multiplier
      );
    END IF;

    -- Exhausted at current radius: widen once (up to max_radius_expansions)
    IF v_req.radius_expanded_count < v_cfg.max_radius_expansions THEN
      v_req.radius_expanded_count := v_req.radius_expanded_count + 1;
      v_req.radius_multiplier := LEAST(
        5.00,
        ROUND((v_req.radius_multiplier * v_cfg.radius_expand_factor)::numeric, 2)
      );

      UPDATE public.match_requests
      SET radius_expanded_count = v_req.radius_expanded_count,
          radius_multiplier = v_req.radius_multiplier
      WHERE id = v_req.id;

      CONTINUE;
    END IF;

    -- No eligible providers left even after widening: expire and notify patient
    UPDATE public.match_requests
    SET status = 'expired',
        expired_at = now()
    WHERE id = v_req.id;

    PERFORM public.enqueue_match_push(
      v_req.patient_id,
      'match_expired',
      '/patient/providers',
      now() + interval '1 hour',
      jsonb_build_object('matchRequestId', v_req.id::text)
    );

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'expired',
      'dispatched', 0,
      'radius_multiplier', v_req.radius_multiplier
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_match_offers(uuid)
  FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 3. Patient RPC: create_match_request (validates + dispatches first batch)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_match_request(
  p_service text,
  p_duration_minutes integer,
  p_date date,
  p_time time,
  p_notes text,
  p_dest_lat double precision,
  p_dest_lng double precision,
  p_dest_address text,
  p_consent boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_patient_id uuid := auth.uid();
  v_local_now timestamp := timezone('Asia/Manila', now());
  v_today date := v_local_now::date;
  v_service text := btrim(COALESCE(p_service, ''));
  v_expected_duration integer;
  v_approx_area text;
  v_match_request_id uuid;
  v_dispatch jsonb;
BEGIN
  IF v_patient_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = v_patient_id AND NOT COALESCE(is_banned, false)
  ) THEN
    RAISE EXCEPTION 'Account is not eligible to request a visit' USING ERRCODE = '42501';
  END IF;

  IF p_consent IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Data-sharing consent is required before matching' USING ERRCODE = '22023';
  END IF;

  -- Exact service must be offered by at least one approved, verified, non-banned provider
  IF v_service = '' OR NOT EXISTS (
    SELECT 1
    FROM public.providers AS p
    JOIN public.users AS u ON u.id = p.user_id
    WHERE u.role = 'provider'
      AND NOT COALESCE(u.is_banned, false)
      AND COALESCE(p.is_approved, false) IS TRUE
      AND p.professional_id_status = 'verified'
      AND (p.license_expiry IS NULL OR p.license_expiry >= v_today)
      AND v_service = ANY(COALESCE(p.services, ARRAY[]::text[]))
  ) THEN
    RAISE EXCEPTION 'Choose a service currently offered by an eligible provider' USING ERRCODE = '22023';
  END IF;

  v_expected_duration := public.match_service_duration_minutes(v_service);
  IF p_duration_minutes IS DISTINCT FROM v_expected_duration
     OR p_duration_minutes <= 0
     OR p_duration_minutes > 480 THEN
    RAISE EXCEPTION 'Duration does not match the selected service' USING ERRCODE = '22023';
  END IF;

  IF p_date IS NULL
     OR p_date < v_today
     OR extract(isodow FROM p_date) NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'Choose a valid Monday to Saturday booking date' USING ERRCODE = '22023';
  END IF;

  IF p_time IS NULL
     OR p_time < time '09:00'
     OR p_time >= time '17:00'
     OR mod(extract(epoch FROM p_time)::integer, 1800) <> 0
     OR p_time + make_interval(mins => p_duration_minutes) > time '17:00' THEN
    RAISE EXCEPTION 'Choose a 30-minute booking slot within 9:00 AM to 5:00 PM' USING ERRCODE = '22023';
  END IF;

  IF (p_date + p_time) <= v_local_now THEN
    RAISE EXCEPTION 'Choose a future booking time' USING ERRCODE = '22023';
  END IF;

  IF p_dest_lat IS NULL OR p_dest_lng IS NULL
     OR p_dest_lat NOT BETWEEN -90 AND 90
     OR p_dest_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Provide a valid visit location' USING ERRCODE = '22023';
  END IF;

  v_approx_area := public.extract_approximate_area(p_dest_address);

  INSERT INTO public.match_requests (
    patient_id, service, duration_minutes, visit_date, visit_time, notes,
    dest_lat, dest_lng, dest_address, approximate_area, consent_accepted, status
  ) VALUES (
    v_patient_id, v_service, p_duration_minutes, p_date, p_time, NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_dest_lat, p_dest_lng, NULLIF(btrim(COALESCE(p_dest_address, '')), ''), v_approx_area, true, 'searching'
  )
  RETURNING id INTO v_match_request_id;

  v_dispatch := public.dispatch_match_offers(v_match_request_id);

  RETURN jsonb_build_object(
    'id', v_match_request_id,
    'status', v_dispatch ->> 'status',
    'dispatched', COALESCE((v_dispatch ->> 'dispatched')::integer, 0),
    'radius_multiplier', COALESCE((v_dispatch ->> 'radius_multiplier')::numeric, 1.00),
    'approximate_area', v_approx_area
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_match_request(
  text, integer, date, time, text, double precision, double precision, text, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_match_request(
  text, integer, date, time, text, double precision, double precision, text, boolean
) TO authenticated;

-- ------------------------------------------------------------
-- 4. Patient RPC: cancel_match_request
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_match_request(p_match_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_req public.match_requests%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req
  FROM public.match_requests
  WHERE id = p_match_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_req.patient_id <> v_caller AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the requesting patient can cancel this search' USING ERRCODE = '42501';
  END IF;

  IF v_req.status <> 'searching' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_searching', 'status', v_req.status);
  END IF;

  UPDATE public.match_requests
  SET status = 'cancelled',
      cancelled_at = now()
  WHERE id = v_req.id;

  UPDATE public.match_offers
  SET status = 'lost',
      responded_at = now()
  WHERE match_request_id = v_req.id
    AND status = 'pending';

  RETURN jsonb_build_object('ok', true, 'id', v_req.id, 'status', 'cancelled');
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_match_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_match_request(uuid) TO authenticated;

-- ------------------------------------------------------------
-- 5. Provider RPC: accept_match_offer (atomic booking + consent)
-- ------------------------------------------------------------
-- Preserves all existing public.requests triggers and constraints untouched:
-- clears request.jwt.claim.sub / request.jwt.claims transaction-locally
-- (is_local = true) ONLY inside a dedicated subtransaction wrapping the
-- INSERT INTO public.requests, and unconditionally restores both GUCs on
-- success, 23P01, 23505, and any other error.
CREATE OR REPLACE FUNCTION public.accept_match_offer(p_offer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_provider_id uuid := auth.uid();
  v_saved_sub text := current_setting('request.jwt.claim.sub', true);
  v_saved_claims text := current_setting('request.jwt.claims', true);
  v_local_now timestamp := timezone('Asia/Manila', now());
  v_today date := v_local_now::date;
  v_offer public.match_offers%ROWTYPE;
  v_req public.match_requests%ROWTYPE;
  v_provider public.providers%ROWTYPE;
  v_expected_duration integer;
  v_request_id uuid;
  v_conflict_code text := NULL;
BEGIN
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Peek match_request_id so we always lock match_requests BEFORE match_offers
  SELECT * INTO v_offer FROM public.match_offers WHERE id = p_offer_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_offer.provider_id <> v_provider_id THEN
    RAISE EXCEPTION 'Only the offered provider can accept this offer' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req
  FROM public.match_requests
  WHERE id = v_offer.match_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  SELECT * INTO v_offer
  FROM public.match_offers
  WHERE id = p_offer_id
  FOR UPDATE;

  -- Idempotent double-tap handling: already accepted by this provider
  IF v_offer.status = 'accepted'
     AND v_req.status = 'matched'
     AND v_req.matched_provider_id = v_provider_id THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_accepted', true,
      'request_id', v_req.matched_request_id,
      'match_request_id', v_req.id
    );
  END IF;

  IF v_req.status <> 'searching' THEN
    IF v_offer.status = 'pending' THEN
      UPDATE public.match_offers
      SET status = 'lost', responded_at = now()
      WHERE id = v_offer.id;
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'request_no_longer_searching', 'match_status', v_req.status);
  END IF;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'offer_not_pending', 'offer_status', v_offer.status);
  END IF;

  -- Reject late accepts server-side via expires_at
  IF v_offer.expires_at <= now() THEN
    UPDATE public.match_offers
    SET status = 'expired', responded_at = now()
    WHERE id = v_offer.id;

    PERFORM public.dispatch_match_offers(v_req.id);
    RETURN jsonb_build_object('ok', false, 'error', 'offer_expired');
  END IF;

  -- Verify provider account, approval, verification, non-banned, online status, service
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = v_provider_id
      AND role = 'provider'
      AND NOT COALESCE(is_banned, false)
  ) THEN
    RAISE EXCEPTION 'Provider account is not eligible' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_provider
  FROM public.providers
  WHERE user_id = v_provider_id
    AND COALESCE(is_approved, false) IS TRUE
    AND professional_id_status = 'verified'
    AND (license_expiry IS NULL OR license_expiry >= v_today);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Provider is not approved and verified' USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(v_provider.is_online, false) THEN
    UPDATE public.match_offers
    SET status = 'declined', responded_at = now()
    WHERE id = v_offer.id;

    PERFORM public.dispatch_match_offers(v_req.id);
    RETURN jsonb_build_object('ok', false, 'error', 'provider_offline');
  END IF;

  -- Re-run book_visit_with_consent validations
  IF v_provider_id = v_req.patient_id THEN
    RAISE EXCEPTION 'Choose an eligible provider' USING ERRCODE = '22023';
  END IF;

  IF btrim(v_req.service) = ''
     OR NOT (btrim(v_req.service) = ANY(COALESCE(v_provider.services, ARRAY[]::text[]))) THEN
    UPDATE public.match_offers
    SET status = 'lost', responded_at = now()
    WHERE id = v_offer.id;

    PERFORM public.dispatch_match_offers(v_req.id);
    RETURN jsonb_build_object('ok', false, 'error', 'service_no_longer_offered');
  END IF;

  v_expected_duration := public.match_service_duration_minutes(v_req.service);
  IF v_req.duration_minutes IS DISTINCT FROM v_expected_duration
     OR v_req.duration_minutes <= 0
     OR v_req.duration_minutes > 480 THEN
    RAISE EXCEPTION 'Duration does not match the selected service' USING ERRCODE = '22023';
  END IF;

  IF v_req.visit_date < v_today
     OR extract(isodow FROM v_req.visit_date) NOT BETWEEN 1 AND 6 THEN
    RAISE EXCEPTION 'Choose a valid Monday to Saturday booking date' USING ERRCODE = '22023';
  END IF;

  IF v_req.visit_time < time '09:00'
     OR v_req.visit_time >= time '17:00'
     OR mod(extract(epoch FROM v_req.visit_time)::integer, 1800) <> 0
     OR v_req.visit_time + make_interval(mins => v_req.duration_minutes) > time '17:00' THEN
    RAISE EXCEPTION 'Choose a 30-minute booking slot within 9:00 AM to 5:00 PM' USING ERRCODE = '22023';
  END IF;

  IF (v_req.visit_date + v_req.visit_time) <= v_local_now THEN
    UPDATE public.match_offers
    SET status = 'expired', responded_at = now()
    WHERE id = v_offer.id;

    UPDATE public.match_requests
    SET status = 'expired', expired_at = now()
    WHERE id = v_req.id;

    RETURN jsonb_build_object('ok', false, 'error', 'slot_in_past');
  END IF;

  IF v_req.dest_lat NOT BETWEEN -90 AND 90 OR v_req.dest_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Provide a valid visit location' USING ERRCODE = '22023';
  END IF;

  -- Dedicated subtransaction around INSERT INTO public.requests:
  -- clears JWT GUCs transaction-locally so trg_validate_new_request treats this
  -- server-verified insert as trusted while requests_active_slot_exclude (23P01)
  -- and requests_one_live_per_pair (23505) fire natively. Always restores claims.
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);

    INSERT INTO public.requests (
      patient_id, provider_id, service, duration_minutes, date, time, status, notes,
      dest_lat, dest_lng, dest_address, dest_source, dest_version, dest_updated_at
    ) VALUES (
      v_req.patient_id, v_provider_id, btrim(v_req.service), v_req.duration_minutes,
      v_req.visit_date, v_req.visit_time, 'Accepted', v_req.notes,
      v_req.dest_lat, v_req.dest_lng, v_req.dest_address, 'booking', 1, now()
    )
    RETURNING id INTO v_request_id;

    PERFORM set_config('request.jwt.claim.sub', COALESCE(v_saved_sub, ''), true);
    PERFORM set_config('request.jwt.claims', COALESCE(v_saved_claims, ''), true);
  EXCEPTION
    WHEN exclusion_violation OR unique_violation THEN
      PERFORM set_config('request.jwt.claim.sub', COALESCE(v_saved_sub, ''), true);
      PERFORM set_config('request.jwt.claims', COALESCE(v_saved_claims, ''), true);
      v_conflict_code := SQLSTATE;
    WHEN OTHERS THEN
      PERFORM set_config('request.jwt.claim.sub', COALESCE(v_saved_sub, ''), true);
      PERFORM set_config('request.jwt.claims', COALESCE(v_saved_claims, ''), true);
      RAISE;
  END;

  -- On 23P01 (slot taken) or 23505 (patient already has live visit with provider):
  -- mark this offer lost and let dispatch continue to the next provider.
  IF v_conflict_code IS NOT NULL THEN
    UPDATE public.match_offers
    SET status = 'lost', responded_at = now()
    WHERE id = v_offer.id;

    PERFORM public.dispatch_match_offers(v_req.id);

    RETURN jsonb_build_object(
      'ok', false,
      'error', CASE WHEN v_conflict_code = '23P01' THEN 'slot_conflict' ELSE 'active_booking_conflict' END,
      'code', v_conflict_code
    );
  END IF;

  -- Upsert consent_access with identical 90-day logic as book_visit_with_consent
  UPDATE public.consent_access
  SET is_enabled = true,
      expires_at = CASE WHEN expires_at > now() THEN expires_at
                        ELSE now() + interval '90 days' END
  WHERE patient_id = v_req.patient_id
    AND provider_id = v_provider_id;

  IF NOT FOUND THEN
    INSERT INTO public.consent_access (
      patient_id, provider_id, is_enabled, expires_at, permissions
    ) VALUES (
      v_req.patient_id, v_provider_id, true, now() + interval '90 days',
      '{"medical_history":true,"documents":false,"visit_notes":false}'::jsonb
    );
  END IF;

  -- Finalize match state atomically
  UPDATE public.match_requests
  SET status = 'matched',
      matched_provider_id = v_provider_id,
      matched_request_id = v_request_id,
      matched_at = now()
  WHERE id = v_req.id;

  UPDATE public.match_offers
  SET status = 'accepted',
      responded_at = now()
  WHERE id = v_offer.id;

  UPDATE public.match_offers
  SET status = 'lost',
      responded_at = now()
  WHERE match_request_id = v_req.id
    AND id <> v_offer.id
    AND status = 'pending';

  UPDATE public.providers
  SET consecutive_missed_offers = 0,
      last_seen_at = now()
  WHERE user_id = v_provider_id;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', v_request_id,
    'match_request_id', v_req.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_match_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_match_offer(uuid) TO authenticated;

-- ------------------------------------------------------------
-- 6. Provider RPC: decline_match_offer
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decline_match_offer(p_offer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_provider_id uuid := auth.uid();
  v_offer public.match_offers%ROWTYPE;
BEGIN
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_offer FROM public.match_offers WHERE id = p_offer_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF v_offer.provider_id <> v_provider_id THEN
    RAISE EXCEPTION 'Only the offered provider can decline this offer' USING ERRCODE = '42501';
  END IF;

  -- Lock match_request first to maintain canonical lock order
  PERFORM 1 FROM public.match_requests WHERE id = v_offer.match_request_id FOR UPDATE;
  SELECT * INTO v_offer FROM public.match_offers WHERE id = p_offer_id FOR UPDATE;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'offer_not_pending', 'offer_status', v_offer.status);
  END IF;

  UPDATE public.match_offers
  SET status = 'declined',
      responded_at = now()
  WHERE id = v_offer.id;

  -- Explicit decline means provider is attentive: refresh presence and reset missed streak
  UPDATE public.providers
  SET last_seen_at = now(),
      consecutive_missed_offers = 0
  WHERE user_id = v_provider_id;

  PERFORM public.dispatch_match_offers(v_offer.match_request_id);

  RETURN jsonb_build_object('ok', true, 'offer_id', v_offer.id, 'status', 'declined');
END;
$$;

REVOKE ALL ON FUNCTION public.decline_match_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_match_offer(uuid) TO authenticated;

-- ------------------------------------------------------------
-- 7. Provider RPCs: set_provider_online & heartbeat_provider_presence
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_provider_online(
  p_is_online boolean,
  p_tab_open boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_provider_id uuid := auth.uid();
  v_today date := (timezone('Asia/Manila', now()))::date;
  v_provider public.providers%ROWTYPE;
  v_has_push boolean := false;
  v_released integer := 0;
  v_pending record;
BEGIN
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = v_provider_id
      AND role = 'provider'
      AND NOT COALESCE(is_banned, false)
  ) THEN
    RAISE EXCEPTION 'Provider account is not eligible' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_provider
  FROM public.providers
  WHERE user_id = v_provider_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Provider profile not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.web_push_subscriptions WHERE user_id = v_provider_id
  ) INTO v_has_push;

  IF p_is_online IS TRUE THEN
    IF NOT COALESCE(v_provider.is_approved, false)
       OR v_provider.professional_id_status <> 'verified'
       OR (v_provider.license_expiry IS NOT NULL AND v_provider.license_expiry < v_today) THEN
      RAISE EXCEPTION 'Your provider account must be approved and verified to go online' USING ERRCODE = '42501';
    END IF;

    IF v_provider.base_lat IS NULL OR v_provider.base_lng IS NULL OR COALESCE(v_provider.service_radius_km, 0) <= 0 THEN
      RAISE EXCEPTION 'Set your base location and travel radius before going online' USING ERRCODE = '22023';
    END IF;

    IF NOT COALESCE(p_tab_open, false) AND NOT v_has_push THEN
      RAISE EXCEPTION 'Keep the app open or enable push notifications to go online' USING ERRCODE = '22023';
    END IF;

    UPDATE public.providers
    SET is_online = true,
        last_seen_at = now(),
        consecutive_missed_offers = 0,
        auto_offlined_at = NULL,
        auto_offline_reason = NULL
    WHERE user_id = v_provider_id;

    RETURN jsonb_build_object(
      'ok', true,
      'is_online', true,
      'has_push_subscription', v_has_push
    );
  END IF;

  -- Going offline: release any pending offers and immediately advance dispatch
  UPDATE public.providers
  SET is_online = false,
      last_seen_at = now()
  WHERE user_id = v_provider_id;

  FOR v_pending IN
    SELECT id, match_request_id
    FROM public.match_offers
    WHERE provider_id = v_provider_id
      AND status = 'pending'
    ORDER BY created_at ASC
  LOOP
    PERFORM 1 FROM public.match_requests WHERE id = v_pending.match_request_id FOR UPDATE;
    UPDATE public.match_offers
    SET status = 'declined',
        responded_at = now()
    WHERE id = v_pending.id
      AND status = 'pending';

    IF FOUND THEN
      v_released := v_released + 1;
      PERFORM public.dispatch_match_offers(v_pending.match_request_id);
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'is_online', false,
    'released_offers', v_released
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_provider_online(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_provider_online(boolean, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.heartbeat_provider_presence()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_provider_id uuid := auth.uid();
  v_row public.providers%ROWTYPE;
BEGIN
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.providers
  SET last_seen_at = CASE WHEN is_online IS TRUE THEN now() ELSE last_seen_at END
  WHERE user_id = v_provider_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'is_online', v_row.is_online,
    'last_seen_at', v_row.last_seen_at,
    'auto_offlined_at', v_row.auto_offlined_at,
    'auto_offline_reason', v_row.auto_offline_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.heartbeat_provider_presence() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.heartbeat_provider_presence() TO authenticated;

-- ------------------------------------------------------------
-- 8. Scheduled expiry & auto-offline sweep (called by pg_cron)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sweep_expired_match_offers()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg public.match_config%ROWTYPE;
  v_expired_offers integer := 0;
  v_offlined_missed integer := 0;
  v_offlined_inactive integer := 0;
  v_advanced integer := 0;
  v_prov record;
  v_req_id uuid;
  v_affected_requests uuid[] := ARRAY[]::uuid[];
BEGIN
  SELECT * INTO v_cfg FROM public.match_config WHERE id = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'missing_config');
  END IF;

  -- (A) Expire timed-out pending offers and increment missed streaks
  WITH expired AS (
    UPDATE public.match_offers
    SET status = 'expired',
        responded_at = now()
    WHERE status = 'pending'
      AND expires_at <= now()
    RETURNING id, match_request_id, provider_id
  ),
  per_provider AS (
    SELECT provider_id, count(*)::integer AS missed_count
    FROM expired
    GROUP BY provider_id
  ),
  bumped AS (
    UPDATE public.providers AS p
    SET consecutive_missed_offers = p.consecutive_missed_offers + pp.missed_count
    FROM per_provider AS pp
    WHERE p.user_id = pp.provider_id
    RETURNING p.user_id
  )
  SELECT
    (SELECT count(*)::integer FROM expired),
    COALESCE((SELECT array_agg(DISTINCT match_request_id) FROM expired), ARRAY[]::uuid[])
  INTO v_expired_offers, v_affected_requests;

  -- Auto-offline providers reaching max_consecutive_missed_offers
  FOR v_prov IN
    UPDATE public.providers
    SET is_online = false,
        auto_offlined_at = now(),
        auto_offline_reason = 'missed_offers'
    WHERE is_online IS TRUE
      AND consecutive_missed_offers >= v_cfg.max_consecutive_missed_offers
    RETURNING user_id
  LOOP
    v_offlined_missed := v_offlined_missed + 1;
    PERFORM public.enqueue_match_push(
      v_prov.user_id,
      'auto_offline',
      '/provider/dashboard',
      now() + interval '1 hour',
      jsonb_build_object('reason', 'missed_offers')
    );
  END LOOP;

  -- (B) Auto-offline providers inactive past online_inactivity_minutes
  FOR v_prov IN
    UPDATE public.providers
    SET is_online = false,
        auto_offlined_at = now(),
        auto_offline_reason = 'inactivity'
    WHERE is_online IS TRUE
      AND (
        last_seen_at IS NULL
        OR last_seen_at < now() - make_interval(mins => v_cfg.online_inactivity_minutes)
      )
    RETURNING user_id
  LOOP
    v_offlined_inactive := v_offlined_inactive + 1;
    PERFORM public.enqueue_match_push(
      v_prov.user_id,
      'auto_offline',
      '/provider/dashboard',
      now() + interval '1 hour',
      jsonb_build_object('reason', 'inactivity')
    );
  END LOOP;

  -- (C) Advance dispatch for every affected searching match_request + any stranded searching request
  FOR v_req_id IN
    SELECT DISTINCT mr.id
    FROM public.match_requests AS mr
    WHERE mr.status = 'searching'
      AND (
        mr.id = ANY(v_affected_requests)
        OR NOT EXISTS (
          SELECT 1
          FROM public.match_offers AS mo
          WHERE mo.match_request_id = mr.id
            AND mo.status = 'pending'
            AND mo.expires_at > now()
        )
      )
  LOOP
    PERFORM public.dispatch_match_offers(v_req_id);
    v_advanced := v_advanced + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'expired_offers', v_expired_offers,
    'offlined_missed', v_offlined_missed,
    'offlined_inactive', v_offlined_inactive,
    'advanced_requests', v_advanced
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sweep_expired_match_offers()
  FROM PUBLIC, anon, authenticated;

-- Schedule pg_cron sweep when pg_cron is installed (tries 15s interval, falls back to 1m)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'match-offers-sweep') THEN
      PERFORM cron.unschedule('match-offers-sweep');
    END IF;

    BEGIN
      PERFORM cron.schedule(
        'match-offers-sweep',
        '15 seconds',
        'SELECT public.sweep_expired_match_offers();'
      );
    EXCEPTION WHEN OTHERS THEN
      PERFORM cron.schedule(
        'match-offers-sweep',
        '* * * * *',
        'SELECT public.sweep_expired_match_offers();'
      );
    END;
  END IF;
END $$;

COMMIT;
