/**
 * Phase 6 dedicated SQL edge-case contract suite.
 * Covers all 8 required auto-matching edge cases against the real production
 * requests triggers (trg_validate_new_request, trg_protect_requests_integrity,
 * requests_status_guard) and constraints (requests_active_slot_exclude,
 * requests_one_live_per_pair).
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

test('Phase 6 auto-matching 8 edge cases SQL suite', async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());

  await db.exec(read('tests/sql/match_fixture.sql'));

  const trackingSql = read('supabase/migrations/20261025140000_tracking_v2_security_fix.sql');
  await db.exec(
    trackingSql.slice(
      trackingSql.indexOf('CREATE OR REPLACE FUNCTION public.haversine_distance'),
      trackingSql.indexOf('-- 2.3 RPC mark_arrived')
    )
  );
  await db.exec(
    trackingSql.slice(
      trackingSql.indexOf('-- 2.5 Requests Integrity Trigger:'),
      trackingSql.indexOf('-- PRIORITY 3:')
    )
  );

  const rlsSql = read('supabase/migrations/20261102150000_rls_rollout_and_server_guards.sql');
  await db.exec(
    rlsSql.slice(
      rlsSql.indexOf('DROP POLICY IF EXISTS "providers_select_authenticated"'),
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

  await db.exec(read('supabase/migrations/20261102170000_requests_slot_exclusivity.sql'));
  const slotsSql = read('supabase/migrations/20261103230000_service_based_duration.sql');
  await db.exec(slotsSql.slice(0, slotsSql.indexOf('-- 6. RPC:')));
  await db.exec(read('supabase/migrations/20261115052121_booking_server_validation.sql'));

  await db.exec(read('supabase/migrations/20261128014500_match_dispatch_schema.sql'));
  await db.exec(read('supabase/migrations/20261128015000_match_eligibility_scoring.sql'));
  await db.exec(read('supabase/migrations/20261128015500_match_dispatch_rpcs.sql'));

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
      ('https://fcm.googleapis.com/p/2', $3, '{}'::jsonb)`,
    [patientA, prov1, prov2]
  );

  const asRole = async (role, userId = '') => {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
      userId ? JSON.stringify({ sub: userId, role }) : '',
    ]);
    await db.exec(`SET ROLE ${role}`);
  };

  const reset = async () => {
    await asRole('postgres');
    await db.exec('TRUNCATE public.match_offers, public.match_requests, public.requests, public.consent_access, public.web_push_jobs CASCADE');
    await db.exec("UPDATE public.providers SET is_online = true, last_seen_at = now(), consecutive_missed_offers = 0, auto_offlined_at = NULL, auto_offline_reason = NULL");
    await db.exec('UPDATE public.match_config SET batch_size = 1, offer_ttl_seconds = 60, max_radius_expansions = 1');
  };

  const startSearch = async (time = '10:00') => {
    await asRole('authenticated', patientA);
    return (
      await db.query(
        `SELECT public.create_match_request('Nursing Care', 60, $1::date, $2::time, 'Ring bell', $3, $4, 'Alabang', true) AS res`,
        [visitDate, time, destLat, destLng]
      )
    ).rows[0].res;
  };

  await t.test('Edge Case 1: two providers accepting at once -> exactly one wins, second rejected with zero duplicate requests', async () => {
    await reset();
    await asRole('postgres');
    await db.exec('UPDATE public.match_config SET batch_size = 3');

    const mr = await startSearch();
    assert.equal(mr.dispatched, 2);

    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const r1 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(r1.ok, true);

    await asRole('authenticated', prov2);
    const o2 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].id;
    const r2 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o2])).rows[0].res;
    assert.equal(r2.ok, false);
    assert.equal(r2.error, 'request_no_longer_searching');
    assert.equal(r2.match_status, 'matched');

    await asRole('postgres');
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.requests')).rows[0].c, 1);
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.consent_access')).rows[0].c, 1);
    assert.equal(
      (await db.query('SELECT status FROM public.match_offers WHERE id = $1', [o2])).rows[0].status,
      'lost'
    );
  });

  await t.test('Edge Case 2: accept after expiry -> rejected server-side via expires_at and advances dispatch', async () => {
    await reset();
    const mr = await startSearch();

    await asRole('postgres');
    await db.query("UPDATE public.match_offers SET expires_at = now() - interval '2 seconds' WHERE match_request_id = $1", [mr.id]);

    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const res = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(res.ok, false);
    assert.equal(res.error, 'offer_expired');

    await asRole('postgres');
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.requests')).rows[0].c, 0);
    const nextOffer = (await db.query("SELECT provider_id, status FROM public.match_offers WHERE provider_id = $1", [prov2])).rows[0];
    assert.equal(nextOffer.status, 'pending');
  });

  await t.test('Edge Case 3: double-tap accept -> idempotent return, single request and consent row', async () => {
    await reset();
    await startSearch();

    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const first = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    const second = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(second.already_accepted, true);
    assert.equal(second.request_id, first.request_id);

    await asRole('postgres');
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.requests')).rows[0].c, 1);
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.consent_access')).rows[0].c, 1);
  });

  await t.test('Edge Case 4: patient cancels mid-search -> pending offers lost, late accept blocked, matched cancel ignored', async () => {
    await reset();
    const mr = await startSearch();

    await asRole('authenticated', patientA);
    const cancelRes = (await db.query('SELECT public.cancel_match_request($1) AS res', [mr.id])).rows[0].res;
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.status, 'cancelled');

    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const lateAcc = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(lateAcc.ok, false);
    assert.equal(lateAcc.error, 'request_no_longer_searching');

    await asRole('postgres');
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.requests')).rows[0].c, 0);

    // Cancelling an already matched request returns not_searching without overwriting matched
    const mr2 = await startSearch('11:00');
    await asRole('authenticated', prov1);
    const o2 = (await db.query('SELECT id FROM public.match_offers WHERE match_request_id = $1', [mr2.id])).rows[0].id;
    await db.query('SELECT public.accept_match_offer($1)', [o2]);
    await asRole('authenticated', patientA);
    const lateCancel = (await db.query('SELECT public.cancel_match_request($1) AS res', [mr2.id])).rows[0].res;
    assert.equal(lateCancel.ok, false);
    assert.equal(lateCancel.status, 'matched');
  });

  await t.test('Edge Case 5: provider goes offline mid-offer -> releases offer immediately and advances dispatch', async () => {
    await reset();
    await startSearch();

    await asRole('authenticated', prov1);
    const offRes = (await db.query('SELECT public.set_provider_online(false, true) AS res')).rows[0].res;
    assert.equal(offRes.ok, true);
    assert.equal(offRes.is_online, false);
    assert.equal(offRes.released_offers, 1);

    await asRole('postgres');
    assert.equal(
      (await db.query('SELECT status FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].status,
      'declined'
    );
    assert.equal(
      (await db.query('SELECT status FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].status,
      'pending'
    );
  });

  await t.test('Edge Case 6: manual booking steals slot mid-offer (23P01) -> offer lost, zero consent leaked, advances to next provider', async () => {
    await reset();
    await startSearch();

    // Patient B manually books prov1 at 10:30 (overlaps 10:00-11:00) via real book_visit_with_consent
    await asRole('authenticated', patientB);
    await db.query(
      `SELECT public.book_visit_with_consent($1, 'Nursing Care', 60, $2::date, '10:30'::time, NULL, $3, $4, 'Alabang')`,
      [prov1, visitDate, destLat, destLng]
    );

    // Prov1 tries to accept pending match offer -> 23P01 caught cleanly -> dispatches prov2
    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const res1 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(res1.ok, false);
    assert.equal(res1.error, 'slot_conflict');
    assert.equal(res1.code, '23P01');

    await asRole('postgres');
    // Zero consent_access created for Patient A <-> Prov1
    assert.equal(
      (await db.query('SELECT count(*)::int AS c FROM public.consent_access WHERE patient_id = $1 AND provider_id = $2', [patientA, prov1])).rows[0].c,
      0
    );

    // Prov2 received next offer and accepts cleanly
    await asRole('authenticated', prov2);
    const o2 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].id;
    const res2 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o2])).rows[0].res;
    assert.equal(res2.ok, true);
  });

  await t.test('Edge Case 7: no providers available -> widens once, expires, and notifies patient via Web Push', async () => {
    await reset();
    await asRole('postgres');
    await db.exec('UPDATE public.providers SET is_online = false');

    const res = await startSearch();
    assert.equal(res.status, 'expired');
    assert.equal(res.dispatched, 0);

    await asRole('postgres');
    const mr = (await db.query('SELECT status, radius_expanded_count, expired_at FROM public.match_requests WHERE id = $1', [res.id])).rows[0];
    assert.equal(mr.status, 'expired');
    assert.equal(mr.radius_expanded_count, 1);
    assert.ok(mr.expired_at !== null);

    const push = (
      await db.query("SELECT user_id, payload ->> 'kind' AS kind FROM public.web_push_jobs WHERE user_id = $1", [patientA])
    ).rows;
    assert.equal(push.length, 1);
    assert.equal(push[0].kind, 'match_expired');
  });

  await t.test('Edge Case 8: patient already has active visit with matched provider (23505) -> offer lost and dispatch continues', async () => {
    await reset();
    await startSearch();

    // Patient A manually books Prov1 on another day while Prov1's offer is pending
    await asRole('authenticated', patientA);
    await db.query(
      `SELECT public.book_visit_with_consent($1, 'Nursing Care', 60, '2030-01-16'::date, '14:00'::time, NULL, $2, $3, 'Alabang')`,
      [prov1, destLat, destLng]
    );

    // Prov1 tries to accept -> hits 23505 on requests_one_live_per_pair -> offer lost -> prov2 offered
    await asRole('authenticated', prov1);
    const o1 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov1])).rows[0].id;
    const res1 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o1])).rows[0].res;
    assert.equal(res1.ok, false);
    assert.equal(res1.error, 'active_booking_conflict');
    assert.equal(res1.code, '23505');

    await asRole('authenticated', prov2);
    const o2 = (await db.query('SELECT id FROM public.match_offers WHERE provider_id = $1', [prov2])).rows[0].id;
    const res2 = (await db.query('SELECT public.accept_match_offer($1) AS res', [o2])).rows[0].res;
    assert.equal(res2.ok, true);
  });
});
