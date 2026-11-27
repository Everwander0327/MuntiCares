/**
 * Phase 1 SQL contract tests: schema, constraints, defaults, and RLS isolation
 * for providers additions, match_config, match_requests, and match_offers.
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
const providerA = '33333333-3333-4333-8333-333333333333';
const providerB = '44444444-4444-4444-8444-444444444444';
const adminUser = '55555555-5555-4555-8555-555555555555';

test('Phase 1 match dispatch schema, constraints, and RLS contract', async (t) => {
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());

  await db.exec(read('tests/sql/match_fixture.sql'));
  await db.exec(read('supabase/migrations/20261128014500_match_dispatch_schema.sql'));

  await db.query(
    `INSERT INTO public.users (id, full_name, role) VALUES
      ($1, 'Patient A', 'patient'),
      ($2, 'Patient B', 'patient'),
      ($3, 'Provider A', 'provider'),
      ($4, 'Provider B', 'provider'),
      ($5, 'Admin', 'admin')`,
    [patientA, patientB, providerA, providerB, adminUser]
  );
  await db.query(
    `INSERT INTO public.providers (user_id, services, is_approved, professional_id_status, base_lat, base_lng)
     VALUES ($1, ARRAY['Nursing Care'], true, 'verified', 14.41, 121.04),
            ($2, ARRAY['Elderly Care'], true, 'verified', 14.42, 121.05)`,
    [providerA, providerB]
  );

  const asRole = async (role, userId = '') => {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
      userId ? JSON.stringify({ sub: userId }) : '',
    ]);
    await db.exec(`SET ROLE ${role}`);
  };

  await t.test('providers defaults and working_hours constraint apply cleanly', async () => {
    await asRole('postgres');
    const row = (
      await db.query(
        'SELECT is_online, last_seen_at, working_hours, consecutive_missed_offers, auto_offlined_at, auto_offline_reason FROM public.providers WHERE user_id = $1',
        [providerA]
      )
    ).rows[0];

    assert.equal(row.is_online, false);
    assert.equal(row.last_seen_at, null);
    assert.deepEqual(row.working_hours, { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00' });
    assert.equal(row.consecutive_missed_offers, 0);
    assert.equal(row.auto_offlined_at, null);
    assert.equal(row.auto_offline_reason, null);

    await assert.rejects(
      db.query(
        "UPDATE public.providers SET auto_offline_reason = 'bogus' WHERE user_id = $1",
        [providerA]
      ),
      { code: '23514' }
    );
  });

  await t.test('match_config is single-row, seeded with defaults, and admin-writable only', async () => {
    await asRole('postgres');
    const cfg = (await db.query('SELECT * FROM public.match_config')).rows[0];
    assert.equal(Number(cfg.weight_proximity), 0.3);
    assert.equal(Number(cfg.weight_continuity), 0.25);
    assert.equal(Number(cfg.weight_rating), 0.15);
    assert.equal(Number(cfg.weight_skill_match), 0.15);
    assert.equal(Number(cfg.weight_acceptance_rate), 0.1);
    assert.equal(Number(cfg.weight_workload_fairness), 0.05);
    assert.equal(cfg.batch_size, 1);
    assert.equal(cfg.offer_ttl_seconds, 60);
    assert.equal(cfg.online_inactivity_minutes, 120);
    assert.equal(cfg.max_consecutive_missed_offers, 3);

    // Weights not summing to 1 must fail
    await assert.rejects(
      db.query('UPDATE public.match_config SET weight_proximity = 0.90'),
      { code: '23514' }
    );

    // Non-admin authenticated user can read but cannot update (0 rows affected by RLS)
    await asRole('authenticated', patientA);
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.match_config')).rows[0].c, 1);
    const updatedByPatient = await db.query(
      'UPDATE public.match_config SET offer_ttl_seconds = 45 RETURNING offer_ttl_seconds'
    );
    assert.equal(updatedByPatient.rows.length, 0);

    // Admin can update
    await asRole('authenticated', adminUser);
    const updatedByAdmin = await db.query(
      'UPDATE public.match_config SET offer_ttl_seconds = 45 RETURNING offer_ttl_seconds'
    );
    assert.equal(updatedByAdmin.rows[0].offer_ttl_seconds, 45);
    await db.query('UPDATE public.match_config SET offer_ttl_seconds = 60');

    // Anon denied
    await asRole('anon');
    await assert.rejects(db.query('SELECT * FROM public.match_config'), { code: '42501' });
  });

  await t.test('match_requests and match_offers enforce strict RLS and block direct client writes', async () => {
    await asRole('postgres');
    const reqId = (
      await db.query(
        `INSERT INTO public.match_requests
          (patient_id, service, duration_minutes, visit_date, visit_time, dest_lat, dest_lng, dest_address, approximate_area)
         VALUES ($1, 'Nursing Care', 60, '2030-01-15', '10:00', 14.41, 121.04, '123 Secret St, Alabang', 'Alabang')
         RETURNING id`,
        [patientA]
      )
    ).rows[0].id;

    // Second concurrent searching match_request for same patient rejected (23505)
    await assert.rejects(
      db.query(
        `INSERT INTO public.match_requests
          (patient_id, service, duration_minutes, visit_date, visit_time, dest_lat, dest_lng)
         VALUES ($1, 'Nursing Care', 60, '2030-01-16', '10:00', 14.41, 121.04)`,
        [patientA]
      ),
      { code: '23505' }
    );

    const offerId = (
      await db.query(
        `INSERT INTO public.match_offers
          (match_request_id, provider_id, service, duration_minutes, visit_date, visit_time, approximate_area, distance_km, score, score_breakdown, expires_at)
         VALUES ($1, $2, 'Nursing Care', 60, '2030-01-15', '10:00', 'Alabang', 1.25, 0.85, '{"proximity":0.9}'::jsonb, now() + interval '60 seconds')
         RETURNING id`,
        [reqId, providerA]
      )
    ).rows[0].id;

    // Duplicate offer for same (match_request_id, provider_id) rejected (23505)
    await assert.rejects(
      db.query(
        `INSERT INTO public.match_offers
          (match_request_id, provider_id, service, duration_minutes, visit_date, visit_time, approximate_area, distance_km, score, expires_at)
         VALUES ($1, $2, 'Nursing Care', 60, '2030-01-15', '10:00', 'Alabang', 1.25, 0.85, now() + interval '60 seconds')`,
        [reqId, providerA]
      ),
      { code: '23505' }
    );

    // Patient A sees own match_request, sees zero match_offers, cannot write directly
    await asRole('authenticated', patientA);
    assert.equal((await db.query('SELECT id FROM public.match_requests')).rows.length, 1);
    assert.equal((await db.query('SELECT id FROM public.match_offers')).rows.length, 0);
    await assert.rejects(
      db.query("UPDATE public.match_requests SET status = 'cancelled' WHERE id = $1", [reqId]),
      { code: '42501' }
    );

    // Patient B sees zero match_requests
    await asRole('authenticated', patientB);
    assert.equal((await db.query('SELECT id FROM public.match_requests')).rows.length, 0);

    // Offered Provider A sees own offer ONLY, sees ZERO match_requests (full address hidden), cannot write directly
    await asRole('authenticated', providerA);
    assert.equal((await db.query('SELECT id FROM public.match_requests')).rows.length, 0);
    const providerOffers = (await db.query('SELECT * FROM public.match_offers')).rows;
    assert.equal(providerOffers.length, 1);
    assert.equal(providerOffers[0].id, offerId);
    assert.equal(providerOffers[0].approximate_area, 'Alabang');
    assert.equal('dest_address' in providerOffers[0], false);
    assert.equal('patient_id' in providerOffers[0], false);
    await assert.rejects(
      db.query("UPDATE public.match_offers SET status = 'accepted' WHERE id = $1", [offerId]),
      { code: '42501' }
    );

    // Other Provider B sees zero offers and zero match_requests
    await asRole('authenticated', providerB);
    assert.equal((await db.query('SELECT id FROM public.match_offers')).rows.length, 0);
    assert.equal((await db.query('SELECT id FROM public.match_requests')).rows.length, 0);

    // Anon denied on both tables
    await asRole('anon');
    await assert.rejects(db.query('SELECT * FROM public.match_requests'), { code: '42501' });
    await assert.rejects(db.query('SELECT * FROM public.match_offers'), { code: '42501' });
  });

  await t.test('migration is idempotent on re-run', async () => {
    await asRole('postgres');
    await db.exec(read('supabase/migrations/20261128014500_match_dispatch_schema.sql'));
    assert.equal((await db.query('SELECT count(*)::int AS c FROM public.match_config')).rows[0].c, 1);
  });
});
