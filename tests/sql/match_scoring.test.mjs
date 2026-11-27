/**
 * Phase 2 SQL contract tests: hard eligibility filters, 6-factor scoring,
 * config weight sensitivity, get_matchable_services, and server-only access.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const moduleUrl = process.env.PGLITE_MODULE
  ? pathToFileURL(process.env.PGLITE_MODULE).href
  : '@electric-sql/pglite';
const { PGlite } = await import(moduleUrl);
const extensionUrl = process.env.PGLITE_MODULE
  ? new URL('./contrib/btree_gist.js', moduleUrl).href
  : '@electric-sql/pglite/contrib/btree_gist';
const { btree_gist } = await import(extensionUrl);

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const patient = '11111111-1111-4111-8111-111111111111';
const otherPatient = '22222222-2222-4222-8222-222222222222';
const provNear = '33333333-3333-4333-8333-333333333331';
const provContinuity = '33333333-3333-4333-8333-333333333332';
const provUnapproved = '33333333-3333-4333-8333-333333333333';
const provUnverified = '33333333-3333-4333-8333-333333333334';
const provBanned = '33333333-3333-4333-8333-333333333335';
const provOffline = '33333333-3333-4333-8333-333333333336';
const provStale = '33333333-3333-4333-8333-333333333337';
const provMissed3 = '33333333-3333-4333-8333-333333333338';
const provFar = '33333333-3333-4333-8333-333333333339';
const provWrongService = '33333333-3333-4333-8333-333333333340';
const provExpiredLic = '33333333-3333-4333-8333-333333333341';
const provBusy = '33333333-3333-4333-8333-333333333342';
const provHoursShort = '33333333-3333-4333-8333-333333333343';

// Patient pin in Alabang, Muntinlupa
const destLat = 14.4195;
const destLng = 121.0419;
// Tuesday in 2030
const visitDate = '2030-01-15';

test('Phase 2 eligibility filters and 6-factor scoring SQL contract', async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());

  await db.exec(read('tests/sql/match_fixture.sql'));

  // Load real haversine_distance from 20261025140000_tracking_v2_security_fix.sql
  const trackingSql = read('supabase/migrations/20261025140000_tracking_v2_security_fix.sql');
  const havStart = trackingSql.indexOf('CREATE OR REPLACE FUNCTION public.haversine_distance');
  const havEnd = trackingSql.indexOf('-- 2.3 RPC mark_arrived');
  await db.exec(trackingSql.slice(havStart, havEnd));

  // Load real duration_minutes + request_slot_range + exclusion constraint from 20261103230000
  const slotsSql = read('supabase/migrations/20261103230000_service_based_duration.sql');
  await db.exec(slotsSql.slice(0, slotsSql.indexOf('-- 6. RPC:')));

  // Load Phase 1 + Phase 2 migrations
  await db.exec(read('supabase/migrations/20261128014500_match_dispatch_schema.sql'));
  await db.exec(read('supabase/migrations/20261128015000_match_eligibility_scoring.sql'));

  // Seed users
  await db.query(
    `INSERT INTO public.users (id, full_name, role, is_banned) VALUES
      ($1, 'Patient', 'patient', false),
      ($2, 'Other Patient', 'patient', false),
      ($3, 'Near Prov', 'provider', false),
      ($4, 'Continuity Prov', 'provider', false),
      ($5, 'Unapproved Prov', 'provider', false),
      ($6, 'Unverified Prov', 'provider', false),
      ($7, 'Banned Prov', 'provider', true),
      ($8, 'Offline Prov', 'provider', false),
      ($9, 'Stale Prov', 'provider', false),
      ($10, 'Missed3 Prov', 'provider', false),
      ($11, 'Far Prov', 'provider', false),
      ($12, 'Wrong Service Prov', 'provider', false),
      ($13, 'Expired License Prov', 'provider', false),
      ($14, 'Busy Prov', 'provider', false),
      ($15, 'Short Hours Prov', 'provider', false)`,
    [
      patient, otherPatient,
      provNear, provContinuity, provUnapproved, provUnverified, provBanned,
      provOffline, provStale, provMissed3, provFar, provWrongService,
      provExpiredLic, provBusy, provHoursShort,
    ]
  );

  // Seed providers
  await db.query(
    `INSERT INTO public.providers (
      user_id, services, rating, is_approved, professional_id_status, license_expiry,
      service_radius_km, base_lat, base_lng, is_online, last_seen_at,
      consecutive_missed_offers, working_hours
    ) VALUES
      -- Eligible #1: very close (~0.1 km), rating 4.5, specialist in Nursing Care
      ($1, ARRAY['Nursing Care'], 4.5, true, 'verified', '2035-01-01', 10, 14.4200, 121.0420, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Eligible #2: slightly farther (~2.5 km), rating 4.9, has continuity with patient
      ($2, ARRAY['Nursing Care', 'Stroke Rehab'], 4.9, true, 'verified', '2035-01-01', 10, 14.4400, 121.0450, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: not approved
      ($3, ARRAY['Nursing Care'], 5.0, false, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: not verified
      ($4, ARRAY['Nursing Care'], 5.0, true, 'pending', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: banned user
      ($5, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: offline
      ($6, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, false, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: stale last_seen_at (> 120 mins)
      ($7, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now() - interval '3 hours', 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: 3 consecutive missed offers
      ($8, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 3, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible at 1.0x (~6.5 km > 5 km), eligible at 1.5x (7.5 km)
      ($9, ARRAY['Nursing Care'], 4.2, true, 'verified', '2035-01-01', 5, 14.4780, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: wrong service (Wound Care != Nursing Care)
      ($10, ARRAY['Wound Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible: expired license
      ($11, ARRAY['Nursing Care'], 5.0, true, 'verified', '2020-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible at 10:00 due to overlapping active booking 09:30-10:30
      ($12, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"09:00","end":"17:00"}'::jsonb),
      -- Ineligible at 10:00 due to working_hours starting at 13:00
      ($13, ARRAY['Nursing Care'], 5.0, true, 'verified', '2035-01-01', 20, 14.4195, 121.0419, true, now(), 0, '{"days":[1,2,3,4,5,6],"start":"13:00","end":"17:00"}'::jsonb)`,
    [
      provNear, provContinuity, provUnapproved, provUnverified, provBanned,
      provOffline, provStale, provMissed3, provFar, provWrongService,
      provExpiredLic, provBusy, provHoursShort,
    ]
  );

  // Overlapping active booking for provBusy (09:30-10:30 overlaps 10:00-11:00)
  await db.query(
    `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
     VALUES ($1, $2, 'Nursing Care', 60, $3::date, '09:30'::time, 'Accepted')`,
    [otherPatient, provBusy, visitDate]
  );

  // Past completed visit for continuity with provContinuity
  await db.query(
    `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
     VALUES ($1, $2, 'Nursing Care', 60, '2029-12-10'::date, '09:00'::time, 'Completed')`,
    [patient, provContinuity]
  );

  const asRole = async (role, userId = '') => {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
      userId ? JSON.stringify({ sub: userId }) : '',
    ]);
    await db.exec(`SET ROLE ${role}`);
  };

  await t.test('extract_approximate_area matches Ayala Alabang before Alabang and falls back cleanly', async () => {
    await asRole('postgres');
    const r1 = (await db.query("SELECT public.extract_approximate_area('12 Acacia Ave, Ayala Alabang, Muntinlupa') AS a")).rows[0].a;
    const r2 = (await db.query("SELECT public.extract_approximate_area('45 Filinvest, Alabang, Muntinlupa') AS a")).rows[0].a;
    const r3 = (await db.query("SELECT public.extract_approximate_area('99 Unknown Rd') AS a")).rows[0].a;
    assert.equal(r1, 'Ayala Alabang');
    assert.equal(r2, 'Alabang');
    assert.equal(r3, 'Muntinlupa City');
  });

  await t.test('hard filters exclude unapproved, unverified, banned, offline, stale, missed3, out-of-radius, wrong-service, expired-license, busy, and out-of-hours providers', async () => {
    await asRole('postgres');
    const res = await db.query(
      `SELECT provider_id FROM public.find_eligible_match_providers(
         $1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL
       ) ORDER BY provider_id`,
      [patient, visitDate, destLat, destLng]
    );
    assert.deepEqual(
      res.rows.map((r) => r.provider_id),
      [provNear, provContinuity]
    );

    // Widening radius to 1.5x includes provFar (~6.5 km <= 7.5 km)
    const widened = await db.query(
      `SELECT provider_id FROM public.find_eligible_match_providers(
         $1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.50, NULL
       ) ORDER BY provider_id`,
      [patient, visitDate, destLat, destLng]
    );
    assert.deepEqual(
      widened.rows.map((r) => r.provider_id),
      [provNear, provContinuity, provFar]
    );

    // Sunday returns 0 candidates
    const sunday = await db.query(
      `SELECT provider_id FROM public.find_eligible_match_providers(
         $1, 'Nursing Care', 60, '2030-01-20'::date, '10:00'::time, $2, $3, 1.00, NULL
       )`,
      [patient, destLat, destLng]
    );
    assert.equal(sunday.rows.length, 0);

    // Existing active visit between patient and provNear excludes provNear
    await db.query(
      `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
       VALUES ($1, $2, 'Nursing Care', 60, '2030-01-16'::date, '14:00'::time, 'Pending')`,
      [patient, provNear]
    );
    const afterLivePair = await db.query(
      `SELECT provider_id FROM public.find_eligible_match_providers(
         $1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL
       )`,
      [patient, visitDate, destLat, destLng]
    );
    assert.deepEqual(afterLivePair.rows.map((r) => r.provider_id), [provContinuity]);
    await db.query("DELETE FROM public.requests WHERE patient_id = $1 AND date = '2030-01-16'::date", [patient]);
  });

  await t.test('6-factor scoring ranks continuity higher under default weights and responds to match_config weight changes', async () => {
    await asRole('postgres');
    const ranked = (
      await db.query(
        `SELECT provider_id, distance_km, score, score_breakdown
         FROM public.score_match_candidates(
           $1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL
         )`,
        [patient, visitDate, destLat, destLng]
      )
    ).rows;

    assert.equal(ranked.length, 2);
    // provContinuity gets +0.25 continuity + higher rating -> beats provNear despite ~2.3 km extra distance
    assert.equal(ranked[0].provider_id, provContinuity);
    assert.equal(ranked[1].provider_id, provNear);

    // Verify all 6 factors exist in breakdown and lie in [0, 1]
    for (const row of ranked) {
      assert.ok(Number(row.score) >= 0 && Number(row.score) <= 1);
      for (const k of ['proximity', 'continuity', 'rating', 'skill_match', 'acceptance_rate', 'workload_fairness']) {
        const val = Number(row.score_breakdown[k].value);
        assert.ok(val >= 0 && val <= 1, `${k} out of [0,1]: ${val}`);
      }
    }
    assert.equal(ranked[0].score_breakdown.continuity.prior_completed, true);
    assert.equal(ranked[1].score_breakdown.continuity.prior_completed, false);
    // Default Bayesian acceptance rate prior is 3/4 = 0.75
    assert.equal(Number(ranked[0].score_breakdown.acceptance_rate.value), 0.75);

    // Shift weight heavily to proximity (0.95) -> provNear now wins!
    await db.query(
      `UPDATE public.match_config
       SET weight_proximity = 0.95, weight_continuity = 0.01, weight_rating = 0.01,
           weight_skill_match = 0.01, weight_acceptance_rate = 0.01, weight_workload_fairness = 0.01`
    );
    const proximityFirst = (
      await db.query(
        `SELECT provider_id FROM public.score_match_candidates(
           $1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL
         )`,
        [patient, visitDate, destLat, destLng]
      )
    ).rows;
    assert.equal(proximityFirst[0].provider_id, provNear);

    // Restore defaults
    await db.query(
      `UPDATE public.match_config
       SET weight_proximity = 0.30, weight_continuity = 0.25, weight_rating = 0.15,
           weight_skill_match = 0.15, weight_acceptance_rate = 0.10, weight_workload_fairness = 0.05`
    );
  });

  await t.test('get_matchable_services lists only exact services from approved, verified, non-banned providers with resolved durations', async () => {
    await asRole('authenticated', patient);
    const services = (await db.query('SELECT * FROM public.get_matchable_services()')).rows;
    const names = services.map((s) => s.service);
    assert.ok(names.includes('Nursing Care'));
    assert.ok(names.includes('Stroke Rehab'));
    assert.ok(names.includes('Wound Care'));

    const stroke = services.find((s) => s.service === 'Stroke Rehab');
    const nursing = services.find((s) => s.service === 'Nursing Care');
    assert.equal(stroke.duration_minutes, 30);
    assert.equal(nursing.duration_minutes, 60);

    // Anon denied
    await asRole('anon');
    await assert.rejects(db.query('SELECT * FROM public.get_matchable_services()'), { code: '42501' });
  });

  await t.test('matching functions are server-only and cannot be executed by authenticated or anon roles', async () => {
    await asRole('authenticated', patient);
    await assert.rejects(
      db.query(
        `SELECT * FROM public.find_eligible_match_providers($1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL)`,
        [patient, visitDate, destLat, destLng]
      ),
      { code: '42501' }
    );
    await assert.rejects(
      db.query(
        `SELECT * FROM public.score_match_candidates($1, 'Nursing Care', 60, $2::date, '10:00'::time, $3, $4, 1.00, NULL)`,
        [patient, visitDate, destLat, destLng]
      ),
      { code: '42501' }
    );
  });
});
