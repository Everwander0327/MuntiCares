import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Calendar,
  Clock,
  MapPin,
  ShieldCheck,
  Check,
  X,
  Timer,
} from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTitle,
  DialogDescription,
} from '@/shared/ui/dialog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import { formatSlotLabel, parseLocalDate } from '@/lib/localDate';
import { playToastSound } from '@/lib/audio';
import {
  getPendingMatchOffers,
  acceptMatchOffer,
  declineMatchOffer,
} from '../services/matchingService';

const RECOVERY_POLL_MS = 10_000;

function computeRemainingSeconds(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return 0;
  const endMs = Date.parse(expiresAt);
  if (!Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}

function computeTotalSeconds(createdAt, expiresAt) {
  const startMs = Date.parse(createdAt);
  const endMs = Date.parse(expiresAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 60;
  return Math.max(1, Math.round((endMs - startMs) / 1000));
}

export default function ProviderMatchOfferOverlay() {
  const { user } = useAuth();
  const { t, isTagalog, translateService } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();

  const [offers, setOffers] = useState([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submittingAction, setSubmittingAction] = useState(null); // 'accept' | 'decline' | null
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const inFlightOfferRef = useRef(null);
  const soundedOfferIdsRef = useRef(new Set());
  const announcedArrivalIdsRef = useRef(new Set());
  const announcedUrgentIdsRef = useRef(new Set());
  const acceptBtnRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;
  const translateServiceRef = useRef(translateService);
  translateServiceRef.current = translateService;

  const locale = isTagalog ? 'tl-PH' : 'en-US';
  const providerId = user?.role === 'provider' ? user?.id : null;

  const refreshOffers = useCallback(async () => {
    if (!providerId) {
      setOffers([]);
      return;
    }
    try {
      const pending = await getPendingMatchOffers(providerId);
      setOffers(pending);
      setNowMs(Date.now());
    } catch {
      // Keep existing state on transient errors
    }
  }, [providerId]);

  // Initial fetch, Realtime subscription on match_offers, focus/visibility & 10s recovery polling
  useEffect(() => {
    if (!providerId) {
      setOffers([]);
      return undefined;
    }

    void refreshOffers();

    const channel = supabase
      .channel(`provider-match-offers-${providerId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'match_offers',
          filter: `provider_id=eq.${providerId}`,
        },
        (payload) => {
          const row = payload?.new;
          const oldId = payload?.old?.id;

          if (payload.eventType === 'DELETE' && oldId) {
            setOffers((prev) => prev.filter((o) => o.id !== oldId));
            return;
          }

          if (!row?.id) {
            void refreshOffers();
            return;
          }

          const isLivePending =
            row.status === 'pending' && Date.parse(row.expires_at) > Date.now();

          setOffers((prev) => {
            const without = prev.filter((o) => o.id !== row.id);
            if (!isLivePending) return without;
            return [...without, row].sort(
              (a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at)
            );
          });
          setNowMs(Date.now());
        }
      )
      .subscribe();

    const onRecover = () => {
      if (document.visibilityState === 'visible') void refreshOffers();
    };
    window.addEventListener('focus', onRecover);
    document.addEventListener('visibilitychange', onRecover);

    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshOffers();
    }, RECOVERY_POLL_MS);

    return () => {
      window.removeEventListener('focus', onRecover);
      document.removeEventListener('visibilitychange', onRecover);
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [providerId, refreshOffers]);

  // Re-sync when arriving from a Web Push click (?offer=<id>)
  useEffect(() => {
    if (!providerId) return;
    const params = new URLSearchParams(location.search);
    if (params.get('offer')) {
      void refreshOffers();
    }
  }, [providerId, location.search, refreshOffers]);

  const liveOffers = useMemo(
    () => offers.filter((o) => o.status === 'pending' && computeRemainingSeconds(o.expires_at, nowMs) > 0),
    [offers, nowMs]
  );

  // Pick the active offer (preferring ?offer=<id> if present, else earliest-expiring live offer)
  const { activeOffer, activeIndex } = useMemo(() => {
    if (liveOffers.length === 0) return { activeOffer: null, activeIndex: 0 };
    const requestedId = new URLSearchParams(location.search).get('offer');
    if (requestedId) {
      const idx = liveOffers.findIndex((o) => o.id === requestedId);
      if (idx !== -1) return { activeOffer: liveOffers[idx], activeIndex: idx };
    }
    return { activeOffer: liveOffers[0], activeIndex: 0 };
  }, [liveOffers, location.search]);

  // Lock body scroll and hide mobile bottom nav while an offer dialog is open
  useBodyScrollLock(Boolean(providerId && activeOffer));

  // 250ms tick while an offer is on screen so countdown stays synced to server expires_at
  useEffect(() => {
    if (!activeOffer) return undefined;
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (Date.parse(activeOffer.expires_at) <= current) {
        setOffers((prev) => prev.filter((o) => o.id !== activeOffer.id));
      }
    }, 250);
    return () => window.clearInterval(tick);
  }, [activeOffer]);

  // Audible / haptic cue once per unique offer ID when visible
  useEffect(() => {
    if (!activeOffer || soundedOfferIdsRef.current.has(activeOffer.id)) return;
    soundedOfferIdsRef.current.add(activeOffer.id);
    if (document.visibilityState === 'visible') {
      try {
        playToastSound('info');
        navigator.vibrate?.([180, 90, 180]);
      } catch {
        // Ignore audio/vibration restrictions
      }
    }
  }, [activeOffer]);

  const remainingSeconds = activeOffer
    ? computeRemainingSeconds(activeOffer.expires_at, nowMs)
    : 0;

  // Assertive screen-reader announcements on arrival and once at <= 15s remaining
  useEffect(() => {
    if (!activeOffer) {
      setLiveAnnouncement('');
      return;
    }

    if (!announcedArrivalIdsRef.current.has(activeOffer.id)) {
      announcedArrivalIdsRef.current.add(activeOffer.id);
      setLiveAnnouncement(
        tRef.current('provider.matching.offerArrivalAnnouncement', {
          service: translateServiceRef.current(activeOffer.service),
          area: activeOffer.approximate_area || 'Muntinlupa City',
          seconds: remainingSeconds,
        })
      );
      return;
    }

    if (remainingSeconds > 0 && remainingSeconds <= 15 && !announcedUrgentIdsRef.current.has(activeOffer.id)) {
      announcedUrgentIdsRef.current.add(activeOffer.id);
      setLiveAnnouncement(
        tRef.current('provider.matching.offerUrgentAnnouncement', {
          seconds: remainingSeconds,
        })
      );
    }
  }, [activeOffer, remainingSeconds]);

  if (!providerId) return null;

  const totalSeconds = activeOffer
    ? computeTotalSeconds(activeOffer.created_at, activeOffer.expires_at)
    : 60;
  const progressRatio = Math.max(0, Math.min(1, remainingSeconds / totalSeconds));

  const parsedDate = activeOffer ? parseLocalDate(activeOffer.visit_date) : null;
  const formattedDate = parsedDate
    ? parsedDate.toLocaleDateString(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : activeOffer?.visit_date || '';
  const formattedTimeWindow = activeOffer
    ? formatSlotLabel(activeOffer.visit_time, activeOffer.duration_minutes || 30)
    : '';
  const distanceKm =
    activeOffer?.distance_km != null && Number.isFinite(Number(activeOffer.distance_km))
      ? Number(activeOffer.distance_km)
      : null;
  const formattedDistance = distanceKm != null ? distanceKm.toFixed(1) : '0.0';
  const distanceLabel =
    distanceKm != null && distanceKm < 0.5
      ? t('provider.matching.distanceSameBarangay')
      : t('provider.matching.distanceApprox', { km: formattedDistance });

  const removeOffer = (offerId) => {
    setOffers((prev) => prev.filter((o) => o.id !== offerId));
  };

  const handleAccept = async () => {
    if (!activeOffer || inFlightOfferRef.current === activeOffer.id || submittingAction || remainingSeconds <= 0) {
      return;
    }
    inFlightOfferRef.current = activeOffer.id;
    setSubmittingAction('accept');
    try {
      const res = await acceptMatchOffer(activeOffer.id);
      removeOffer(activeOffer.id);

      if (res?.ok) {
        toast.success(t('provider.matching.offerAcceptedToast'));
        navigate('/provider/requests');
        return;
      }

      const errorMessages = {
        offer_expired: t('provider.matching.offerExpiredToast'),
        slot_conflict: t('provider.matching.offerSlotConflictToast'),
        active_booking_conflict: t('provider.matching.offerAlreadyBookedToast'),
        request_no_longer_searching: t('provider.matching.offerTakenToast'),
        provider_offline: t('provider.matching.offerOfflineToast'),
      };
      toast.error(errorMessages[res?.error] || t('provider.matching.offerUnavailableToast'));
    } catch (err) {
      toast.error(err?.message || t('provider.matching.offerAcceptErrorToast'));
    } finally {
      inFlightOfferRef.current = null;
      setSubmittingAction(null);
    }
  };

  const handleDecline = async () => {
    if (!activeOffer || inFlightOfferRef.current === activeOffer.id || submittingAction) return;
    inFlightOfferRef.current = activeOffer.id;
    setSubmittingAction('decline');
    try {
      await declineMatchOffer(activeOffer.id);
      removeOffer(activeOffer.id);
      toast(t('provider.matching.offerDeclinedToast'));
    } catch (err) {
      toast.error(err?.message || t('provider.matching.offerDeclineErrorToast'));
    } finally {
      inFlightOfferRef.current = null;
      setSubmittingAction(null);
    }
  };

  return (
    <>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true" data-testid="match-offer-live-region">
        {liveAnnouncement}
      </div>

      {/* Keep AnimatePresence mounted outside the activeOffer conditional so exit animations execute. */}
      <AnimatePresence>
        {activeOffer && (
          <Dialog
            key={activeOffer.id}
            open={true}
            onOpenChange={() => {
              // Escape and outside clicks are intentionally no-ops so timed offers are never
              // accidentally accepted or silently dismissed toward 3-miss auto-offline.
            }}
          >
            <DialogPortal forceMount>
              <DialogOverlay asChild>
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                  className="fixed inset-0 z-overlay bg-slate-950/75 backdrop-blur-md"
                />
              </DialogOverlay>
              <DialogPrimitive.Content
                asChild
                aria-modal="true"
                onOpenAutoFocus={(event) => {
                  event.preventDefault();
                  acceptBtnRef.current?.focus();
                }}
                onEscapeKeyDown={(event) => event.preventDefault()}
                onPointerDownOutside={(event) => event.preventDefault()}
                onInteractOutside={(event) => event.preventDefault()}
              >
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                  data-testid="match-offer-overlay"
                  className="fixed inset-0 z-overlay flex items-end sm:items-center justify-center p-0 sm:p-4"
                >
                  <motion.div
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 32, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.32, 0.72, 0, 1] }}
                    className="neu-flat bg-surface-shell rounded-t-[2rem] sm:rounded-[2rem] w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl border-t sm:border border-white/80 dark:border-white/10"
                  >
                    {/* GPU-composited scaleX Countdown Progress Bar */}
                    <div className="h-1.5 w-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                      <div
                        data-testid="match-offer-progress"
                        className={`h-full w-full origin-left transition-transform duration-200 ease-fluid ${
                          remainingSeconds <= 15 ? 'bg-danger dark:bg-danger-dark' : 'bg-success dark:bg-success-dark'
                        }`}
                        style={{ transform: `scaleX(${progressRatio})` }}
                      />
                    </div>

                    <div className="p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
                      {/* Header + Countdown Pill */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark text-2xs font-extrabold uppercase tracking-wider">
                              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                                {!prefersReducedMotion && (
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success dark:bg-success-dark opacity-75" />
                                )}
                                <span
                                  data-testid="match-offer-ping-dot"
                                  className="relative inline-flex rounded-full h-2 w-2 bg-success dark:bg-success-dark"
                                />
                              </span>
                              <span>{t('provider.matching.newOfferBadge')}</span>
                            </div>
                            {liveOffers.length > 1 && (
                              <span
                                data-testid="match-offer-queue-badge"
                                className="inline-flex items-center px-2.5 py-1 rounded-full neu-flat-sm text-2xs font-extrabold uppercase tracking-wider text-link dark:text-primary-400 tabular-nums"
                              >
                                {t('provider.matching.offerQueueCount', {
                                  current: activeIndex + 1,
                                  total: liveOffers.length,
                                })}
                              </span>
                            )}
                          </div>
                          <DialogTitle asChild>
                            <h2 className="font-display text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-2 leading-tight">
                              {translateService(activeOffer.service)}
                            </h2>
                          </DialogTitle>
                          <DialogDescription className="sr-only">
                            {t('provider.matching.offerSrDescription', {
                              service: translateService(activeOffer.service),
                              date: formattedDate,
                              time: formattedTimeWindow,
                              area: activeOffer.approximate_area || 'Muntinlupa City',
                              seconds: remainingSeconds,
                            })}
                          </DialogDescription>
                          <p className="text-sm font-bold text-link dark:text-primary-400 mt-0.5">
                            {t('provider.matching.durationLabel', { mins: activeOffer.duration_minutes || 30 })}
                          </p>
                        </div>

                        <div
                          data-testid="match-offer-countdown"
                          className={`neu-flat-sm rounded-2xl px-3 py-2 text-center shrink-0 border ${
                            remainingSeconds <= 15
                              ? 'border-danger/35 text-danger dark:text-danger-dark'
                              : 'border-white/75 dark:border-white/10 text-slate-900 dark:text-white'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1 text-2xs font-extrabold uppercase tracking-wider text-tertiary">
                            <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('provider.matching.timeLeftLabel')}</span>
                          </div>
                          <div className="font-display text-2xl font-black tabular-nums leading-none mt-1">
                            {remainingSeconds}s
                          </div>
                        </div>
                      </div>

                      {/* Privacy-Safe Visit Summary (no patient identity or exact address) */}
                      <div className="neu-inset rounded-2xl p-4 space-y-3 border border-white/60 dark:border-white/5">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-primary/10 dark:bg-primary-400/15 text-link dark:text-primary-400 flex items-center justify-center shrink-0">
                            <Calendar className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-2xs font-extrabold uppercase tracking-wider text-tertiary block">
                              {t('provider.matching.scheduleLabel')}
                            </span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white block truncate">
                              {formattedDate}
                            </span>
                            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-tertiary shrink-0" aria-hidden="true" />
                              {formattedTimeWindow}
                            </span>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark flex items-center justify-center shrink-0">
                            <MapPin className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-2xs font-extrabold uppercase tracking-wider text-tertiary block">
                              {t('provider.matching.areaLabel')}
                            </span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white block truncate">
                              {activeOffer.approximate_area || 'Muntinlupa City'}
                            </span>
                            <span
                              data-testid="match-offer-distance"
                              className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums"
                            >
                              {distanceLabel}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Privacy Assurance */}
                      <div className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300 px-1">
                        <ShieldCheck className="w-4 h-4 text-success dark:text-success-dark shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{t('provider.matching.addressAfterAcceptNote')}</span>
                      </div>

                      {/* Action Buttons */}
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <button
                          type="button"
                          disabled={Boolean(submittingAction)}
                          onClick={handleDecline}
                          data-testid="match-offer-decline"
                          className="neu-btn min-h-[3.125rem] py-3 px-4 rounded-2xl text-sm font-extrabold text-danger dark:text-danger-dark flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform disabled:opacity-50"
                        >
                          {submittingAction !== 'decline' && (
                            <X className="w-4 h-4" weight="bold" aria-hidden="true" />
                          )}
                          <span>
                            {submittingAction === 'decline'
                              ? t('provider.matching.decliningBtn')
                              : t('provider.matching.declineBtn')}
                          </span>
                        </button>

                        <button
                          ref={acceptBtnRef}
                          type="button"
                          disabled={Boolean(submittingAction) || remainingSeconds <= 0}
                          onClick={handleAccept}
                          data-testid="match-offer-accept"
                          className="neu-btn-primary min-h-[3.125rem] py-3 px-4 rounded-2xl text-sm font-extrabold shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {submittingAction !== 'accept' && (
                            <Check className="w-4 h-4" weight="bold" aria-hidden="true" />
                          )}
                          <span>
                            {submittingAction === 'accept'
                              ? t('provider.matching.acceptingBtn')
                              : t('provider.matching.acceptBtn')}
                          </span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                </motion.div>
              </DialogPrimitive.Content>
            </DialogPortal>
          </Dialog>
        )}
      </AnimatePresence>
    </>
  );
}
