import { supabase } from '@/lib/supabase';

export async function getProviderOnlineStatus(providerId) {
  if (!providerId) return null;
  const { data, error } = await supabase
    .from('providers')
    .select('is_online, last_seen_at, auto_offlined_at, auto_offline_reason, is_approved, professional_id_status')
    .eq('user_id', providerId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function setProviderOnline(isOnline, { tabOpen = true } = {}) {
  const { data, error } = await supabase.rpc('set_provider_online', {
    p_is_online: Boolean(isOnline),
    p_tab_open: Boolean(tabOpen),
  });
  if (error) throw error;
  return data;
}

export async function heartbeatProviderPresence() {
  const { data, error } = await supabase.rpc('heartbeat_provider_presence');
  if (error) throw error;
  return data;
}

export async function getPendingMatchOffers(providerId) {
  if (!providerId) return [];
  const { data, error } = await supabase
    .from('match_offers')
    .select(
      'id, match_request_id, provider_id, status, round_number, rank_position, service, duration_minutes, visit_date, visit_time, approximate_area, distance_km, score, score_breakdown, expires_at, created_at'
    )
    .eq('provider_id', providerId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .order('expires_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function acceptMatchOffer(offerId) {
  const { data, error } = await supabase.rpc('accept_match_offer', {
    p_offer_id: offerId,
  });
  if (error) throw error;
  return data;
}

export async function declineMatchOffer(offerId) {
  const { data, error } = await supabase.rpc('decline_match_offer', {
    p_offer_id: offerId,
  });
  if (error) throw error;
  return data;
}

export async function getMatchableServices() {
  const { data, error } = await supabase.rpc('get_matchable_services');
  if (error) throw error;
  return data || [];
}

export async function createMatchRequest({
  service,
  durationMinutes,
  date,
  time,
  notes,
  destination,
  consent = true,
}) {
  const { data, error } = await supabase.rpc('create_match_request', {
    p_service: service,
    p_duration_minutes: durationMinutes,
    p_date: date,
    p_time: time.length === 5 ? `${time}:00` : time,
    p_notes: notes || null,
    p_dest_lat: destination.lat,
    p_dest_lng: destination.lng,
    p_dest_address: destination.address || null,
    p_consent: Boolean(consent),
  });
  if (error) throw error;
  return data;
}

export async function cancelMatchRequest(matchRequestId) {
  const { data, error } = await supabase.rpc('cancel_match_request', {
    p_match_request_id: matchRequestId,
  });
  if (error) throw error;
  return data;
}

export async function getActiveMatchRequest(patientId) {
  if (!patientId) return null;
  const { data, error } = await supabase
    .from('match_requests')
    .select(
      'id, patient_id, service, duration_minutes, visit_date, visit_time, approximate_area, status, radius_multiplier, radius_expanded_count, dispatch_round, matched_provider_id, matched_request_id, created_at, updated_at, matched_at, expired_at, cancelled_at'
    )
    .eq('patient_id', patientId)
    .eq('status', 'searching')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}
