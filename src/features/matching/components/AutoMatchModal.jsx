import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle,
  WarningCircle,
  Broadcast,
  ShieldCheck,
} from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { WORKING_HOURS, getServiceDurationMinutes } from '@/config/constants';
import {
  toLocalDateKey,
  parseLocalDate,
  formatSlotLabel,
  isSundayDate,
  getNextBookableDateKey,
  getBookableDateOptions,
} from '@/lib/localDate';
import useBottomDrawerDrag from '@/hooks/useBottomDrawerDrag';
import {
  getMatchableServices,
  createMatchRequest,
  cancelMatchRequest,
  getActiveMatchRequest,
} from '../services/matchingService';

const WORKING_HOURS_START = WORKING_HOURS.START;
const WORKING_HOURS_END = WORKING_HOURS.END;
const WAITING_POLL_MS = 5_000;

function formatElapsedSeconds(createdAt, nowMs) {
  const startedMs = createdAt ? Date.parse(createdAt) : NaN;
  const totalSeconds = Number.isNaN(startedMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function generateSlotCandidates(dateKey, durationMinutes) {
  if (!dateKey || isSundayDate(dateKey)) return [];
  const todayKey = toLocalDateKey();
  const now = new Date();
  const currentTotalMinutes = now.getHours() * 60 + now.getMinutes();

  const slots = [];
  const startMinutes = WORKING_HOURS_START * 60;
  const endMinutes = WORKING_HOURS_END * 60;

  for (let m = startMinutes; m < endMinutes; m += 30) {
    if (m + durationMinutes > endMinutes) continue;
    const h = Math.floor(m / 60);
    const min = m % 60;
    const time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const isPast = dateKey < todayKey || (dateKey === todayKey && m <= currentTotalMinutes);
    if (isPast) continue;
    slots.push({
      time,
      label: formatSlotLabel(time, durationMinutes),
      isMorning: h < 12,
    });
  }
  return slots;
}

export default function AutoMatchModal({
  isOpen,
  onClose,
  patientHome,
  visitDestination,
  onOpenDestinationModal,
  onActiveSearchChange,
}) {
  const { user } = useAuth();
  const { t, isTagalog, translateService } = useLanguage();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();
  const locale = isTagalog ? 'tl-PH' : 'en-US';

  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [servicesError, setServicesError] = useState(false);

  const [selectedService, setSelectedService] = useState('');
  const [openServiceMenu, setOpenServiceMenu] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() =>
    getNextBookableDateKey(new Date(), WORKING_HOURS_END)
  );
  const [selectedTime, setSelectedTime] = useState('');
  const [slotPeriod, setSlotPeriod] = useState('am');
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [dateError, setDateError] = useState('');
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [activeMatch, setActiveMatch] = useState(null);
  const [matchedProviderName, setMatchedProviderName] = useState('');
  const [elapsedNowMs, setElapsedNowMs] = useState(() => Date.now());
  const notifiedMatchIdRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;

  const dateOptions = useMemo(
    () =>
      getBookableDateOptions({
        count: 6,
        closingHour: WORKING_HOURS_END,
        locale,
        labels: {
          today: t('patient.cancelReschedule.today'),
          tomorrow: t('patient.cancelReschedule.tmrw'),
          todayDateLabel: (date) => t('patient.cancelReschedule.todayDateLabel', { date }),
          tomorrowDateLabel: (date) => t('patient.cancelReschedule.tomorrowDateLabel', { date }),
        },
      }),
    [locale, t]
  );

  const selectedServiceMeta = useMemo(
    () => services.find((s) => s.service === selectedService) || null,
    [services, selectedService]
  );

  const durationMinutes = selectedServiceMeta?.duration_minutes ?? getServiceDurationMinutes(selectedService);

  const availableSlots = useMemo(
    () => generateSlotCandidates(selectedDate, durationMinutes),
    [selectedDate, durationMinutes]
  );

  const morningSlots = useMemo(() => availableSlots.filter((s) => s.isMorning), [availableSlots]);
  const afternoonSlots = useMemo(() => availableSlots.filter((s) => !s.isMorning), [availableSlots]);

  useEffect(() => {
    if (morningSlots.length === 0 && afternoonSlots.length > 0 && slotPeriod === 'am') {
      setSlotPeriod('pm');
    } else if (afternoonSlots.length === 0 && morningSlots.length > 0 && slotPeriod === 'pm') {
      setSlotPeriod('am');
    }
  }, [morningSlots.length, afternoonSlots.length, slotPeriod]);

  // Pre-select the earliest open slot while keeping the full grid visible
  useEffect(() => {
    if (availableSlots.length === 0) {
      if (selectedTime) setSelectedTime('');
      return;
    }
    if (!selectedTime || !availableSlots.some((s) => s.time === selectedTime)) {
      const earliest = availableSlots[0];
      setSelectedTime(earliest.time);
      setSlotPeriod(earliest.isMorning ? 'am' : 'pm');
    }
  }, [availableSlots, selectedTime]);

  // Resume any in-progress search when Providers mounts so refreshes don't strand the patient
  useEffect(() => {
    if (!user?.id) {
      setActiveMatch(null);
      onActiveSearchChange?.(false);
      return undefined;
    }
    let mounted = true;
    getActiveMatchRequest(user.id)
      .then((row) => {
        if (!mounted) return;
        if (row && row.status === 'searching') {
          setActiveMatch(row);
          onActiveSearchChange?.(true);
        } else {
          onActiveSearchChange?.(false);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [user?.id, onActiveSearchChange]);

  const servicesMountedRef = useRef(true);
  useEffect(() => {
    servicesMountedRef.current = true;
    return () => {
      servicesMountedRef.current = false;
    };
  }, []);

  const loadServices = useCallback(async () => {
    if (!user?.id) return;
    setLoadingServices(true);
    setServicesError(false);
    try {
      const list = await getMatchableServices();
      if (!servicesMountedRef.current) return;
      setServices(list);
      setSelectedService((prev) =>
        prev && list.some((s) => s.service === prev) ? prev : list[0]?.service || ''
      );
    } catch {
      if (servicesMountedRef.current) {
        setServicesError(true);
      }
    } finally {
      if (servicesMountedRef.current) {
        setLoadingServices(false);
      }
    }
  }, [user?.id]);

  // Load exact matchable services from approved, verified, non-banned providers when modal opens
  useEffect(() => {
    if (!isOpen || !user?.id) return;
    void loadServices();
  }, [isOpen, user?.id, loadServices]);

  const handleMatchRowUpdate = useCallback(
    async (row) => {
      if (!row?.id) return;
      setActiveMatch(row);
      onActiveSearchChange?.(row.status === 'searching');

      if (row.status === 'matched') {
        if (row.matched_provider_id) {
          try {
            const { data } = await supabase
              .from('users')
              .select('full_name')
              .eq('id', row.matched_provider_id)
              .maybeSingle();
            if (data?.full_name) setMatchedProviderName(data.full_name);
          } catch {
            // Non-blocking
          }
        }
        if (notifiedMatchIdRef.current !== row.id) {
          notifiedMatchIdRef.current = row.id;
          toast.success(tRef.current('patient.autoMatch.matchedToast'));
        }
      }
    },
    [onActiveSearchChange]
  );

  // Tick elapsed timer every second while searching
  useEffect(() => {
    if (activeMatch?.status !== 'searching') return undefined;
    setElapsedNowMs(Date.now());
    const id = window.setInterval(() => setElapsedNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeMatch?.status, activeMatch?.id]);

  // Reset inline cancel confirmation whenever match state or modal visibility changes
  useEffect(() => {
    setConfirmingCancel(false);
  }, [activeMatch?.id, activeMatch?.status, isOpen]);

  // Realtime subscription + recovery poll while watching a match_request
  useEffect(() => {
    const matchId = activeMatch?.id;
    const isWatching = Boolean(matchId && activeMatch?.status === 'searching');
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
  }, [activeMatch?.id, activeMatch?.status, handleMatchRowUpdate]);

  const destinationConfirmed = Boolean(
    visitDestination?.lat != null &&
      visitDestination?.lng != null &&
      visitDestination?.confirmed !== false
  );

  const serviceError =
    attemptedSubmit && !selectedService ? t('patient.providers.selectServiceError') : '';
  const timeError =
    attemptedSubmit && !selectedTime ? t('patient.providers.selectTimeError') : '';
  const locationError = !destinationConfirmed ? t('patient.providers.pinBeforeBookingError') : '';
  const consentError =
    (attemptedSubmit || consentTouched) && !consent
      ? t('patient.providers.consentRequiredError')
      : '';

  const isFormReady = Boolean(
    !loadingServices &&
      !servicesError &&
      services.length > 0 &&
      selectedService &&
      selectedDate &&
      !isSundayDate(selectedDate) &&
      !dateError &&
      selectedTime &&
      destinationConfirmed &&
      consent
  );

  const { drawerMotionProps, dragHandleProps } = useBottomDrawerDrag({
    onClose,
    disabled: submitting || cancelling,
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setAttemptedSubmit(true);

    if (!selectedService) return;
    if (!selectedDate || isSundayDate(selectedDate)) {
      setDateError(t('patient.providers.sundayDateError'));
      return;
    }
    if (!selectedTime) return;
    if (!destinationConfirmed) {
      onOpenDestinationModal?.();
      return;
    }
    if (!consent) return;

    setSubmitting(true);
    setMatchedProviderName('');
    try {
      const res = await createMatchRequest({
        service: selectedService,
        durationMinutes,
        date: selectedDate,
        time: selectedTime,
        notes: notes.trim() || null,
        destination: visitDestination,
        consent: true,
      });

      const createdMatch = {
        id: res.id,
        service: selectedService,
        duration_minutes: durationMinutes,
        visit_date: selectedDate,
        visit_time: `${selectedTime}:00`,
        approximate_area: res.approximate_area || 'Muntinlupa City',
        status: res.status || 'searching',
        radius_multiplier: res.radius_multiplier ?? 1,
        radius_expanded_count: res.radius_multiplier > 1 ? 1 : 0,
        dispatch_round: res.dispatch_round ?? 1,
        created_at: res.created_at || new Date().toISOString(),
      };
      setActiveMatch(createdMatch);
      onActiveSearchChange?.(createdMatch.status === 'searching');
    } catch (err) {
      toast.error(err?.message || t('patient.autoMatch.startErrorToast'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSearch = async () => {
    if (!activeMatch?.id || cancelling) return;
    setCancelling(true);
    try {
      const res = await cancelMatchRequest(activeMatch.id);
      if (res?.ok) {
        setActiveMatch((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
        onActiveSearchChange?.(false);
        toast(t('patient.autoMatch.cancelledToast'));
      } else if (res?.status === 'matched') {
        void handleMatchRowUpdate({ ...activeMatch, status: 'matched' });
      }
    } catch (err) {
      toast.error(err?.message || t('patient.autoMatch.cancelErrorToast'));
    } finally {
      setCancelling(false);
    }
  };

  const resetToForm = () => {
    setActiveMatch(null);
    setMatchedProviderName('');
    onActiveSearchChange?.(false);
  };

  const visibleDateChips = dateOptions.slice(0, 5);
  const isCustomDateSelected =
    Boolean(selectedDate) && !visibleDateChips.some((d) => d.key === selectedDate);
  const customDateObj = isCustomDateSelected ? parseLocalDate(selectedDate) : null;
  const periodSlots = slotPeriod === 'am' ? morningSlots : afternoonSlots;

  const formatMatchDate = (dateStr) => {
    const parsed = parseLocalDate(dateStr);
    if (!parsed) return dateStr;
    return parsed.toLocaleDateString(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  };

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !submitting && !cancelling) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-overlay bg-slate-950/70 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          asChild
          aria-modal="true"
          onInteractOutside={(event) => {
            if (submitting || cancelling) event.preventDefault();
          }}
        >
          <motion.div
            className="fixed inset-0 z-overlay flex items-end sm:items-center justify-center p-0 sm:p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={() => {
              if (!submitting && !cancelling) onClose();
            }}
          >
            <motion.div
              className="neu-flat rounded-t-[2rem] sm:rounded-[2rem] w-full max-w-lg flex flex-col relative max-h-[92dvh] overflow-hidden shadow-2xl border-t sm:border border-white/70 dark:border-white/10"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 36, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.32, 0.72, 0, 1] }}
              onClick={(e) => e.stopPropagation()}
              data-testid="auto-match-modal"
              {...drawerMotionProps}
            >
              {/* Header */}
              <div
                className="shrink-0 px-4 sm:px-6 pt-3 sm:pt-5 pb-3.5 border-b border-slate-200/75 dark:border-white/10"
                {...dragHandleProps}
              >
                <div
                  className="mx-auto mb-2.5 h-1.5 w-11 rounded-full bg-slate-300/90 dark:bg-slate-600/80 sm:hidden shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <DialogPrimitive.Title asChild>
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
                      {activeMatch
                        ? t('patient.autoMatch.waitingTitle')
                        : t('patient.autoMatch.modalTitle')}
                    </h2>
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="text-sm text-tertiary mt-0.5 leading-snug">
                    {activeMatch
                      ? t('patient.autoMatch.waitingSubtitle')
                      : t('patient.autoMatch.modalSubtitle')}
                  </DialogPrimitive.Description>
                </div>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {!activeMatch ? (
                  <motion.form
                    key="auto-match-form"
                    onSubmit={handleSubmit}
                    initial={prefersReducedMotion ? false : { opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -16 }}
                    className="flex-1 min-h-0 flex flex-col"
                  >
                    <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 sm:px-6 py-4 space-y-4">
                      {/* Service selector (neumorphic accordion matching manual booking modal) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            id="auto-match-service-label"
                            className="text-2xs font-extrabold uppercase tracking-wider text-tertiary"
                          >
                            {t('patient.providers.serviceTypeLabel')}
                          </span>
                          {selectedService && (
                            <span className="text-xs font-extrabold text-link dark:text-primary-400 tabular-nums">
                              {t('patient.autoMatch.durationHomeVisit', {
                                mins: durationMinutes,
                              })}
                            </span>
                          )}
                        </div>
                        {loadingServices ? (
                          <div className="h-12 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
                        ) : servicesError ? (
                          <div
                            role="alert"
                            data-testid="auto-match-services-error"
                            className="rounded-2xl p-3.5 border border-danger/35 dark:border-danger-dark/35 bg-danger-soft/70 dark:bg-danger-darkSoft/60 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <WarningCircle className="w-4 h-4 text-danger dark:text-danger-dark shrink-0 mt-0.5" weight="fill" aria-hidden="true" />
                              <p className="text-sm text-danger dark:text-danger-dark leading-snug">
                                {t('patient.autoMatch.loadServicesError')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void loadServices()}
                              data-testid="auto-match-services-retry"
                              className="neu-btn min-h-[2.75rem] px-3 py-2 rounded-xl text-xs font-extrabold text-link dark:text-primary-400 shrink-0 cursor-pointer"
                            >
                              {t('patient.autoMatch.retryServicesBtn')}
                            </button>
                          </div>
                        ) : services.length === 0 ? (
                          <div
                            data-testid="auto-match-services-empty"
                            className="neu-inset rounded-2xl p-3 text-sm text-tertiary"
                          >
                            {t('patient.autoMatch.noServicesAvailable')}
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              aria-labelledby="auto-match-service-label"
                              aria-expanded={openServiceMenu}
                              aria-invalid={Boolean(serviceError)}
                              aria-describedby={serviceError ? 'auto-match-service-error' : undefined}
                              data-testid="auto-match-service-trigger"
                              onClick={() => setOpenServiceMenu((prev) => !prev)}
                              className="w-full min-h-[2.75rem] neu-flat-sm rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer select-none border border-white/75 dark:border-white/10 hover:border-primary/40 dark:hover:border-primary-400/40 active:scale-[0.99]"
                            >
                              <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {selectedService
                                  ? translateService(selectedService)
                                  : t('patient.providers.selectServicePlaceholder')}
                              </span>
                              <span className="neu-btn px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-link dark:text-primary-400 shrink-0 ml-2">
                                {openServiceMenu ? t('patient.common.close') : t('patient.providers.changeBtn')}
                              </span>
                            </button>
                            {serviceError && (
                              <p id="auto-match-service-error" role="alert" className="text-xs font-semibold text-danger dark:text-danger-dark">
                                {serviceError}
                              </p>
                            )}

                            <AnimatePresence initial={false}>
                              {openServiceMenu && (
                                <motion.div
                                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                                  transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: [0.32, 0.72, 0, 1] }}
                                >
                                  <div
                                    role="listbox"
                                    aria-labelledby="auto-match-service-label"
                                    className="neu-inset rounded-2xl p-1.5 space-y-1 border border-white/60 dark:border-white/10"
                                  >
                                    {services.map((s) => {
                                      const isSelected = selectedService === s.service;
                                      const sMins = s.duration_minutes ?? getServiceDurationMinutes(s.service);
                                      return (
                                        <button
                                          key={s.service}
                                          type="button"
                                          role="option"
                                          aria-selected={isSelected}
                                          onClick={() => {
                                            setSelectedService(s.service);
                                            setOpenServiceMenu(false);
                                          }}
                                          className={`w-full min-h-[2.75rem] px-3 py-2 rounded-xl text-left flex items-center justify-between transition-colors cursor-pointer select-none active:scale-[0.98] ${
                                            isSelected
                                              ? 'bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg font-extrabold shadow-sm'
                                              : 'text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/70'
                                          }`}
                                        >
                                          <div className="min-w-0 pr-2">
                                            <span className="text-xs sm:text-sm font-bold block truncate">
                                              {translateService(s.service)}
                                            </span>
                                            <span className={`text-xs block ${isSelected ? 'opacity-90' : 'text-tertiary'}`}>
                                              {t('patient.autoMatch.durationHomeVisit', {
                                                mins: sMins,
                                              })}
                                            </span>
                                          </div>
                                          {isSelected && (
                                            <span className="text-2xs font-extrabold uppercase tracking-wider shrink-0">
                                              {t('patient.providers.selectedBadge')}
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </>
                        )}
                      </div>

                      {/* Mon-Sat Date Picker + 30-min Slots */}
                      <div className="neu-inset rounded-2xl p-3.5 space-y-3 border border-white/60 dark:border-white/5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-2xs font-extrabold uppercase tracking-wider text-tertiary">
                            {t('patient.autoMatch.scheduleHeading')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowCustomDatePicker((prev) => !prev)}
                            className="neu-btn min-h-[2.75rem] px-3 py-2 rounded-xl text-xs font-extrabold text-link dark:text-primary-400 cursor-pointer"
                          >
                            {showCustomDatePicker
                              ? t('patient.providers.hideCalendarBtn')
                              : t('patient.providers.moreDatesBtn')}
                          </button>
                        </div>

                        <div
                          className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5"
                          role="listbox"
                          aria-label={t('patient.providers.appointmentDatesAria')}
                        >
                          {visibleDateChips.map((opt) => {
                            const active = selectedDate === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                role="option"
                                aria-selected={active}
                                onClick={() => {
                                  setDateError('');
                                  setSelectedDate(opt.key);
                                  setSelectedTime('');
                                }}
                                className={`min-w-[4.125rem] min-h-[3.125rem] flex-1 rounded-xl py-2 px-2 text-center cursor-pointer shrink-0 transition-colors ${
                                  active
                                    ? 'bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg shadow-md'
                                    : 'neu-flat-sm text-slate-800 dark:text-slate-100 border border-white/70 dark:border-white/5'
                                }`}
                              >
                                <span className={`block text-2xs font-bold uppercase ${active ? 'opacity-90' : 'text-tertiary'}`}>
                                  {opt.dayShort}
                                </span>
                                <span className="block text-xs font-extrabold tabular-nums mt-0.5">
                                  {opt.monthShort} {opt.dayNum}
                                </span>
                              </button>
                            );
                          })}
                          {isCustomDateSelected && customDateObj && (
                            <button
                              type="button"
                              role="option"
                              aria-selected={true}
                              onClick={() => setShowCustomDatePicker(true)}
                              className="min-w-[4.125rem] min-h-[3.125rem] flex-1 rounded-xl py-2 px-2 text-center bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg shrink-0"
                            >
                              <span className="block text-2xs font-bold uppercase opacity-90">
                                {customDateObj.toLocaleDateString(locale, { weekday: 'short' })}
                              </span>
                              <span className="block text-xs font-extrabold tabular-nums mt-0.5">
                                {customDateObj.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                              </span>
                            </button>
                          )}
                        </div>

                        {showCustomDatePicker && (
                          <div className="space-y-1.5">
                            <div className="neu-flat-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2 border border-white/70 dark:border-white/5">
                              <label htmlFor="auto-match-custom-date" className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                {t('patient.providers.jumpToDateLabel')}
                              </label>
                              <input
                                id="auto-match-custom-date"
                                type="date"
                                min={getNextBookableDateKey(new Date(), WORKING_HOURS_END)}
                                value={selectedDate}
                                aria-invalid={Boolean(dateError)}
                                aria-describedby={dateError ? 'auto-match-date-error' : undefined}
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  if (isSundayDate(e.target.value)) {
                                    setDateError(t('patient.providers.sundayDateError'));
                                    return;
                                  }
                                  setDateError('');
                                  setSelectedDate(e.target.value);
                                  setSelectedTime('');
                                }}
                                className="min-h-[2.75rem] bg-transparent text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer"
                              />
                            </div>
                            {dateError && (
                              <p
                                id="auto-match-date-error"
                                role="alert"
                                data-testid="auto-match-date-error"
                                className="text-xs font-semibold text-danger dark:text-danger-dark px-1"
                              >
                                {dateError}
                              </p>
                            )}
                          </div>
                        )}

                        {/* AM / PM switch */}
                        <div className="grid grid-cols-2 gap-1.5 neu-flat-sm p-1 rounded-xl">
                          <button
                            type="button"
                            aria-pressed={slotPeriod === 'am'}
                            onClick={() => setSlotPeriod('am')}
                            className={`min-h-[2.75rem] py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                              slotPeriod === 'am'
                                ? 'bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {t('patient.providers.morningPeriod')} ({morningSlots.length})
                          </button>
                          <button
                            type="button"
                            aria-pressed={slotPeriod === 'pm'}
                            onClick={() => setSlotPeriod('pm')}
                            className={`min-h-[2.75rem] py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                              slotPeriod === 'pm'
                                ? 'bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {t('patient.providers.afternoonPeriod')} ({afternoonSlots.length})
                          </button>
                        </div>

                        {periodSlots.length === 0 ? (
                          <p className="text-sm text-tertiary text-center py-2">
                            {t('patient.providers.noSlotsDate')}
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2" data-testid="auto-match-slot-grid">
                            {periodSlots.map((slot) => {
                              const active = selectedTime === slot.time;
                              return (
                                <button
                                  key={slot.time}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setSelectedTime(slot.time)}
                                  className={`min-h-[2.75rem] py-2 px-2.5 rounded-xl text-xs font-extrabold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-primary text-on-primary dark:bg-primary-400 dark:text-neu-fg shadow-md'
                                      : 'neu-flat-sm text-slate-800 dark:text-slate-100 border border-white/75 dark:border-white/5'
                                  }`}
                                >
                                  {slot.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {timeError && (
                          <p id="auto-match-time-error" role="alert" className="text-xs font-semibold text-danger dark:text-danger-dark px-1">
                            {timeError}
                          </p>
                        )}
                      </div>

                      {/* Confirmed GPS Pin Location */}
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={onOpenDestinationModal}
                          aria-invalid={Boolean(locationError)}
                          aria-describedby={locationError ? 'auto-match-location-error' : undefined}
                          data-testid="auto-match-location-btn"
                          className={`w-full min-h-[2.75rem] neu-flat-sm rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-left cursor-pointer border ${
                            locationError
                              ? 'border-warning/50 dark:border-warning-dark/50'
                              : 'border-white/75 dark:border-white/10'
                          }`}
                        >
                          <div className="min-w-0 flex-1 pr-3">
                            <span className="text-2xs font-extrabold uppercase tracking-wider text-tertiary block">
                              {t('patient.providers.visitLocationLabel')}
                            </span>
                            <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                              {visitDestination?.address ||
                                patientHome?.address ||
                                t('patient.providers.setVisitLocationPrompt')}
                            </p>
                            <p
                              className={`text-xs font-semibold mt-0.5 inline-flex items-center gap-1.5 ${
                                destinationConfirmed
                                  ? 'text-success dark:text-success-dark'
                                  : 'text-warning dark:text-warning-dark'
                              }`}
                            >
                              {destinationConfirmed ? (
                                <CheckCircle className="w-3.5 h-3.5 shrink-0" weight="fill" aria-hidden="true" />
                              ) : (
                                <WarningCircle className="w-3.5 h-3.5 shrink-0" weight="fill" aria-hidden="true" />
                              )}
                              <span>
                                {destinationConfirmed
                                  ? t('patient.autoMatch.pinConfirmedLabel')
                                  : t('patient.providers.tapToSetAddress')}
                              </span>
                            </p>
                          </div>
                          <span className="neu-btn px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-link dark:text-primary-400 shrink-0">
                            {t('patient.providers.changeBtn')}
                          </span>
                        </button>
                        {locationError && (
                          <p
                            id="auto-match-location-error"
                            role="alert"
                            data-testid="auto-match-location-error"
                            className="text-xs font-semibold text-warning dark:text-warning-dark px-1"
                          >
                            {locationError}
                          </p>
                        )}
                      </div>

                      {/* Optional Notes */}
                      <div className="space-y-1">
                        <label
                          htmlFor="auto-match-notes"
                          className="text-2xs font-extrabold uppercase tracking-wider text-tertiary block"
                        >
                          {t('patient.autoMatch.notesInputLabel')}
                        </label>
                        <input
                          id="auto-match-notes"
                          type="text"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder={t('patient.autoMatch.notesInputPlaceholder')}
                          className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-transparent border border-white/60 dark:border-white/10"
                        />
                      </div>

                      {/* Required Consent Checkbox + 90-day scope/expiry note */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="auto-match-consent"
                          className={`min-h-[2.75rem] rounded-2xl p-3 flex items-start gap-3 border cursor-pointer select-none transition-colors ${
                            consent
                              ? 'bg-success-soft/70 dark:bg-success-darkSoft/60 border-success/40 dark:border-success-dark/40'
                              : consentError
                                ? 'neu-flat-sm border-danger/45 dark:border-danger-dark/45'
                                : 'neu-flat-sm border-white/75 dark:border-white/10'
                          }`}
                        >
                          <input
                            id="auto-match-consent"
                            type="checkbox"
                            checked={consent}
                            aria-invalid={Boolean(consentError)}
                            aria-describedby={consentError ? 'auto-match-consent-error auto-match-consent-scope' : 'auto-match-consent-scope'}
                            onChange={(e) => {
                              setConsentTouched(true);
                              setConsent(e.target.checked);
                            }}
                            className="w-4 h-4 rounded accent-primary mt-1 cursor-pointer shrink-0"
                          />
                          <span className="text-sm text-slate-600 dark:text-slate-300 leading-snug">
                            {t('patient.autoMatch.consentText')}
                          </span>
                        </label>
                        <p
                          id="auto-match-consent-scope"
                          data-testid="auto-match-consent-scope"
                          className="text-sm text-tertiary px-1 leading-snug"
                        >
                          {t('patient.autoMatch.consentScopeNote')}
                        </p>
                        {consentError && (
                          <p
                            id="auto-match-consent-error"
                            role="alert"
                            data-testid="auto-match-consent-error"
                            className="text-xs font-semibold text-danger dark:text-danger-dark px-1"
                          >
                            {consentError}
                          </p>
                        )}
                      </div>

                      {/* Non-emergency safety notice */}
                      <div
                        data-testid="auto-match-emergency-reminder"
                        className="flex items-start gap-2 rounded-xl px-3 py-2.5 bg-warning-soft/70 dark:bg-warning-darkSoft/50 border border-warning/30 dark:border-warning-dark/30 text-sm text-warning dark:text-warning-dark"
                      >
                        <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" aria-hidden="true" />
                        <span className="font-semibold leading-snug">
                          {t('patient.autoMatch.emergencyReminder')}
                        </span>
                      </div>
                    </div>

                    {/* Sticky Footer */}
                    <div className="shrink-0 px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200/75 dark:border-white/10 bg-surface-shell/95 backdrop-blur-md">
                      <div className="grid grid-cols-[100px_1fr] gap-2.5">
                        <button
                          type="button"
                          onClick={onClose}
                          disabled={submitting}
                          className="neu-btn min-h-[2.875rem] rounded-2xl text-xs sm:text-sm font-extrabold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {t('patient.common.cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={submitting || !isFormReady}
                          data-testid="auto-match-submit"
                          className="neu-btn-primary min-h-[2.875rem] px-4 rounded-2xl text-sm font-extrabold shadow-card flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <span>
                            {submitting
                              ? t('patient.autoMatch.submittingBtn')
                              : t('patient.autoMatch.requestCaregiverBtn')}
                          </span>
                        </button>
                      </div>
                    </div>
                  </motion.form>
                ) : (
                  <motion.div
                    key="auto-match-waiting"
                    initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 16 }}
                    data-testid="auto-match-waiting"
                    className="flex-1 min-h-0 flex flex-col"
                  >
                    <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-6 text-center space-y-5">
                      <div
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                        data-testid="auto-match-status"
                        className="space-y-4"
                      >
                        {activeMatch.status === 'searching' && (
                          <>
                            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
                              {!prefersReducedMotion && (
                                <span className="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
                              )}
                              <div className="relative w-20 h-20 rounded-full neu-flat flex items-center justify-center text-link dark:text-primary-400">
                                <Broadcast className="w-9 h-9" weight="duotone" aria-hidden="true" />
                              </div>
                            </div>
                            <div className="space-y-2">
                              <span
                                data-testid="auto-match-elapsed"
                                className="inline-flex items-center px-3 py-1 rounded-full neu-flat-sm text-xs font-extrabold text-link dark:text-primary-400 tabular-nums"
                              >
                                {t('patient.autoMatch.elapsedLabel', {
                                  time: formatElapsedSeconds(activeMatch.created_at, elapsedNowMs),
                                })}
                              </span>
                              <p className="font-display text-lg sm:text-xl font-black text-slate-900 dark:text-white leading-snug">
                                {activeMatch.radius_expanded_count > 0
                                  ? t('patient.autoMatch.wideningHeading')
                                  : t('patient.autoMatch.searchingHeading')}
                              </p>
                              <p className="text-sm text-tertiary max-w-sm mx-auto leading-relaxed">
                                {activeMatch.radius_expanded_count > 0
                                  ? (activeMatch.dispatch_round || 1) > 1
                                    ? t('patient.autoMatch.wideningRoundBody', {
                                        round: activeMatch.dispatch_round,
                                        area: activeMatch.approximate_area || 'Muntinlupa City',
                                      })
                                    : t('patient.autoMatch.wideningBody', {
                                        area: activeMatch.approximate_area || 'Muntinlupa City',
                                      })
                                  : (activeMatch.dispatch_round || 1) > 1
                                    ? t('patient.autoMatch.searchingRoundBody', {
                                        round: activeMatch.dispatch_round,
                                        area: activeMatch.approximate_area || 'Muntinlupa City',
                                      })
                                    : t('patient.autoMatch.searchingBody', {
                                        area: activeMatch.approximate_area || 'Muntinlupa City',
                                      })}
                              </p>
                            </div>
                          </>
                        )}

                        {activeMatch.status === 'matched' && (
                          <>
                            <div className="w-20 h-20 mx-auto rounded-full bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark flex items-center justify-center">
                              <CheckCircle className="w-11 h-11" weight="duotone" aria-hidden="true" />
                            </div>
                            <div className="space-y-1.5">
                              <p className="font-display text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                                {t('patient.autoMatch.matchedHeading')}
                              </p>
                              <p className="text-sm text-tertiary max-w-sm mx-auto">
                                {matchedProviderName
                                  ? t('patient.autoMatch.matchedWithProviderBody', { name: matchedProviderName })
                                  : t('patient.autoMatch.matchedBody')}
                              </p>
                            </div>
                          </>
                        )}

                        {activeMatch.status === 'expired' && (
                          <>
                            <div className="w-20 h-20 mx-auto rounded-full bg-warning-soft dark:bg-warning-darkSoft text-warning dark:text-warning-dark flex items-center justify-center">
                              <WarningCircle className="w-11 h-11" weight="duotone" aria-hidden="true" />
                            </div>
                            <div className="space-y-1.5">
                              <p className="font-display text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                                {t('patient.autoMatch.expiredHeading')}
                              </p>
                              <p className="text-sm text-tertiary max-w-sm mx-auto">
                                {t('patient.autoMatch.expiredBody')}
                              </p>
                            </div>
                          </>
                        )}

                        {activeMatch.status === 'cancelled' && (
                          <div className="space-y-1.5 pt-2">
                            <p className="font-display text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                              {t('patient.autoMatch.cancelledHeading')}
                            </p>
                            <p className="text-sm text-tertiary max-w-sm mx-auto">
                              {t('patient.autoMatch.cancelledBody')}
                            </p>
                          </div>
                        )}
                      </div>

                      {activeMatch.status === 'searching' && (
                        <div
                          data-testid="auto-match-privacy-line"
                          className="flex items-start gap-2 text-left text-sm text-slate-600 dark:text-slate-300 px-1"
                        >
                          <ShieldCheck className="w-4 h-4 text-success dark:text-success-dark shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            {t('patient.autoMatch.waitingPrivacyLine', {
                              area: activeMatch.approximate_area || 'Muntinlupa City',
                            })}
                          </span>
                        </div>
                      )}

                      {/* Compact Request Summary */}
                      <div className="neu-inset rounded-2xl p-4 text-left space-y-2 border border-white/60 dark:border-white/5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-tertiary font-bold">{t('patient.providers.serviceTypeLabel')}</span>
                          <span className="font-extrabold text-slate-900 dark:text-white">
                            {translateService(activeMatch.service)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-tertiary font-bold">
                            {t('patient.providers.dateLabel')}
                          </span>
                          <span className="font-extrabold text-slate-900 dark:text-white">
                            {formatMatchDate(activeMatch.visit_date)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-tertiary font-bold">
                            {t('patient.providers.arrivalWindowLabel')}
                          </span>
                          <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {formatSlotLabel(activeMatch.visit_time, activeMatch.duration_minutes || 30)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-tertiary font-bold">
                            {t('patient.autoMatch.areaLabel')}
                          </span>
                          <span className="font-extrabold text-slate-900 dark:text-white">
                            {activeMatch.approximate_area || 'Muntinlupa City'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Waiting Footer */}
                    <div className="shrink-0 px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200/75 dark:border-white/10 bg-surface-shell/95 backdrop-blur-md">
                      {activeMatch.status === 'searching' && !confirmingCancel && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={cancelling}
                            onClick={onClose}
                            data-testid="auto-match-keep-background"
                            className="w-full neu-btn min-h-[2.875rem] px-4 rounded-2xl text-sm font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer disabled:opacity-50"
                          >
                            {t('patient.autoMatch.keepSearchingBgBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={cancelling}
                            onClick={() => setConfirmingCancel(true)}
                            data-testid="auto-match-cancel"
                            className="w-full neu-btn min-h-[2.875rem] px-4 rounded-2xl text-sm font-extrabold text-danger dark:text-danger-dark flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <span>{t('patient.autoMatch.cancelSearchBtn')}</span>
                          </button>
                        </div>
                      )}

                      {activeMatch.status === 'searching' && confirmingCancel && (
                        <div className="space-y-2.5" data-testid="auto-match-cancel-confirm-panel">
                          <p className="text-sm font-bold text-center text-slate-700 dark:text-slate-200">
                            {t('patient.autoMatch.confirmCancelPrompt')}
                          </p>
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={() => setConfirmingCancel(false)}
                              data-testid="auto-match-cancel-abort"
                              className="neu-btn min-h-[2.875rem] px-3 rounded-2xl text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                            >
                              {t('patient.autoMatch.keepSearchingBtn')}
                            </button>
                            <button
                              type="button"
                              disabled={cancelling}
                              onClick={handleCancelSearch}
                              data-testid="auto-match-cancel-confirm"
                              className="neu-btn min-h-[2.875rem] px-3 rounded-2xl text-xs sm:text-sm font-extrabold text-danger dark:text-danger-dark border border-danger/30 dark:border-danger-dark/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                              <span>
                                {cancelling
                                  ? t('patient.autoMatch.cancellingBtn')
                                  : t('patient.autoMatch.confirmCancelBtn')}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}

                      {activeMatch.status === 'matched' && (
                        <button
                          type="button"
                          data-testid="auto-match-view-requests"
                          onClick={() => {
                            onClose();
                            navigate('/patient/requests');
                          }}
                          className="w-full neu-btn-primary min-h-[2.875rem] rounded-2xl text-sm font-extrabold cursor-pointer"
                        >
                          {t('patient.autoMatch.viewMyRequestsBtn')}
                        </button>
                      )}

                      {(activeMatch.status === 'expired' || activeMatch.status === 'cancelled') && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={onClose}
                            className="neu-btn min-h-[2.875rem] rounded-2xl text-xs font-extrabold text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            {t('patient.autoMatch.browseManuallyBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={resetToForm}
                            className="neu-btn-primary min-h-[2.875rem] rounded-2xl text-xs font-extrabold cursor-pointer"
                          >
                            {t('patient.autoMatch.tryAnotherTimeBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
