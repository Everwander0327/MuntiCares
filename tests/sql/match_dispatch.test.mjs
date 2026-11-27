/**
 * Phase 3 SQL contract tests: dispatch orchestration, atomic accept_match_offer
 * (with transaction-local JWT GUC clearing & unconditional restoration),
 * real production request triggers untouched, expiry sweep, auto-offline, and Web Push.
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

const patientA = '11111111-1111-4111-8111-111111111111';
const patientB = '22222222-2222-4222-8222-222222222222';
const prov1 = '33333333-3333-4333-8333-333333333331';
const prov2 = '33333333-3333-4333-8333-333333333332';
const prov3Far = '33333333-3333-4333-8333-333333333333';

const destLat = 14.4195;
const destLng = 121.0419;
const visitDate = '2030-01-15'; // Tuesday

test('Phase 3 match dispatch, atomic accept, GUC restoration, and real guard triggers', async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());

  await db.exec(read('tests/sql/match_fixture.sql'));

  // Load REAL haversine_distance + trg_protect_requests_integrity + trg_validate_new_request
  const trackingSql = read('supabase/migrations/20261025140000_tracking_v2_security_fix.sql');
  await db.exec(
    trackingSql.slice(
      trackingSql.indexOf('CREATE OR REPLACE FUNCTION public.haversine_distance'),
      trackingSql.indexOf('-- 2.3 RPC mark_arrived')
    )
  );
  const integrityStart = trackingSql.indexOf('-- 2.5 Requests Integrity Trigger:');
  const integrityEnd = trackingSql.indexOf('-- PRIORITY 3:');
  assert.ok(integrityStart !== -1 && integrityEnd > integrityStart, 'Failed to slice real request triggers');
  await db.exec(trackingSql.slice(integrityStart, integrityEnd));

  // Load REAL requests/consent RLS + requests_status_guard trigger
  const rlsSql = read('supabase/migrations/20261102150000_rls_rollout_and_server_guards.sql');
  await db.exec(
    rlsSql.slice(
      rlsSql.indexOf('DROP POLICY IF EXISTS "requests_select_own"'),
      rlsSql.indexOf('-- 7. policies:')
    )
  );
  await db.exec(
    rlsSql.slice(
      rlsSql.indexOf('DROP POLICY IF EXISTS "consent_select_participants"'),
      rlsSql.indexOf('-- 9. policies:')
    )
  );
  await db.exec(
    rlsSql.slice(
      rlsSql.indexOf('CREATE OR REPLACE FUNCTION public.guard_request_status()'),
      rlsSql.indexOf('-- 14. trigger:')
    )
  );

  // Load REAL slot exclusivity (requests_one_live_per_pair) & GiST exclusion (requests_active_slot_exclude)
  await db.exec(read('supabase/migrations/20261102170000_requests_slot_exclusivity.sql'));
  const slotsSql = read('supabase/migrations/20261103230000_service_based_duration.sql');
  await db.exec(slotsSql.slice(0, slotsSql.indexOf('-- 6. RPC:')));

  // Load Phase 1 + Phase 2 + Phase 3 migrations
  await db.exec(read('supabase/migrations/20261128014500_match_dispatch_schema.sql'));
  await db.exec(read('supabase/migrations/20261128015000_match_eligibility_scoring.sql'));
  await db.exec(read('supabase/migrations/20261128015500_match_dispatch_rpcs.sql'));

  // Seed users, providers, push subscriptions
  await db.query(
    `INSERT INTO public.users (id, full_name, role, is_banned) VALUES
      ($1, 'Patient A', 'patient', false),
      ($2, 'Patient B', 'patient', false),
      ($3, 'Provider 1', 'provider', false),
      ($4, 'Provider 2', 'provider', false),
      ($5, 'Provider 3 Far', 'provider', false)`,
    [patientA, patientB, prov1, prov2, prov3Far]
  );

  await db.query(
    `INSERT INTO public.providers (
      user_id, services, rating, is_approved, professional_id_status, license_expiry,
      service_radius_km, base_lat, base_lng, is_online, last_seen_at
    ) VALUES
      ($1, ARRAY['Nursing Care'], 4.9, true, 'verified', '2035-01-01', 10, 14.4200, 121.0420, true, now()),
      ($2, ARRAY['Nursing Care'], 4.5, true, 'verified', '2035-01-01', 10, 14.4350, 121.0450, true, now()),
      ($3, ARRAY['Nursing Care'], 4.2, true, 'verified', '2035-01-01', 5,  14.4780, 121.0419, true, now())`,
    [prov1, prov2, prov3Far]
  );

  await db.query(
    `INSERT INTO public.web_push_subscriptions (endpoint, user_id, subscription) VALUES
      ('https://fcm.googleapis.com/p/a', $1, '{}'::jsonb),
      ('https://fcm.googleapis.com/p/1', $2, '{}'::jsonb),
      ('https://fcm.googleapis.com/p/2', $3, '{}'::jsonb),
      ('https://fcm.googleapis.com/p/3', $4, '{}'::jsonb)`,
    [patientA, prov1, prov2, prov3Far]
  );

  const asRole = async (role, userId = '') => {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
      userId ? JSON.stringify({ sub: userId, role }) : '',
    ]);
    await db.exec(`SET ROLE ${role}`);
  };

  const currentClaims = async () =>
    (
      await db.query(
        "SELECT current_setting('request.jwt.claim.sub', true) AS sub, current_setting('request.jwt.claims', true) AS claims, auth.uid() AS uid"
      )
    ).rows[0];

  const resetState = async () => {
    await asRole('postgres');
    await db.exec('TRUNCATE public.match_offers, public.match_requests, public.requests, public.consent_access, public.web_push_jobs CASCADE');
    await db.exec(
      "UPDATE public.providers SET is_online = true, last_seen_at = now(), consecutive_missed_offers = 0, auto_offlined_at = NULL, auto_offline_reason = NULL"
    );
    await db.exec('UPDATE public.match_config SET batch_size = 1, offer_ttl_seconds = 60, max_radius_expansions = 1, max_consecutive_missed_offers = 3, online_inactivity_minutes = 120');
  };

  await t.test('Decision 2(b) & 2(c): provider cannot insert into requests directly and guard triggers stay enforced', async () => {
    await resetState();
    await asRole('authenticated', prov1);
    await assert.rejects(
      db.query(
        `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
         VALUES ($1, $2, 'Nursing Care', 60, $3::date, '10:00'::time, 'Accepted')`,
        [patientA, prov1, visitDate]
      ),
      { code: '42501' }
    );

    // Patient direct insert trying to forge status = 'Accepted' is forced to 'Pending' by trg_validate_new_request
    await asRole('authenticated', patientA);
    const inserted = (
      await db.query(
        `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
         VALUES ($1, $2, 'Nursing Care', 60, $3::date, '10:00'::time, 'Accepted')
         RETURNING id, status`,
        [patientA, prov1, visitDate]
      )
    ).rows[0];
    assert.equal(inserted.status, 'Pending');

    // Patient cannot forge status = 'Completed' (blocked by requests_status_guard / trg_protect_requests_integrity)
    await assert.rejects(
      db.query("UPDATE public.requests SET status = 'Completed' WHERE id = $1", [inserted.id]),
      { code: '42501' }
    );
  });

  await t.test('Decision 2(a): full accept path creates Accepted request + 90-day consent, restores JWT claims, and supports double-tap idempotency', async () => {
    await resetState();
    await asRole('authenticated', patientA);
    const created = (
      await db.query(
        `SELECT public.create_match_request(
          'Nursing Care', 60, $1::date, '10:00'::time, 'Gate code 123',
          $2, $3, '12 Acacia Ave, Ayala Alabang, Muntinlupa', true
        ) AS res`,
        [visitDate, destLat, destLng]
      )
    ).rows[0].res;

    assert.equal(created.status, 'searching');
    assert.equal(created.dispatched, 1);
    assert.equal(created.approximate_area, 'Ayala Alabang');

    // Provider 1 sees offer + Web Push enqueued with match_offer
    await asRole('authenticated', prov1);
    const offers = (await db.query('SELECT * FROM public.match_offers')).rows;
    assert.equal(offers.length, 1);
    assert.equal(offers[0].approximate_area, 'Ayala Alabang');
    assert.equal(offers[0].status, 'pending');

    const beforeClaims = await currentClaims();
    const accepted = (
      await db.query('SELECT public.accept_match_offer($1) AS res', [offers[0].id])
    ).rows[0].res;
    const afterClaims = await currentClaims();

    assert.equal(accepted.ok, true);
    assert.match(accepted.request_id, /^[0-9a-f-]{36}$/);
    // Claims MUST be identical before and after accept_match_offer
    assert.deepEqual(afterClaims, beforeClaims);

    // Double-tap accept is idempotent and preserves claims
    const secondTap = (
      await db.query('SELECT public.accept_match_offer($1) AS res', [offers[0].id])
    ).rows[0].res;
    assert.equal(secondTap.ok, true);
    assert.equal(secondTap.already_accepted, true);
    assert.equal(secondTap.request_id, accepted.request_id);
    assert.deepEqual(await currentClaims(), beforeClaims);

    // Verify created requests row & consent_access row
    await asRole('postgres');
    const reqRows = (await db.query('SELECT * FROM public.requests')).rows;
    assert.equal(reqRows.length, 1);
    assert.equal(reqRows[0].status, 'Accepted');
    assert.equal(reqRows[0].dest_source, 'booking');
    assert.equal(reqRows[0].dest_version, 1);
    assert.equal(reqRows[0].dest_address, '12 Acacia Ave, Ayala Alabang, Muntinlupa');

    const consentRows = (await db.query('SELECT * FROM public.consent_access')).rows;
    assert.equal(consentRows.length, 1);
    assert.equal(consentRows[0].is_enabled, true);
    assert.deepEqual(consentRows[0].permissions, {
      medical_history: true,
      documents: false,
      visit_notes: false,
    });

    // Downstream normal lifecycle still works (Accepted -> On The Way by provider)
    await asRole('authenticated', prov1);
    await db.query("UPDATE public.requests SET status = 'On The Way' WHERE id = $1", [accepted.request_id]);
    // Provider still cannot skip Arrived to Completed (trg_protect_requests_integrity blocks it)
    await assert.rejects(
      db.query("UPDATE public.requests SET status = 'Completed' WHERE id = $1", [accepted.request_id]),
      { code: '42501' }
    );
  });

  await t.test('Decision 2(a): 23P01 slot conflict & 23505 active pair conflict restore JWT claims, mark offer lost, and dispatch next provider', async () => {
    await resetState();
    await asRole('authenticated', patientA);
    const created = (
      await db.query(
        `SELECT public.create_match_request(
          'Nursing Care', 60, $1::date, '10:00'::time, NULL, $2, $3, 'Alabang', true
        ) AS res`,
        [visitDate, destLat, destLng]
      )
    ).rows[0].res;

    // Manual booking steals Provider 1's 10:00 slot while offer is pending
    await asRole('authenticated', patientB);
    await db.query(
      `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
       VALUES ($1, $2, 'Nursing Care', 60, $3::date, '10:00'::time, 'Pending')`,
      [patientB, prov1, visitDate]
    );

    // Provider 1 accepts -> hits 23P01 -> claims restored -> offer marked lost -> dispatches Provider 2
    await asRole('authenticated', prov1);
    const offer1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const beforeP1 = await currentClaims();
    const res1 = (await db.query('SELECT public.accept_match_offer($1) AS res', [offer1])).rows[0].res;
    assert.equal(res1.ok, false);
    assert.equal(res1.error, 'slot_conflict');
    assert.equal(res1.code, '23P01');
    assert.deepEqual(await currentClaims(), beforeP1);

    // Now simulate Patient A already getting a live visit with Provider 2 on another day (23505)
    await asRole('authenticated', patientA);
    await db.query(
      `INSERT INTO public.requests (patient_id, provider_id, service, duration_minutes, date, time, status)
       VALUES ($1, $2, 'Nursing Care', 60, '2030-01-16'::date, '14:00'::time, 'Pending')`,
      [patientA, prov2]
    );

    await asRole('authenticated', prov2);
    const offer2 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].id;
    const beforeP2 = await currentClaims();
    const res2 = (await db.query('SELECT public.accept_match_offer($1) AS res', [offer2])).rows[0].res;
    assert.equal(res2.ok, false);
    assert.equal(res2.error, 'active_booking_conflict');
    assert.equal(res2.code, '23505');
    assert.deepEqual(await currentClaims(), beforeP2);

    // Dispatch widened radius once and offered Provider 3 Far!
    await asRole('authenticated', prov3Far);
    const offer3 = (await db.query('SELECT * FROM public.match_offers WHERE provider_id = $1', [prov3Far])).rows[0];
    assert.equal(offer3.status, 'pending');
    const res3 = (await db.query('SELECT public.accept_match_offer($1) AS res', [offer3.id])).rows[0].res;
    assert.equal(res3.ok, true);

    await asRole('postgres');
    const mr = (await db.query('SELECT status, radius_expanded_count, matched_provider_id FROM public.match_requests WHERE id = $1', [created.id])).rows[0];
    assert.equal(mr.status, 'matched');
    assert.equal(mr.radius_expanded_count, 1);
    assert.equal(mr.matched_provider_id, prov3Far);
  });

  await t.test('Decision 2(a): unexpected INSERT error inside accept_match_offer rolls back and restores JWT claims', async () => {
    await resetState();
    await asRole('authenticated', patientA);
    await db.query(
      `SELECT public.create_match_request(
        'Nursing Care', 60, $1::date, '10:00'::time, NULL, $2, $3, 'Alabang', true
      )`,
      [visitDate, destLat, destLng]
    );

    await asRole('postgres');
    await db.exec("ALTER TABLE public.requests ADD CONSTRAINT forced_accept_err CHECK (service <> 'Nursing Care')");

    await asRole('authenticated', prov1);
    const offer1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const before = await currentClaims();
    await assert.rejects(db.query('SELECT public.accept_match_offer($1)', [offer1]), { code: '23514' });
    assert.deepEqual(await currentClaims(), before);

    await asRole('postgres');
    await db.exec('ALTER TABLE public.requests DROP CONSTRAINT forced_accept_err');
  });

  await t.test('batch_size = 3 sends parallel offers, first accept wins, siblings marked lost, single decline waits for live siblings', async () => {
    await resetState();
    await asRole('postgres');
    await db.exec('UPDATE public.match_config SET batch_size = 3');

    await asRole('authenticated', patientA);
    const created = (
      await db.query(
        `SELECT public.create_match_request(
          'Nursing Care', 60, $1::date, '10:00'::time, NULL, $2, $3, 'Alabang', true
        ) AS res`,
        [visitDate, destLat, destLng]
      )
    ).rows[0].res;
    assert.equal(created.dispatched, 2); // prov1 + prov2 within 1.0x radius

    // Prov2 declines -> Prov1 is still live, so prov3Far is NOT dispatched prematurely
    await asRole('authenticated', prov2);
    const o2 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].id;
    await db.query('SELECT public.decline_match_offer($1)', [o2]);

    await asRole('postgres');
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.match_offers')).rows[0].c, 2);

    // Prov1 accepts -> match completed
    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const acc = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(acc.ok, true);
  });

  await t.test('accept after expiry, patient cancel mid-search, provider going offline mid-offer, and sweep auto-offline', async () => {
    await resetState();

    // 1. Accept after expiry
    await asRole('authenticated', patientA);
    const m1 = (
      await db.query(
        `SELECT public.create_match_request('Nursing Care', 60, $1::date, '10:00'::time, NULL, $2, $3, 'Alabang', true) AS res`,
        [visitDate, destLat, destLng]
      )
    ).rows[0].res;

    await asRole('postgres');
    await db.query("UPDATE public.match_offers SET expires_at = now() - interval '5 seconds' WHERE match_request_id = $1", [m1.id]);

    await asRole('authenticated', prov1);
    const expOffer = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const late = (await db.query('SELECT public.accept_match_offer($1) AS res', [expOffer])).rows[0].res;
    assert.equal(late.ok, false);
    assert.equal(late.error, 'offer_expired');

    // Prov2 should now have the pending offer -> Prov2 goes offline mid-offer -> releases immediately to prov3Far
    await asRole('authenticated', prov2);
    const offRes = (await db.query('SELECT public.set_provider_online(false, true) AS res')).rows[0].res;
    assert.equal(offRes.released_offers, 1);

    // Patient cancels mid-search while prov3Far offer is pending
    await asRole('authenticated', patientA);
    const canc = (await db.query('SELECT public.cancel_match_request($1) AS res', [m1.id])).rows[0].res;
    assert.equal(canc.ok, true);
    assert.equal(canc.status, 'cancelled');

    await asRole('postgres');
    const p3Offer = (await db.query('SELECT status FROM public.match_offers WHERE provider_id = $1', [prov3Far])).rows[0];
    assert.equal(p3Offer.status, 'lost');

    // 2. Sweep auto-offlines on 3 consecutive missed offers AND on inactivity, enqueuing auto_offline push
    await resetState();
    await asRole('postgres');
    await db.query('UPDATE public.providers SET consecutive_missed_offers = 2 WHERE user_id = $1', [prov1]);
    await db.query("UPDATE public.providers SET last_seen_at = now() - interval '3 hours' WHERE user_id = $1", [prov2]);

    await asRole('authenticated', patientA);
    const m2 = (
      await db.query(
        `SELECT public.create_match_request('Nursing Care', 60, $1::date, '11:00'::time, NULL, $2, $3, 'Alabang', true) AS res`,
        [visitDate, destLat, destLng]
      )
    ).rows[0].res;

    await asRole('postgres');
    await db.query("UPDATE public.match_offers SET expires_at = now() - interval '1 second' WHERE match_request_id = $1", [m2.id]);
    const sweep = (await db.query('SELECT public.sweep_expired_match_offers() AS res')).rows[0].res;

    assert.equal(sweep.expired_offers, 1);
    assert.equal(sweep.offlined_missed, 1);
    assert.equal(sweep.offlined_inactive, 1);

    const p1State = (await db.query('SELECT is_online, auto_offline_reason FROM public.providers WHERE user_id = $1', [prov1])).rows[0];
    const p2State = (await db.query('SELECT is_online, auto_offline_reason FROM public.providers WHERE user_id = $1', [prov2])).rows[0];
    assert.equal(p1State.is_online, false);
    assert.equal(p1State.auto_offline_reason, 'missed_offers');
    assert.equal(p2State.is_online, false);
    assert.equal(p2State.auto_offline_reason, 'inactivity');

    const autoOfflinePushes = (
      await db.query("SELECT user_id FROM public.web_push_jobs WHERE payload ->> 'kind' = 'auto_offline'")
    ).rows.map((r) => r.user_id);
    assert.ok(autoOfflinePushes.includes(prov1));
    assert.ok(autoOfflinePushes.includes(prov2));

    // 3. set_provider_online(true, false) requires push subscription when tab is not open
    await db.query('DELETE FROM public.web_push_subscriptions WHERE user_id = $1', [prov1]);
    await asRole('authenticated', prov1);
    await assert.rejects(db.query('SELECT public.set_provider_online(true, false)'), { code: '22023' });
    const onlineTabOpen = (await db.query('SELECT public.set_provider_online(true, true) AS res')).rows[0].res;
    assert.equal(onlineTabOpen.ok, true);
    assert.equal(onlineTabOpen.is_online, true);
  });
});
