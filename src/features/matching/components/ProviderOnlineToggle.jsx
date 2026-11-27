import { useCallback, useEffect, useRef, useState } from 'react';
import { Broadcast, WarningCircle } from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  getProviderOnlineStatus,
  setProviderOnline,
  heartbeatProviderPresence,
} from '../services/matchingService';

const HEARTBEAT_INTERVAL_MS = 60_000;

export default function ProviderOnlineToggle() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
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
      icon: <WarningCircle className="w-4 h-4 text-warning dark:text-warning-dark shrink-0" weight="fill" aria-hidden="true" />,
      duration: 6000,
    });
  }, []);

  const syncStatus = useCallback(async () => {
    if (!user?.id || user?.role !== 'provider') return;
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
  }, [user?.id, user?.role, notifyAutoOffline]);

  useEffect(() => {
    syncStatus();
  }, [syncStatus]);

  // Keep last_seen_at fresh while online & tab visible, and surface server auto-offline promptly.
  useEffect(() => {
    if (!user?.id || user?.role !== 'provider') return undefined;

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
  }, [user?.id, user?.role, isOnline, notifyAutoOffline]);

  if (user?.role !== 'provider') return null;

  const handleToggle = async () => {
    if (saving || loading) return;
    if (!isOnline && !isEligible) {
      toast.error(t('provider.matching.verifyToGoOnlineToast'));
      return;
    }

    const nextOnline = !isOnline;
    setSaving(true);
    try {
      const res = await setProviderOnline(nextOnline, { tabOpen: true });
      setIsOnline(Boolean(res?.is_online));
      if (res?.is_online) {
        lastNotifiedOfflineAtRef.current = null;
        if (res?.has_push_subscription === false) {
          toast.success(t('provider.matching.onlineNoPushToast'), { duration: 5000 });
        } else {
          toast.success(t('provider.matching.onlineSuccessToast'));
        }
      } else {
        toast(t('provider.matching.offlineSuccessToast'));
      }
    } catch (err) {
      toast.error(err?.message || t('provider.matching.toggleFailedToast'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOnline}
      aria-label={isOnline ? t('provider.matching.statusOnlineAria') : t('provider.matching.statusOfflineAria')}
      title={
        !isEligible && !loading
          ? t('provider.matching.verifyToGoOnlineToast')
          : isOnline
            ? t('provider.matching.statusOnlineTitle')
            : t('provider.matching.statusOfflineTitle')
      }
      disabled={saving || loading}
      onClick={handleToggle}
      data-testid="provider-online-toggle"
      className={`neu-btn min-h-[2.75rem] px-3 py-2 rounded-xl inline-flex items-center gap-1.5 sm:gap-2 text-xs font-extrabold transition-colors cursor-pointer active:scale-[0.97] disabled:opacity-60 border ${
        isOnline
          ? 'border-success/35 bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark'
          : 'border-white/70 dark:border-white/10 text-slate-600 dark:text-slate-300'
      }`}
    >
      <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
        {isOnline && !saving && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success dark:bg-success-dark opacity-75" />
        )}
        <span
          className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
            isOnline ? 'bg-success dark:bg-success-dark' : 'bg-slate-400 dark:bg-slate-500'
          }`}
        />
      </span>
      <Broadcast className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
      <span className="whitespace-nowrap">
        {saving
          ? t('provider.matching.updatingStatusLabel')
          : isOnline
            ? t('provider.matching.onlineLabel')
            : t('provider.matching.offlineLabel')}
      </span>
    </button>
  );
}
