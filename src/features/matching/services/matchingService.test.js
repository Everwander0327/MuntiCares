import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  setProviderOnline,
  heartbeatProviderPresence,
  acceptMatchOffer,
  declineMatchOffer,
  getMatchableServices,
  createMatchRequest,
  cancelMatchRequest,
} from './matchingService';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from } }));

describe('matchingService RPC contracts', () => {
  beforeEach(() => vi.resetAllMocks());

  it('routes every write exclusively through SECURITY DEFINER RPCs with normalized arguments', async () => {
    rpc.mockResolvedValue({ data: { ok: true }, error: null });

    await setProviderOnline(true, { tabOpen: true });
    expect(rpc).toHaveBeenLastCalledWith('set_provider_online', {
      p_is_online: true,
      p_tab_open: true,
    });

    await heartbeatProviderPresence();
    expect(rpc).toHaveBeenLastCalledWith('heartbeat_provider_presence');

    await acceptMatchOffer('offer-1');
    expect(rpc).toHaveBeenLastCalledWith('accept_match_offer', { p_offer_id: 'offer-1' });

    await declineMatchOffer('offer-1');
    expect(rpc).toHaveBeenLastCalledWith('decline_match_offer', { p_offer_id: 'offer-1' });

    await getMatchableServices();
    expect(rpc).toHaveBeenLastCalledWith('get_matchable_services');

    await createMatchRequest({
      service: 'Nursing Care',
      durationMinutes: 60,
      date: '2030-01-15',
      time: '09:30',
      notes: '',
      destination: { lat: 14.42, lng: 121.04, address: 'Alabang' },
      consent: true,
    });
    expect(rpc).toHaveBeenLastCalledWith('create_match_request', {
      p_service: 'Nursing Care',
      p_duration_minutes: 60,
      p_date: '2030-01-15',
      p_time: '09:30:00',
      p_notes: null,
      p_dest_lat: 14.42,
      p_dest_lng: 121.04,
      p_dest_address: 'Alabang',
      p_consent: true,
    });

    await cancelMatchRequest('mr-1');
    expect(rpc).toHaveBeenLastCalledWith('cancel_match_request', { p_match_request_id: 'mr-1' });

    expect(from).not.toHaveBeenCalled();
  });

  it('propagates RPC errors cleanly', async () => {
    const err = { code: '42501', message: 'Authentication required' };
    rpc.mockResolvedValue({ data: null, error: err });
    await expect(acceptMatchOffer('offer-1')).rejects.toBe(err);
  });
});
