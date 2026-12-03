import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const rpcMock = vi.fn();
const fromMock = vi.fn();
const mockChannel = {
  on: vi.fn(() => mockChannel),
  subscribe: vi.fn((cb) => {
    if (typeof cb === 'function') setTimeout(() => cb('SUBSCRIBED'), 0);
    return mockChannel;
  }),
  send: vi.fn().mockResolvedValue({}),
};

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    channel: vi.fn(() => mockChannel),
    removeChannel: vi.fn().mockResolvedValue('ok'),
  },
}));

const { startLocationWatch } = await import('../services/locationSource');
const { savePatientCoords } = await import('../services/geocoding');
const {
  prepareTrackingDestination,
  updateTrackingDestination,
  markVisitArrived,
  formatArrivalFailure,
  subscribeToProvider,
  startPublishing,
} = await import('../services/trackingService');

describe('Tracking error sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('locationSource.js', () => {
    it('does not leak dev commands when window.isSecureContext is false', async () => {
      vi.stubGlobal('navigator', { geolocation: { watchPosition: vi.fn(), getCurrentPosition: vi.fn() } });
      vi.stubGlobal('window', { isSecureContext: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });

      const onError = vi.fn();
      await startLocationWatch(vi.fn(), onError);

      expect(onError).toHaveBeenCalledTimes(1);
      const err = onError.mock.calls[0][0];
      expect(err.code).toBe('HTTPS_REQUIRED');
      expect(err.message).toBe('Live location requires a secure (HTTPS) connection.');
      expect(err.message).not.toContain('npm run dev:https');
    });

    it('maps geolocation unsupported and position errors without OS/browser raw text', async () => {
      vi.stubGlobal('navigator', {});
      const onUnsupported = vi.fn();
      await startLocationWatch(vi.fn(), onUnsupported);
      expect(onUnsupported.mock.calls[0][0].code).toBe('GEO_UNSUPPORTED');
      expect(onUnsupported.mock.calls[0][0].message).toBe('Location services are not supported on this browser or device.');

      const watchPosition = vi.fn((_ok, fail) => {
        fail({ code: 2, message: 'CoreLocationProvider: kCLErrorLocationUnknown', PERMISSION_DENIED: 1 });
        return 1;
      });
      vi.stubGlobal('navigator', {
        geolocation: { watchPosition, getCurrentPosition: vi.fn(), clearWatch: vi.fn() },
      });
      vi.stubGlobal('window', { isSecureContext: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });

      const onError = vi.fn();
      const stop = await startLocationWatch(vi.fn(), onError);
      await stop();

      expect(onError).toHaveBeenCalledTimes(1);
      const err = onError.mock.calls[0][0];
      expect(err.code).toBe(2);
      expect(err.message).not.toContain('CoreLocationProvider');
      expect(err.message).not.toContain('Windows Location service');
      expect(err.message).toBe('Location is currently unavailable. Turn on GPS or device location services and try again.');
    });
  });

  describe('trackingService.js', () => {
    it('sanitizes prepareTrackingDestination and updateTrackingDestination RPC errors', async () => {
      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { code: '42501', message: 'Only the patient can update the visit destination' },
      });
      await expect(updateTrackingDestination('req-1', { lat: 14.4, lng: 121.0 })).rejects.toThrow(
        'Only the patient can change the visit address.'
      );

      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { code: 'XX000', message: 'relation "public.requests" violates internal constraint' },
      });
      await expect(prepareTrackingDestination('req-1')).rejects.toThrow(
        'Unable to read your GPS location right now. Please try again.'
      );
    });

    it('sanitizes markVisitArrived RPC errors and formatArrivalFailure default fallback', async () => {
      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { code: 'PGRST301', message: 'JWT expired' },
      });
      const res = await markVisitArrived('req-1');
      expect(res.ok).toBe(false);
      expect(res.message).toBe('Your session expired. Please sign in again.');

      const formatted = formatArrivalFailure(
        { ok: false, reason: 'unexpected_sql_failure', message: 'pq: syntax error at or near "FROM"' },
        'en'
      );
      expect(formatted).toBe('Arrival could not be recorded. Check your connection and try again.');
      expect(formatted).not.toContain('syntax error');
    });

    it('sanitizes subscribeToProvider refresh() errors before notifying listeners', async () => {
      fromMock.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: { code: '42501', message: 'permission denied for table provider_locations' },
            }),
          }),
        }),
      }));

      const onError = vi.fn();
      const unsub = subscribeToProvider('req-err-1', { onError });
      await new Promise((r) => setTimeout(r, 10));
      unsub();

      expect(onError).toHaveBeenCalled();
      const err = onError.mock.calls[0][0];
      expect(err.message).toBe("You don't have permission to perform this action.");
      expect(err.message).not.toContain('provider_locations');
    });

    it('sanitizes startPublishing 42501 and session_active_elsewhere errors', async () => {
      rpcMock.mockResolvedValueOnce({
        data: null,
        error: { code: '42501', message: 'Not allowed' },
      });

      const onError = vi.fn();
      const pub = await startPublishing({
        requestId: 'req-42501',
        destination: { lat: 14.4, lng: 121.0 },
        onError,
      });
      await pub.stop();

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toBe("You don't have permission to perform this action.");

      rpcMock.mockResolvedValueOnce({
        data: { error: 'session_active_elsewhere', message: 'Raw server detail', last_seen_at: '2026-11-23T12:00:00Z' },
        error: null,
      });

      const onConflict = vi.fn();
      const onErrorConflict = vi.fn();
      const pub2 = await startPublishing({
        requestId: 'req-conflict',
        destination: { lat: 14.4, lng: 121.0 },
        onSessionConflict: onConflict,
        onError: onErrorConflict,
      });
      await pub2.stop();

      expect(onConflict).toHaveBeenCalledTimes(1);
      expect(onConflict.mock.calls[0][0].message).toBe('Live tracking is already running on another device.');
      expect(onErrorConflict.mock.calls[0][0].message).toBe('Live tracking is already running on another device.');
    });
  });

  describe('geocoding.js', () => {
    it('maps invalid coords and DB errors in savePatientCoords', async () => {
      await expect(savePatientCoords('u-1', { lat: 999, lng: 121 })).rejects.toThrow(
        'Please drop a valid pin on the map.'
      );

      fromMock.mockReturnValueOnce({
        update: () => ({
          eq: vi.fn().mockResolvedValue({
            error: { code: '42501', message: 'new row violates row-level security policy for table "patients"' },
          }),
        }),
      });

      await expect(savePatientCoords('u-1', { lat: 14.4, lng: 121.0 })).rejects.toThrow(
        "You don't have permission to perform this action."
      );
    });
  });
});
