import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  getProviderOnlineStatus,
  setProviderOnline,
  heartbeatProviderPresence,
} from '../services/matchingService';

const HEARTBEAT_INTERVAL_MS = 60_000;

export function useProviderOnlineStatus({ enabled = true } = {}) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const isProvider = Boolean(enabled && user?.id && user?.role === 'provider');
  const [loading, setLoading] = useState(isProvider);
  const [saving, setSaving] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [isEligible, setIsEligible] = useState(false);
  const lastNotifiedOfflineAtRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;

  const notifyAutoOffline = useCallback((autoOfflinedAt, reason) => {
    if (!autoOfflinedAt || lastNotifiedOfflineAtRef.current === autoOfflinedAt) return;
    lastNotifiedOfflineAtRef.current = autoOfflinedAt;
    const msg =
      reason === 'missed_offers'
        ? tRef.current('provider.matching.autoOfflineMissedToast')
        : tRef.current('provider.matching.autoOfflineInactivityToast');
    toast(msg, {
      icon: createElement(WarningCircle, {
        className: 'w-4 h-4 text-warning dark:text-warning-dark shrink-0',
        weight: 'fill',
        'aria-hidden': 'true',
      }),
      duration: 6000,
    });
  }, []);

  const syncStatus = useCallback(async () => {
    if (!isProvider) {
      setLoading(false);
      return;
    }
    try {
      const row = await getProviderOnlineStatus(user.id);
      if (!row) return;
      setIsOnline(Boolean(row.is_online));
      setIsEligible(Boolean(row.is_approved) && row.professional_id_status === 'verified');
      if (!row.is_online && row.auto_offlined_at) {
        notifyAutoOffline(row.auto_offlined_at, row.auto_offline_reason);
      }
    } catch {
      // Non-blocking: keep previous state until next sync
    } finally {
      setLoading(false);
    }
  }, [isProvider, user?.id, notifyAutoOffline]);

  useEffect(() => {
    syncStatus();
  }, [syncStatus]);

  // Keep last_seen_at fresh while online & tab visible, and surface server auto-offline promptly.
  useEffect(() => {
    if (!isProvider) return undefined;

    const ping = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await heartbeatProviderPresence();
        if (!res?.ok) return;
        setIsOnline(Boolean(res.is_online));
        if (!res.is_online && res.auto_offlined_at) {
          notifyAutoOffline(res.auto_offlined_at, res.auto_offline_reason);
        }
      } catch {
        // Ignore transient network failures
      }
    };

    const intervalId = isOnline ? window.setInterval(ping, HEARTBEAT_INTERVAL_MS) : null;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') void ping();
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      if (intervalId) window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isProvider, isOnline, notifyAutoOffline]);

  const setOnlineStatus = useCallback(
    async (nextOnline) => {
      if (!isProvider || saving || loading) return false;
      const target = Boolean(nextOnline);
      if (target === isOnline) return true;
      if (target && !isEligible) {
        toast.error(tRef.current('provider.matching.verifyToGoOnlineToast'));
        return false;
      }

      setSaving(true);
      try {
        const res = await setProviderOnline(target, { tabOpen: true });
        setIsOnline(Boolean(res?.is_online));
        if (res?.is_online) {
          lastNotifiedOfflineAtRef.current = null;
          if (res?.has_push_subscription === false) {
            toast.success(tRef.current('provider.matching.onlineNoPushToast'), { duration: 5000 });
          } else {
            toast.success(tRef.current('provider.matching.onlineSuccessToast'));
          }
        } else {
          toast(tRef.current('provider.matching.offlineSuccessToast'));
        }
        return true;
      } catch (err) {
        toast.error(err?.message || tRef.current('provider.matching.toggleFailedToast'));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [isProvider, saving, loading, isOnline, isEligible]
  );

  const handleToggle = useCallback(() => setOnlineStatus(!isOnline), [setOnlineStatus, isOnline]);

  return {
    isProvider,
    loading,
    saving,
    isOnline,
    isEligible,
    isPendingVerification: !loading && !isEligible && !isOnline,
    setOnlineStatus,
    handleToggle,
  };
}
