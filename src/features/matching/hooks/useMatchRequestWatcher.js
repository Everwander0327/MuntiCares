import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { cancelMatchRequest } from '../services/matchingService';

const WAITING_POLL_MS = 5_000;

export const INITIAL_MATCHED_PROVIDER = {
  name: '',
  avatarUrl: '',
  isVerified: false,
  loaded: false,
};

/**
 * Shared realtime watcher, recovery poller, elapsed clock, matched-provider loader,
 * and cancellation handler for an active patient match_request.
 * Used by both PatientMatchProvider (app shell) and standalone AutoMatchModal.
 */
export function useMatchRequestWatcher({
  enabled = true,
  activeMatch,
  setActiveMatch,
  t,
  onStatusTransition,
}) {
  const [matchedProvider, setMatchedProvider] = useState(INITIAL_MATCHED_PROVIDER);
  const [cancelling, setCancelling] = useState(false);
  const [elapsedNowMs, setElapsedNowMs] = useState(() => Date.now());

  const notifiedMatchIdRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;
  const onStatusTransitionRef = useRef(onStatusTransition);
  onStatusTransitionRef.current = onStatusTransition;

  const resetMatchedProvider = useCallback(() => {
    setMatchedProvider(INITIAL_MATCHED_PROVIDER);
  }, []);

  const fetchMatchedProviderDetails = useCallback(async (providerId) => {
    if (!providerId) {
      setMatchedProvider({ name: '', avatarUrl: '', isVerified: false, loaded: true });
      return;
    }
    setMatchedProvider((prev) => ({ ...prev, loaded: false }));
    try {
      const [userRes, providerRes] = await Promise.all([
        supabase
          .from('users')
          .select('full_name, avatar_url')
          .eq('id', providerId)
          .maybeSingle(),
        supabase
          .from('providers')
          .select('professional_id_status')
          .eq('user_id', providerId)
          .maybeSingle(),
      ]);
      setMatchedProvider({
        name: userRes?.data?.full_name || '',
        avatarUrl: userRes?.data?.avatar_url || '',
        isVerified: providerRes?.data?.professional_id_status === 'verified',
        loaded: true,
      });
    } catch {
      setMatchedProvider({ name: '', avatarUrl: '', isVerified: false, loaded: true });
    }
  }, []);

  const handleMatchRowUpdate = useCallback(
    async (row) => {
      if (!row?.id) return;
      setActiveMatch(row);
      onStatusTransitionRef.current?.(row);

      if (row.status === 'matched') {
        await fetchMatchedProviderDetails(row.matched_provider_id);
        if (notifiedMatchIdRef.current !== row.id) {
          notifiedMatchIdRef.current = row.id;
          toast.success(tRef.current('patient.autoMatch.matchedToast'));
        }
      }
    },
    [setActiveMatch, fetchMatchedProviderDetails]
  );

  // Tick elapsed time from real created_at while searching
  useEffect(() => {
    if (!enabled || activeMatch?.status !== 'searching') return undefined;
    setElapsedNowMs(Date.now());
    const id = window.setInterval(() => setElapsedNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [enabled, activeMatch?.status, activeMatch?.id]);

  // Realtime subscription + visibility/focus recovery + 5s polling while searching
  useEffect(() => {
    const matchId = activeMatch?.id;
    const isWatching = Boolean(enabled && matchId && activeMatch?.status === 'searching');
    if (!isWatching) return undefined;

    const refreshCurrent = async () => {
      try {
        const { data, error } = await supabase
          .from('match_requests')
          .select(
            'id, patient_id, service, duration_minutes, visit_date, visit_time, approximate_area, status, radius_multiplier, radius_expanded_count, dispatch_round, matched_provider_id, matched_request_id, created_at, updated_at, matched_at, expired_at, cancelled_at'
          )
          .eq('id', matchId)
          .maybeSingle();
        if (!error && data) {
          void handleMatchRowUpdate(data);
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    const channel = supabase
      .channel(`patient-match-request-${matchId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'match_requests',
          filter: `id=eq.${matchId}`,
        },
        (payload) => {
          if (payload?.new) void handleMatchRowUpdate(payload.new);
        }
      )
      .subscribe();

    const onRecover = () => {
      if (document.visibilityState === 'visible') void refreshCurrent();
    };
    window.addEventListener('focus', onRecover);
    document.addEventListener('visibilitychange', onRecover);
    const pollId = window.setInterval(onRecover, WAITING_POLL_MS);

    return () => {
      window.removeEventListener('focus', onRecover);
      document.removeEventListener('visibilitychange', onRecover);
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [enabled, activeMatch?.id, activeMatch?.status, handleMatchRowUpdate]);

  const handleCancelSearch = useCallback(async () => {
    if (!activeMatch?.id || cancelling) return;
    setCancelling(true);
    try {
      const res = await cancelMatchRequest(activeMatch.id);
      if (res?.ok) {
        setActiveMatch((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
        onStatusTransitionRef.current?.({ ...activeMatch, status: 'cancelled' });
        toast(tRef.current('patient.autoMatch.cancelledToast'));
      } else if (res?.status === 'matched') {
        void handleMatchRowUpdate({ ...activeMatch, status: 'matched' });
      }
    } catch (err) {
      toast.error(err?.message || tRef.current('patient.autoMatch.cancelErrorToast'));
    } finally {
      setCancelling(false);
    }
  }, [activeMatch, cancelling, setActiveMatch, handleMatchRowUpdate]);

  return {
    matchedProvider,
    resetMatchedProvider,
    cancelling,
    elapsedNowMs,
    setElapsedNowMs,
    handleMatchRowUpdate,
    handleCancelSearch,
  };
}
