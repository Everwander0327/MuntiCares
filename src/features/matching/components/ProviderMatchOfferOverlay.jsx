import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CalendarBlank, ShieldCheck } from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogDescription,
} from '@/shared/ui/dialog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOptionalTheme } from '@/contexts/ThemeContext';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import useMediaQuery from '@/hooks/useMediaQuery';
import { playToastSound } from '@/lib/audio';
import {
  getPendingMatchOffers,
  acceptMatchOffer,
  declineMatchOffer,
} from '../services/matchingService';
import {
  formatMatchWhen,
  formatOfferLocation,
  formatPlainTimeWindow,
} from '../lib/matchFormatting';

const RECOVERY_POLL_MS = 10_000;
const DESKTOP_QUERY = '(min-width: 1024px)';

const FOCUS_RING_CLASS =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2';

function computeRemainingMs(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return 0;
  const endMs = Date.parse(expiresAt);
  if (!Number.isFinite(endMs)) return 0;
  return Math.max(0, endMs - nowMs);
}

function computeRemainingSeconds(expiresAt, nowMs = Date.now()) {
  const remainingMs = computeRemainingMs(expiresAt, nowMs);
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}

function computeTotalMs(offer, fallbackRemainingMs) {
  const startMs = offer?.created_at ? Date.parse(offer.created_at) : NaN;
  const endMs = offer?.expires_at ? Date.parse(offer.expires_at) : NaN;
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
    return endMs - startMs;
  }
  return Math.max(1000, fallbackRemainingMs || 1000);
}

export default function ProviderMatchOfferOverlay() {
  const { user } = useAuth();
  const { t, isTagalog, translateService } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const osReducedMotion = useReducedMotion();
  const theme = useOptionalTheme();
  const prefersReducedMotion = Boolean(osReducedMotion || theme?.reducedMotion);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);

  const [offers, setOffers] = useState([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submittingAction, setSubmittingAction] = useState(null); // 'accept' | 'decline' | null
  const [isPeeking, setIsPeeking] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const inFlightOfferRef = useRef(null);
  const soundedOfferIdsRef = useRef(new Set());
  const announcedArrivalIdsRef = useRef(new Set());
  const announcedUrgentIdsRef = useRef(new Set());
  const timedOutOfferIdsRef = useRef(new Set());
  const mountRemainingMsByOfferRef = useRef(new Map());
  const headingRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;
  const translateServiceRef = useRef(translateService);
  translateServiceRef.current = translateService;

  const locale = isTagalog ? 'fil-PH' : 'en-US';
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

  // Reset schedule-peek collapse whenever a different offer becomes active
  useEffect(() => {
    setIsPeeking(false);
  }, [activeOffer?.id]);

  // Lock body scroll and hide mobile bottom nav only on mobile while the full offer sheet is open
  useBodyScrollLock(Boolean(providerId && activeOffer && !isDesktop && !isPeeking));

  // Record mount-time remaining ms per offer as a safe fallback only if created_at is absent
  useEffect(() => {
    if (!activeOffer) return;
    if (!mountRemainingMsByOfferRef.current.has(activeOffer.id)) {
      mountRemainingMsByOfferRef.current.set(
        activeOffer.id,
        computeRemainingMs(activeOffer.expires_at, Date.now())
      );
    }
  }, [activeOffer]);

  // 250ms tick while an offer is on screen so countdown stays synced to server expires_at
  useEffect(() => {
    if (!activeOffer) return undefined;
    setNowMs(Date.now());
    const tick = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (Date.parse(activeOffer.expires_at) <= current) {
        if (!timedOutOfferIdsRef.current.has(activeOffer.id)) {
          timedOutOfferIdsRef.current.add(activeOffer.id);
          toast(tRef.current('provider.matching.offerTimedOutToast'));
        }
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

  const remainingMs = activeOffer ? computeRemainingMs(activeOffer.expires_at, nowMs) : 0;
  const remainingSeconds = activeOffer
    ? computeRemainingSeconds(activeOffer.expires_at, nowMs)
    : 0;

  // Assertive screen-reader announcements on arrival and once at <= 15s remaining (throttled)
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
          area: activeOffer.approximate_area || tRef.current('provider.matching.defaultArea'),
          seconds: remainingSeconds,
        })
      );
      return;
    }

    if (
      remainingSeconds > 0 &&
      remainingSeconds <= 15 &&
      !announcedUrgentIdsRef.current.has(activeOffer.id)
    ) {
      announcedUrgentIdsRef.current.add(activeOffer.id);
      setLiveAnnouncement(
        tRef.current('provider.matching.offerUrgentAnnouncement', {
          seconds: remainingSeconds,
        })
      );
    }
  }, [activeOffer, remainingSeconds]);

  if (!providerId) return null;

  const fallbackMs = activeOffer ? mountRemainingMsByOfferRef.current.get(activeOffer.id) : 1000;
  const totalMs = activeOffer ? computeTotalMs(activeOffer, fallbackMs) : 1000;
  const progressRatio = Math.max(0, Math.min(1, remainingMs / totalMs));

  const durationMinutes = activeOffer?.duration_minutes || 30;
  const timeRangeTo = t('provider.matching.timeRangeTo');
  const formattedWhen = activeOffer
    ? formatMatchWhen(activeOffer.visit_date, activeOffer.visit_time, durationMinutes, locale, timeRangeTo)
    : '';
  const formattedTimeWindow = activeOffer
    ? formatPlainTimeWindow(activeOffer.visit_time, durationMinutes, timeRangeTo)
    : '';
  const formattedWhere = activeOffer
    ? formatOfferLocation(activeOffer.approximate_area, activeOffer.distance_km, t)
    : '';
  const countdownText =
    remainingSeconds === 1
      ? t('provider.matching.secondsLeftOne')
      : t('provider.matching.secondsLeft', { seconds: remainingSeconds });

  const removeOffer = (offerId) => {
    setOffers((prev) => prev.filter((o) => o.id !== offerId));
  };

  const handleAccept = async () => {
    if (
      !activeOffer ||
      inFlightOfferRef.current === activeOffer.id ||
      submittingAction ||
      remainingSeconds <= 0
    ) {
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
      <div
        className="sr-only"
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="match-offer-live-region"
      >
        {liveAnnouncement}
      </div>

      {/* Compact live-countdown pill when provider collapses the offer to peek at their schedule */}
      {activeOffer && isPeeking && (
        <div
          role="region"
          aria-label={t('provider.matching.newVisitRequestHeading')}
          data-testid="match-offer-peek-pill"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 lg:right-6 z-overlay"
        >
          <button
            type="button"
            onClick={() => setIsPeeking(false)}
            aria-label={t('provider.matching.peekOfferPillAria', {
              service: translateService(activeOffer.service),
              seconds: remainingSeconds,
            })}
            className={`relative overflow-hidden min-h-[44px] max-w-[320px] rounded-2xl bg-match-bg text-match-ink border border-match-border shadow-soft px-4 py-2.5 flex items-center gap-3 text-left cursor-pointer transition-transform active:scale-[0.98] ${FOCUS_RING_CLASS}`}
          >
            <span
              className="absolute inset-x-0 top-0 h-[3px] bg-match-surface overflow-hidden"
              aria-hidden="true"
            >
              <span
                className={`block h-full w-full mc-countdown-bar-fill ${
                  remainingSeconds <= 15 ? 'bg-match-destructive' : 'bg-match-primary'
                } ${prefersReducedMotion ? 'mc-countdown-bar-fill--static' : ''}`.trim()}
                style={{ transform: `scaleX(${progressRatio})` }}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display font-semibold text-sm text-match-ink truncate">
                {translateService(activeOffer.service)}
              </span>
              <span
                data-testid="match-offer-peek-countdown"
                className={`block text-xs font-semibold tabular-nums ${
                  remainingSeconds <= 15 ? 'text-match-destructive' : 'text-match-muted'
                }`}
              >
                {countdownText}
              </span>
            </span>
            <span className="shrink-0 rounded-xl bg-match-primary text-match-on-primary px-3 py-1.5 text-xs font-semibold">
              {t('provider.matching.returnToOfferBtn')}
            </span>
          </button>
        </div>
      )}

      {/* Keep AnimatePresence mounted outside the activeOffer conditional so exit animations execute. */}
      <AnimatePresence>
        {activeOffer && !isPeeking && (
          <Dialog
            key={activeOffer.id}
            modal={!isDesktop}
            open={true}
            onOpenChange={() => {
              // Escape and outside clicks are intentionally no-ops so timed offers are never
              // accidentally accepted or silently dismissed toward 3-miss auto-offline.
            }}
          >
            <DialogPortal forceMount>
              {!isDesktop && (
                <DialogOverlay asChild>
                  <motion.div
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
                    data-testid="match-offer-backdrop"
                    className="fixed inset-0 z-overlay bg-ink/55"
                  />
                </DialogOverlay>
              )}
              <DialogPrimitive.Content
                asChild
                aria-modal={!isDesktop}
                onOpenAutoFocus={(event) => {
                  event.preventDefault();
                  headingRef.current?.focus();
                }}
                onEscapeKeyDown={(event) => event.preventDefault()}
                onPointerDownOutside={(event) => event.preventDefault()}
                onInteractOutside={(event) => event.preventDefault()}
              >
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
                  data-testid="match-offer-overlay"
                  className="fixed inset-0 z-overlay flex items-end justify-center sm:items-end sm:justify-end p-0 sm:p-6 pointer-events-none"
                >
                  <motion.div
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 20 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: [0.32, 0.72, 0, 1] }}
                    className="pointer-events-auto w-full sm:max-w-[420px] max-h-[92dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-[2rem] bg-match-bg text-match-ink border-t sm:border border-match-border shadow-soft font-sans"
                  >
                    {/* 6px countdown bar (scaleX, linear, static update under reduced motion) */}
                    <div
                      className="h-[6px] w-full bg-match-surface overflow-hidden"
                      aria-hidden="true"
                    >
                      <div
                        data-testid="match-offer-progress"
                        className={`mc-countdown-bar-fill h-full w-full ${
                          remainingSeconds <= 15 ? 'bg-match-destructive' : 'bg-match-primary'
                        } ${prefersReducedMotion ? 'mc-countdown-bar-fill--static' : ''}`.trim()}
                        style={{ transform: `scaleX(${progressRatio})` }}
                      />
                    </div>

                    <div className="p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5">
                      {/* Header line: "New visit request" + "N seconds left" + Peek schedule */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-base font-medium text-match-muted">
                            {t('provider.matching.newVisitRequestHeading')}
                          </p>
                          <p
                            data-testid="match-offer-countdown"
                            className={`text-base font-semibold tabular-nums shrink-0 ${
                              remainingSeconds <= 15 ? 'text-match-destructive' : 'text-match-ink'
                            }`}
                          >
                            {countdownText}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          {liveOffers.length > 1 ? (
                            <p
                              data-testid="match-offer-queue-badge"
                              className="text-sm text-match-muted tabular-nums"
                            >
                              {t('provider.matching.offerQueueCount', {
                                current: activeIndex + 1,
                                total: liveOffers.length,
                              })}
                            </p>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            disabled={Boolean(submittingAction)}
                            onClick={() => setIsPeeking(true)}
                            data-testid="match-offer-peek-schedule"
                            className={`inline-flex items-center gap-1.5 min-h-[44px] -my-2 px-2.5 rounded-xl text-sm font-semibold text-match-primary hover:bg-match-surface transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                          >
                            <CalendarBlank className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('provider.matching.peekScheduleBtn')}</span>
                          </button>
                        </div>
                      </div>

                      {/* Title: service name (safe initial focus target — never Accept) */}
                      <div>
                        <DialogPrimitive.Title asChild>
                          <h2
                            ref={headingRef}
                            tabIndex={-1}
                            data-testid="match-offer-heading"
                            className="font-display font-semibold text-2xl text-match-ink leading-snug tracking-tight mc-step-region outline-none"
                          >
                            {translateService(activeOffer.service)}
                          </h2>
                        </DialogPrimitive.Title>
                        <DialogDescription className="sr-only">
                          {t('provider.matching.offerSrDescription', {
                            service: translateService(activeOffer.service),
                            date: formattedWhen,
                            time: formattedTimeWindow,
                            area: activeOffer.approximate_area || t('provider.matching.defaultArea'),
                            seconds: remainingSeconds,
                          })}
                        </DialogDescription>
                      </div>

                      {/* Plain detail list (Length, When, Where) */}
                      <dl
                        data-testid="match-offer-details"
                        className="divide-y divide-match-border border-y border-match-border text-base"
                      >
                        <div className="grid grid-cols-[5.5rem_1fr] gap-3 py-3">
                          <dt className="text-match-muted font-normal">
                            {t('provider.matching.detailLengthLabel')}
                          </dt>
                          <dd className="text-match-ink font-medium min-w-0 tabular-nums">
                            {t('provider.matching.detailLengthValue', { mins: durationMinutes })}
                          </dd>
                        </div>
                        <div className="grid grid-cols-[5.5rem_1fr] gap-3 py-3">
                          <dt className="text-match-muted font-normal">
                            {t('provider.matching.detailWhenLabel')}
                          </dt>
                          <dd className="text-match-ink font-medium min-w-0 tabular-nums">
                            {formattedWhen}
                          </dd>
                        </div>
                        <div className="grid grid-cols-[5.5rem_1fr] gap-3 py-3">
                          <dt className="text-match-muted font-normal">
                            {t('provider.matching.detailWhereLabel')}
                          </dt>
                          <dd className="text-match-ink font-medium min-w-0">
                            {formattedWhere}
                          </dd>
                        </div>
                      </dl>

                      {/* Address privacy note */}
                      <div
                        data-testid="match-offer-address-note"
                        className="rounded-2xl bg-match-surface border border-match-border px-3.5 py-3 flex items-start gap-2.5 text-sm text-match-muted leading-relaxed"
                      >
                        <ShieldCheck
                          className="w-4 h-4 text-success dark:text-success-dark shrink-0 mt-0.5"
                          weight="fill"
                          aria-hidden="true"
                        />
                        <span>{t('provider.matching.fullAddressAfterAcceptNote')}</span>
                      </div>

                      {/* Actions: 56px primary "Accept visit" + secondary text button "Decline" */}
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          disabled={Boolean(submittingAction) || remainingSeconds <= 0}
                          onClick={handleAccept}
                          data-testid="match-offer-accept"
                          className={`w-full h-14 px-5 rounded-2xl bg-match-primary hover:bg-match-primary-hover text-match-on-primary text-base font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
                        >
                          {submittingAction === 'accept'
                            ? t('provider.matching.acceptingBtn')
                            : t('provider.matching.acceptVisitBtn')}
                        </button>

                        <button
                          type="button"
                          disabled={Boolean(submittingAction)}
                          onClick={handleDecline}
                          data-testid="match-offer-decline"
                          className={`w-full min-h-[2.75rem] px-4 rounded-2xl text-match-muted hover:text-match-destructive hover:underline text-base font-semibold transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                        >
                          {submittingAction === 'decline'
                            ? t('provider.matching.decliningBtn')
                            : t('provider.matching.declineBtn')}
                        </button>

                        <p
                          data-testid="match-offer-auto-offline-note"
                          className="text-xs text-match-muted text-center leading-relaxed pt-1"
                        >
                          {t('provider.matching.autoOfflineRuleNote')}
                        </p>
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
