import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  CaretRight,
  Check,
  Clock,
  Heart,
  Info,
  MapPin,
  ShieldCheck,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogDescription,
} from '@/shared/ui/dialog';
import { SlidingGlassPill } from '@/shared/ui';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOptionalTheme } from '@/contexts/ThemeContext';
import { WORKING_HOURS, getServiceDurationMinutes } from '@/config/constants';
import {
  toLocalDateKey,
  formatSlotLabel,
  isSundayDate,
  getNextBookableDateKey,
  getBookableDateOptions,
} from '@/lib/localDate';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import useBottomDrawerDrag from '@/hooks/useBottomDrawerDrag';
import useMediaQuery from '@/hooks/useMediaQuery';
import {
  getMatchableServices,
  createMatchRequest,
  getActiveMatchRequest,
} from '../services/matchingService';
import { usePatientMatch } from '../contexts/PatientMatchContext';
import { useMatchRequestWatcher } from '../hooks/useMatchRequestWatcher';
import PatientMatchWaitingView from './PatientMatchWaitingView';

const WORKING_HOURS_START = WORKING_HOURS.START;
const WORKING_HOURS_END = WORKING_HOURS.END;
const DESKTOP_QUERY = '(min-width: 1024px)';
const MOBILE_DRAWER_QUERY = '(max-width: 1023px)';

const FOCUS_RING_CLASS =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2';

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
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    const suffix = h < 12 ? 'AM' : 'PM';
    const shortLabel = `${hour12}:${String(min).padStart(2, '0')} ${suffix}`;
    slots.push({
      time,
      shortLabel,
      label: formatSlotLabel(time, durationMinutes),
      isMorning: h < 12,
    });
  }
  return slots;
}

function formatShortTime24(timeStr) {
  if (!timeStr) return '';
  const [hStr, mStr] = String(timeStr).split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return timeStr;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export default function AutoMatchModal({
  isOpen,
  onClose,
  patientHome,
  visitDestination,
  initialDraft = null,
  onOpenDestinationModal,
  onActiveSearchChange,
}) {
  const { user } = useAuth();
  const { t, isTagalog, translateService } = useLanguage();
  const navigate = useNavigate();
  const patientMatch = usePatientMatch();
  const useShellPanel = Boolean(patientMatch);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const osReducedMotion = useReducedMotion();
  const theme = useOptionalTheme();
  const prefersReducedMotion = Boolean(osReducedMotion || theme?.reducedMotion);
  const locale = isTagalog ? 'fil-PH' : 'en-US';

  // Express sheet navigation: 'main' | 'care' | 'when' | 'location'
  const [subView, setSubView] = useState('main');
  const [mode, setMode] = useState('now'); // 'now' | 'later'
  const [slotPeriod, setSlotPeriod] = useState('morning'); // 'morning' | 'afternoon'
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [servicesError, setServicesError] = useState(false);

  const [selectedService, setSelectedService] = useState('');
  const [selectedDate, setSelectedDate] = useState(() =>
    getNextBookableDateKey(new Date(), WORKING_HOURS_END)
  );
  const [selectedTime, setSelectedTime] = useState('');
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [dateError, setDateError] = useState('');
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [activeMatch, setActiveMatch] = useState(null);

  const asideRef = useRef(null);
  const headingRef = useRef(null);
  const scrollBodyRef = useRef(null);
  const careRowRef = useRef(null);
  const whenRowRef = useRef(null);
  const locationRowRef = useRef(null);
  const consentInputRef = useRef(null);
  const consentErrorId = useId();
  const consentScopeId = useId();
  const notesInputId = useId();
  const autoAdvancedDateRef = useRef(false);
  const servicesMountedRef = useRef(true);
  const initialDraftRef = useRef(initialDraft);
  initialDraftRef.current = initialDraft;

  const handleStandaloneStatusTransition = useCallback(
    (row) => {
      onActiveSearchChange?.(row?.status === 'searching');
    },
    [onActiveSearchChange]
  );

  const {
    matchedProvider,
    resetMatchedProvider,
    cancelling,
    elapsedNowMs,
    setElapsedNowMs,
    handleCancelSearch: handleStandaloneCancel,
  } = useMatchRequestWatcher({
    enabled: !useShellPanel,
    activeMatch,
    setActiveMatch,
    t,
    onStatusTransition: handleStandaloneStatusTransition,
  });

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

  const durationMinutes =
    selectedServiceMeta?.duration_minutes ?? getServiceDurationMinutes(selectedService);

  const availableSlots = useMemo(
    () => generateSlotCandidates(selectedDate, durationMinutes),
    [selectedDate, durationMinutes]
  );

  const todayKey = toLocalDateKey();
  const isAfterHoursToday = useMemo(() => {
    if (isSundayDate(todayKey)) return true;
    return generateSlotCandidates(todayKey, durationMinutes).length === 0;
  }, [todayKey, durationMinutes]);

  const morningSlots = useMemo(
    () => availableSlots.filter((s) => s.isMorning),
    [availableSlots]
  );
  const afternoonSlots = useMemo(
    () => availableSlots.filter((s) => !s.isMorning),
    [availableSlots]
  );

  const visibleSlots =
    mode === 'now'
      ? availableSlots.slice(0, 3)
      : slotPeriod === 'morning'
        ? morningSlots
        : afternoonSlots;

  // Keep AM/PM period aligned with open slots when date or duration changes
  useEffect(() => {
    if (slotPeriod === 'morning' && morningSlots.length === 0 && afternoonSlots.length > 0) {
      setSlotPeriod('afternoon');
    } else if (slotPeriod === 'afternoon' && afternoonSlots.length === 0 && morningSlots.length > 0) {
      setSlotPeriod('morning');
    }
  }, [slotPeriod, morningSlots.length, afternoonSlots.length]);

  // Auto-advance once if today has no remaining slots
  useEffect(() => {
    if (!isOpen || autoAdvancedDateRef.current) return;
    if (availableSlots.length > 0 || dateOptions.length === 0) return;
    const firstWithSlots = dateOptions.find(
      (opt) => generateSlotCandidates(opt.key, durationMinutes).length > 0
    );
    if (firstWithSlots && firstWithSlots.key !== selectedDate) {
      autoAdvancedDateRef.current = true;
      setSelectedDate(firstWithSlots.key);
    }
  }, [isOpen, availableSlots.length, dateOptions, durationMinutes, selectedDate]);

  // Reset validation state and restore preserved draft on open
  useEffect(() => {
    if (!isOpen) return;
    setAttemptedSubmit(false);
    setDateError('');
    const draft = initialDraftRef.current;
    if (draft) {
      const preferLater = draft.preferredMode === 'later';
      setMode(preferLater ? 'later' : 'now');
      setSubView(preferLater ? 'when' : 'main');
      if (draft.service) setSelectedService(draft.service);
      setNotes(draft.notes || '');
    } else {
      setSubView('main');
    }
  }, [isOpen, initialDraft]);

  // Pre-select earliest open slot
  useEffect(() => {
    if (availableSlots.length === 0) {
      if (selectedTime) setSelectedTime('');
      return;
    }
    if (!selectedTime || !availableSlots.some((s) => s.time === selectedTime)) {
      setSelectedTime(availableSlots[0].time);
    }
  }, [availableSlots, selectedTime]);

  // Sync active-search flag when inside app-shell PatientMatchProvider
  useEffect(() => {
    if (!useShellPanel) return;
    onActiveSearchChange?.(patientMatch.hasActiveSearch);
  }, [useShellPanel, patientMatch?.hasActiveSearch, onActiveSearchChange]);

  useEffect(() => {
    if (!useShellPanel || !isOpen || !patientMatch?.hasActiveSearch) return;
    patientMatch.openWaitingPanel();
    onClose?.();
  }, [useShellPanel, isOpen, patientMatch, onClose]);

  // Resume active search in standalone mode
  useEffect(() => {
    if (useShellPanel) return undefined;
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
  }, [useShellPanel, user?.id, onActiveSearchChange]);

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
      const preferredService = initialDraftRef.current?.service;
      setSelectedService((prev) => {
        if (prev && list.some((s) => s.service === prev)) return prev;
        if (preferredService && list.some((s) => s.service === preferredService)) {
          return preferredService;
        }
        return list[0]?.service || '';
      });
    } catch {
      if (servicesMountedRef.current) setServicesError(true);
    } finally {
      if (servicesMountedRef.current) setLoadingServices(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!isOpen || !user?.id) return;
    void loadServices();
  }, [isOpen, user?.id, loadServices]);

  useEffect(() => {
    setConfirmingCancel(false);
  }, [activeMatch?.id, activeMatch?.status, isOpen]);

  const destinationConfirmed = Boolean(
    visitDestination?.lat != null &&
      visitDestination?.lng != null &&
      visitDestination?.confirmed !== false
  );

  const formVisible = Boolean(
    isOpen &&
      (!useShellPanel || !patientMatch?.hasActiveSearch) &&
      (useShellPanel || !activeMatch)
  );

  useEffect(() => {
    if (!useShellPanel) return undefined;
    patientMatch.setFormOpen?.(formVisible);
    return () => {
      patientMatch.setFormOpen?.(false);
    };
  }, [useShellPanel, patientMatch, formVisible]);

  useBodyScrollLock(formVisible && !isDesktop);

  useEffect(() => {
    if (formVisible && isDesktop) {
      headingRef.current?.focus();
    }
  }, [formVisible, isDesktop, subView]);

  const navigateSubView = useCallback((nextView) => {
    setSubView(nextView);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, []);

  useEffect(() => {
    if (!formVisible || !isDesktop) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape' || submitting || cancelling) return;
      if (subView !== 'main') {
        navigateSubView('main');
        return;
      }
      onClose?.();
    };
    const handlePointerDownOutside = (event) => {
      if (submitting || cancelling) return;
      const target = event.target;
      if (!target || asideRef.current?.contains(target)) return;
      if (target.closest?.('[role="dialog"], [data-radix-portal]')) {
        return;
      }
      onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [formVisible, isDesktop, submitting, cancelling, subView, navigateSubView, onClose]);

  const { drawerMotionProps, dragHandleProps } = useBottomDrawerDrag({
    onClose,
    disabled: !formVisible || isDesktop || submitting || cancelling,
    mobileQuery: MOBILE_DRAWER_QUERY,
  });

  const handleModeSwitch = (nextMode) => {
    setMode(nextMode);
    setDateError('');
    if (nextMode === 'now' && dateOptions[0]) {
      setSelectedDate(dateOptions[0].key);
      setShowCustomDatePicker(false);
    }
  };

  const handleCustomDateChange = (value) => {
    if (!value) return;
    if (isSundayDate(value)) {
      setDateError(t('patient.providers.closedOnSundaysError'));
      return;
    }
    setDateError('');
    setSelectedDate(value);
  };

  const focusAndReveal = useCallback(
    (targetEl) => {
      if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      }
      if (targetEl && typeof targetEl.focus === 'function') {
        targetEl.focus();
      }
    },
    [prefersReducedMotion]
  );

  const handleSubmit = async (e) => {
    e?.preventDefault?.();

    if (subView !== 'main') {
      navigateSubView('main');
      return;
    }

    setAttemptedSubmit(true);
    setConsentTouched(true);

    if (!selectedService) {
      focusAndReveal(careRowRef.current);
      return;
    }
    if (!selectedDate || isSundayDate(selectedDate) || dateError || !selectedTime) {
      if (selectedDate && isSundayDate(selectedDate) && !dateError) {
        setDateError(t('patient.providers.closedOnSundaysError'));
      }
      focusAndReveal(whenRowRef.current);
      return;
    }
    if (!destinationConfirmed) {
      toast.error(t('patient.providers.pinBeforeBookingError'));
      focusAndReveal(locationRowRef.current);
      return;
    }
    if (!consent) {
      focusAndReveal(consentInputRef.current);
      return;
    }

    setSubmitting(true);
    try {
      const result = await createMatchRequest({
        service: selectedService,
        durationMinutes,
        date: selectedDate,
        time: selectedTime,
        notes: notes.trim(),
        destination: visitDestination,
        consent: true,
      });

      const matchRow = {
        id: result.id,
        patient_id: user?.id,
        service: selectedService,
        duration_minutes: durationMinutes,
        visit_date: selectedDate,
        visit_time: selectedTime.length === 5 ? `${selectedTime}:00` : selectedTime,
        approximate_area: result.approximate_area || '',
        status: result.status || 'searching',
        radius_multiplier: result.radius_multiplier ?? 1,
        radius_expanded_count: result.radius_expanded_count ?? 0,
        dispatch_round: result.dispatch_round ?? 1,
        created_at: result.created_at || new Date().toISOString(),
      };

      const draft = {
        service: selectedService,
        notes: notes.trim(),
        preferredMode: mode,
      };

      if (useShellPanel) {
        patientMatch.startWatchingMatch(matchRow, { open: true, draft });
        onClose?.();
      } else {
        resetMatchedProvider();
        setElapsedNowMs(Date.now());
        setActiveMatch(matchRow);
        onActiveSearchChange?.(matchRow.status === 'searching');
      }
    } catch (err) {
      toast.error(err?.message || t('patient.autoMatch.startErrorToast'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStandaloneCloseWaiting = () => {
    if (cancelling) return;
    if (activeMatch && activeMatch.status !== 'searching' && activeMatch.status !== 'matched') {
      setActiveMatch(null);
      resetMatchedProvider();
    }
    onClose?.();
  };

  // Standalone waiting view when no outer PatientMatchProvider exists
  if (!useShellPanel && activeMatch) {
    return (
      <PatientMatchWaitingView
        isOpen={isOpen}
        match={activeMatch}
        matchedProviderName={matchedProvider.name}
        matchedProviderAvatarUrl={matchedProvider.avatarUrl}
        matchedProviderVerified={matchedProvider.isVerified}
        matchedProviderLoaded={matchedProvider.loaded}
        elapsedNowMs={elapsedNowMs}
        cancelling={cancelling}
        confirmingCancel={confirmingCancel}
        onSetConfirmingCancel={setConfirmingCancel}
        onKeepInBackground={handleStandaloneCloseWaiting}
        onConfirmCancel={handleStandaloneCancel}
        onViewMyRequests={() => {
          const highlightId = activeMatch.matched_request_id;
          setActiveMatch(null);
          resetMatchedProvider();
          onClose?.();
          navigate(
            highlightId
              ? `/patient/requests?highlight=${encodeURIComponent(highlightId)}`
              : '/patient/requests'
          );
        }}
        onMessageProvider={() => {
          const providerId = activeMatch.matched_provider_id;
          setActiveMatch(null);
          resetMatchedProvider();
          onClose?.();
          navigate(
            providerId
              ? `/patient/messages?provider=${encodeURIComponent(providerId)}`
              : '/patient/messages'
          );
        }}
        onBrowseProviders={() => {
          setActiveMatch(null);
          resetMatchedProvider();
          onClose?.();
          navigate('/patient/providers');
        }}
        onTryAnotherTime={() => {
          setActiveMatch(null);
          resetMatchedProvider();
          setMode('later');
          setSubView('when');
        }}
      />
    );
  }

  if (!formVisible) return null;

  const activeDateOption = dateOptions.find((d) => d.key === selectedDate);
  const shortDateLabel =
    activeDateOption?.label ||
    (activeDateOption?.dayName && activeDateOption?.dateNum
      ? `${activeDateOption.dayName} ${activeDateOption.dateNum}`
      : selectedDate);
  const shortTimeLabel = formatShortTime24(selectedTime);

  const whenRowValue = (() => {
    if (!selectedTime) return t('patient.autoMatch.expressSelectTimePrompt');
    const whenJoined = `${shortDateLabel}, ${shortTimeLabel}`;
    if (mode === 'now') {
      return isAfterHoursToday
        ? t('patient.autoMatch.expressNextOpeningSummary', { when: whenJoined })
        : t('patient.autoMatch.expressSoonestSummary', { when: whenJoined });
    }
    return `${shortDateLabel} · ${shortTimeLabel}`;
  })();

  const careRowValue = selectedService
    ? `${translateService(selectedService)} · ${t('patient.autoMatch.serviceTileDuration', {
        mins: durationMinutes,
      })}`
    : t('patient.autoMatch.expressSelectServicePrompt');

  const displayAddress =
    visitDestination?.address ||
    patientHome?.address ||
    t('patient.providers.pinLocationPlaceholder');

  const headerTitleText =
    subView === 'care'
      ? t('patient.autoMatch.expressCareHeading')
      : subView === 'when'
        ? t('patient.autoMatch.whenStepLabel')
        : subView === 'location'
          ? t('patient.autoMatch.expressLocationHeading')
          : t('patient.autoMatch.radarLauncherLabel');

  const renderHeading = () =>
    !isDesktop ? (
      <DialogPrimitive.Title asChild>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-display font-bold text-[17px] text-match-ink tracking-tight leading-snug mc-step-region outline-none truncate"
        >
          {headerTitleText}
        </h2>
      </DialogPrimitive.Title>
    ) : (
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="font-display font-bold text-[17px] text-match-ink tracking-tight leading-snug mc-step-region outline-none truncate"
      >
        {headerTitleText}
      </h2>
    );

  const sheetBody = (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 flex-1">
      {/* Mobile swipe drag indicator */}
      {!isDesktop && (
        <div className="flex justify-center pt-2 pb-0.5 shrink-0" {...dragHandleProps}>
          <div className="w-9 h-1 rounded-full bg-match-muted/35" aria-hidden="true" />
        </div>
      )}

      {/* Pinned Header */}
      <div
        className={`shrink-0 flex items-center justify-between gap-2 border-b border-match-border ${
          subView === 'main' ? 'pl-[18px] pr-2.5 py-2.5' : 'pl-2 pr-3 py-2'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {subView !== 'main' && (
            <button
              type="button"
              data-testid="auto-match-subview-back"
              onClick={() => navigateSubView('main')}
              aria-label={t('patient.autoMatch.backToScheduleBtn')}
              className={`w-11 h-11 rounded-2xl text-match-muted hover:text-match-ink hover:bg-match-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              <ArrowLeft className="w-[18px] h-[18px]" weight="bold" aria-hidden="true" />
            </button>
          )}
          {renderHeading()}
        </div>

        {subView === 'main' && (
          <button
            type="button"
            disabled={submitting}
            onClick={() => onClose?.()}
            data-testid="auto-match-close"
            aria-label={t('patient.autoMatch.closeFormAria')}
            className={`w-11 h-11 rounded-2xl text-match-muted hover:text-match-ink hover:bg-match-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
          >
            <X className="w-[18px] h-[18px]" weight="bold" aria-hidden="true" />
          </button>
        )}
      </div>

      {!isDesktop && (
        <DialogDescription className="sr-only">
          {t('patient.autoMatch.modalSubtitle')}
        </DialogDescription>
      )}

      {/* Scrollable Body */}
      <div
        ref={scrollBodyRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
      >
        {subView === 'main' && (
          <div data-testid="auto-match-express-main">
            {/* 3 Hairline Smart-Default Summary Rows */}
            <div className="px-[18px] divide-y divide-match-border">
              {/* Row 1: Care */}
              <div className="py-1">
                {servicesError ? (
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-[38px] h-[38px] rounded-xl bg-danger-soft dark:bg-danger-darkSoft text-match-destructive flex items-center justify-center shrink-0"
                      >
                        <WarningCircle className="w-[18px] h-[18px]" weight="fill" />
                      </span>
                      <span className="text-xs font-semibold text-match-destructive leading-snug">
                        {t('patient.autoMatch.loadServicesError')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={loadServices}
                      className={`min-h-[44px] px-2.5 rounded-xl text-xs font-bold text-match-primary hover:bg-match-surface shrink-0 cursor-pointer ${FOCUS_RING_CLASS}`}
                    >
                      {t('patient.autoMatch.retryServicesBtn')}
                    </button>
                  </div>
                ) : (
                  <button
                    ref={careRowRef}
                    type="button"
                    data-testid="auto-match-row-care"
                    disabled={loadingServices || services.length === 0}
                    onClick={() => navigateSubView('care')}
                    className={`w-full min-h-[60px] py-2.5 flex items-center justify-between gap-3 text-left transition-opacity cursor-pointer disabled:cursor-default ${FOCUS_RING_CLASS}`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        aria-hidden="true"
                        className="w-[38px] h-[38px] rounded-xl bg-match-surface text-match-primary flex items-center justify-center shrink-0"
                      >
                        <Heart className="w-[18px] h-[18px]" weight="regular" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block text-xs text-match-muted leading-tight">
                          {t('patient.autoMatch.expressCareLabel')}
                        </span>
                        {loadingServices ? (
                          <span
                            aria-busy="true"
                            className="mt-1.5 block h-4 w-36 rounded-md bg-match-surface animate-pulse"
                          />
                        ) : services.length === 0 ? (
                          <span className="block text-xs font-medium text-match-muted mt-0.5">
                            {t('patient.autoMatch.noServicesAvailable')}
                          </span>
                        ) : (
                          <span className="block font-display font-bold text-sm text-match-ink truncate mt-0.5 tabular-nums">
                            {careRowValue}
                          </span>
                        )}
                      </div>
                    </div>
                    {!loadingServices && services.length > 0 && (
                      <CaretRight
                        className="w-4 h-4 text-match-muted shrink-0"
                        weight="bold"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )}
                {attemptedSubmit && !selectedService && services.length > 0 && (
                  <p
                    role="alert"
                    data-testid="auto-match-service-error"
                    className="pb-2 text-xs font-semibold text-match-destructive"
                  >
                    {t('patient.autoMatch.serviceRequiredError')}
                  </p>
                )}
              </div>

              {/* Row 2: When */}
              <div className="py-1">
                <button
                  ref={whenRowRef}
                  type="button"
                  data-testid="auto-match-row-when"
                  onClick={() => navigateSubView('when')}
                  className={`w-full min-h-[60px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer ${FOCUS_RING_CLASS}`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className="w-[38px] h-[38px] rounded-xl bg-match-surface text-match-primary flex items-center justify-center shrink-0"
                    >
                      <Clock className="w-[18px] h-[18px]" weight="regular" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs text-match-muted leading-tight">
                        {t('patient.autoMatch.detailWhenLabel')}
                      </span>
                      <span className="block font-display font-bold text-sm text-match-ink truncate mt-0.5 tabular-nums">
                        {whenRowValue}
                      </span>
                    </div>
                  </div>
                  <CaretRight
                    className="w-4 h-4 text-match-muted shrink-0"
                    weight="bold"
                    aria-hidden="true"
                  />
                </button>
                {attemptedSubmit && (!selectedTime || dateError) && (
                  <p
                    role="alert"
                    data-testid="auto-match-time-error"
                    className="pb-2 text-xs font-semibold text-match-destructive"
                  >
                    {dateError || t('patient.autoMatch.timeRequiredError')}
                  </p>
                )}
              </div>

              {/* Row 3: Home Location & Optional Note */}
              <div className="py-1" data-testid="auto-match-location-card">
                <button
                  ref={locationRowRef}
                  type="button"
                  data-testid="auto-match-row-location"
                  onClick={() => {
                    if (!destinationConfirmed && !notes.trim()) {
                      onOpenDestinationModal?.();
                    } else {
                      navigateSubView('location');
                    }
                  }}
                  className={`w-full min-h-[60px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer ${FOCUS_RING_CLASS}`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className={`w-[38px] h-[38px] rounded-xl flex items-center justify-center shrink-0 ${
                        destinationConfirmed
                          ? 'bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark'
                          : attemptedSubmit
                            ? 'bg-danger-soft dark:bg-danger-darkSoft text-match-destructive'
                            : 'bg-warning-soft dark:bg-warning-darkSoft text-warning dark:text-warning-dark'
                      }`}
                    >
                      <MapPin className="w-[18px] h-[18px]" weight="regular" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block text-xs leading-tight ${
                          attemptedSubmit && !destinationConfirmed
                            ? 'font-semibold text-match-destructive'
                            : 'text-match-muted'
                        }`}
                      >
                        {destinationConfirmed
                          ? notes.trim()
                            ? `${t('patient.autoMatch.expressHomePinned')} · ${t('patient.autoMatch.expressNoteAdded')}`
                            : t('patient.autoMatch.expressHomePinned')
                          : t('patient.autoMatch.expressPinRequired')}
                      </span>
                      <span className="block font-display font-bold text-sm text-match-ink truncate mt-0.5">
                        {displayAddress}
                      </span>
                    </div>
                  </div>
                  <CaretRight
                    className="w-4 h-4 text-match-muted shrink-0"
                    weight="bold"
                    aria-hidden="true"
                  />
                </button>
                {attemptedSubmit && !destinationConfirmed && (
                  <p
                    role="alert"
                    data-testid="auto-match-location-error"
                    className="pb-2 text-xs font-semibold text-match-destructive"
                  >
                    {t('patient.providers.pinBeforeBookingError')}
                  </p>
                )}
              </div>
            </div>

            {/* Inline RA 10173 Consent + 911 Non-Emergency Notice */}
            <div className="px-[18px] pt-3 pb-3.5 border-t border-match-border space-y-2.5">
              <div>
                <label className="flex items-start gap-2.5 py-1 cursor-pointer select-none min-h-[44px]">
                  <span className="relative mt-0.5 shrink-0">
                    <input
                      ref={consentInputRef}
                      type="checkbox"
                      checked={consent}
                      aria-invalid={(attemptedSubmit || consentTouched) && !consent ? 'true' : undefined}
                      aria-describedby={
                        (attemptedSubmit || consentTouched) && !consent
                          ? `${consentScopeId} ${consentErrorId}`
                          : consentScopeId
                      }
                      onChange={(e) => {
                        setConsent(e.target.checked);
                        setConsentTouched(true);
                      }}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-5 h-5 rounded-[6px] flex items-center justify-center transition-colors peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-[var(--focus-ring)] peer-focus-visible:outline-offset-2 ${
                        consent
                          ? 'bg-match-primary text-match-on-primary border border-match-primary'
                          : 'bg-match-surface border border-match-border'
                      }`}
                    >
                      {consent && <Check className="w-3.5 h-3.5" weight="bold" />}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-match-ink leading-snug">
                      {t('patient.autoMatch.consentText')}
                    </span>
                    <span
                      id={consentScopeId}
                      data-testid="auto-match-consent-scope"
                      className="block text-xs text-match-muted leading-snug mt-1"
                    >
                      {t('patient.autoMatch.consentScopeNote')}
                    </span>
                  </span>
                </label>

                {(attemptedSubmit || consentTouched) && !consent && (
                  <p
                    id={consentErrorId}
                    role="alert"
                    data-testid="auto-match-consent-error"
                    className="pl-7 text-xs font-semibold text-match-destructive mt-1"
                  >
                    {t('patient.providers.consentRequiredError')}
                  </p>
                )}
              </div>

              <p
                data-testid="auto-match-emergency-note"
                className="flex items-start gap-1.5 text-xs text-match-muted leading-snug"
              >
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('patient.autoMatch.emergencyReminder')}</span>
              </p>
            </div>
          </div>
        )}

        {/* Push-In Sub-View: Care Picker */}
        {subView === 'care' && (
          <div data-testid="auto-match-subview-care" className="px-[18px] py-2">
            <div
              role="radiogroup"
              aria-label={t('patient.autoMatch.expressCareHeading')}
              data-testid="auto-match-service-grid"
              className="divide-y divide-match-border"
            >
              {services.map((item) => {
                const isSelected = selectedService === item.service;
                const mins = item.duration_minutes ?? getServiceDurationMinutes(item.service);
                const count = Number(item.provider_count) || 0;
                return (
                  <button
                    key={item.service}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-testid={`auto-match-service-${item.service}`}
                    onClick={() => {
                      setSelectedService(item.service);
                      navigateSubView('main');
                    }}
                    className={`w-full min-h-[54px] py-2.5 px-2.5 -mx-2.5 flex items-center justify-between gap-3 text-left rounded-xl transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary-soft dark:bg-primary-800'
                        : 'hover:bg-match-surface'
                    } ${FOCUS_RING_CLASS}`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block font-display font-bold text-sm text-match-ink truncate">
                        {translateService(item.service)}
                      </span>
                      <span className="block text-xs text-match-muted mt-0.5 tabular-nums truncate">
                        {count > 0
                          ? t('patient.autoMatch.serviceTileDurationOnline', { mins, count })
                          : t('patient.autoMatch.serviceTileDuration', { mins })}
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border-2 ${
                        isSelected
                          ? 'bg-match-primary border-match-primary text-match-on-primary'
                          : 'border-match-border'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" weight="bold" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Push-In Sub-View: When Picker (Now / Later + Dates + AM/PM + 3-Col Slots) */}
        {subView === 'when' && (
          <div data-testid="auto-match-subview-when" className="px-[18px] py-3.5 space-y-3.5">
            <div
              role="tablist"
              aria-label={t('patient.autoMatch.whenStepLabel')}
              className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-match-surface border border-match-border"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'now'}
                data-testid="auto-match-mode-now"
                onClick={() => handleModeSwitch('now')}
                className={`relative min-h-[40px] px-2.5 rounded-xl text-xs font-display transition-colors cursor-pointer ${
                  mode === 'now'
                    ? 'text-link font-bold'
                    : 'text-match-muted font-semibold hover:text-match-ink'
                } ${FOCUS_RING_CLASS}`}
              >
                {mode === 'now' && <SlidingGlassPill layoutId="automatch-mode-pill" />}
                <span className="relative z-10">
                  {isAfterHoursToday
                    ? t('patient.autoMatch.careNextOpeningTab')
                    : t('patient.autoMatch.careNowTab')}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'later'}
                data-testid="auto-match-mode-later"
                onClick={() => handleModeSwitch('later')}
                className={`relative min-h-[40px] px-2.5 rounded-xl text-xs font-display transition-colors cursor-pointer ${
                  mode === 'later'
                    ? 'text-link font-bold'
                    : 'text-match-muted font-semibold hover:text-match-ink'
                } ${FOCUS_RING_CLASS}`}
              >
                {mode === 'later' && <SlidingGlassPill layoutId="automatch-mode-pill" />}
                <span className="relative z-10">{t('patient.autoMatch.scheduleLaterTab')}</span>
              </button>
            </div>

            {mode === 'now' && isAfterHoursToday && (
              <p
                role="status"
                data-testid="auto-match-after-hours-note"
                className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2 leading-snug"
              >
                {t('patient.autoMatch.afterHoursBanner', { date: shortDateLabel })}
              </p>
            )}

            {mode === 'later' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-match-muted">
                    {t('patient.providers.appointmentDatesAria')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCustomDatePicker((v) => !v)}
                    className={`min-h-[36px] px-2 rounded-xl text-xs font-bold text-match-primary hover:bg-match-surface cursor-pointer ${FOCUS_RING_CLASS}`}
                  >
                    {showCustomDatePicker
                      ? t('patient.common.cancel')
                      : t('patient.providers.otherDateBtn')}
                  </button>
                </div>

                <div
                  role="listbox"
                  aria-label={t('patient.providers.appointmentDatesAria')}
                  className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {dateOptions.map((opt) => {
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
                        }}
                        className={`shrink-0 min-h-[44px] px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-match-primary text-match-on-primary'
                            : 'bg-match-surface border border-match-border text-match-ink hover:border-match-primary/45'
                        } ${FOCUS_RING_CLASS}`}
                      >
                        {opt.label || `${opt.dayName} ${opt.dateNum}`}
                      </button>
                    );
                  })}
                </div>

                {showCustomDatePicker && (
                  <input
                    type="date"
                    aria-label={t('patient.providers.customDateLabel')}
                    value={selectedDate}
                    min={toLocalDateKey()}
                    onChange={(e) => handleCustomDateChange(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl px-3 py-2 text-sm text-match-ink bg-match-surface border border-match-border"
                  />
                )}

                {dateError && (
                  <p role="alert" className="text-xs font-semibold text-match-destructive">
                    {dateError}
                  </p>
                )}
              </div>
            )}

            <fieldset className="space-y-2.5 border-0 p-0 m-0">
              <legend className="text-xs font-semibold text-match-muted mb-2">
                {shortDateLabel}
              </legend>

              {mode === 'later' && availableSlots.length > 0 && (
                <div
                  role="tablist"
                  aria-label={t('patient.autoMatch.preferredTimeLabel')}
                  data-testid="auto-match-slot-period-tabs"
                  className="flex items-center gap-2"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={slotPeriod === 'morning'}
                    data-testid="auto-match-period-morning"
                    onClick={() => setSlotPeriod('morning')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      slotPeriod === 'morning'
                        ? 'bg-primary-soft dark:bg-primary-800 text-match-primary'
                        : 'text-match-muted hover:text-match-ink hover:bg-match-surface'
                    } ${FOCUS_RING_CLASS}`}
                  >
                    {t('patient.providers.periodSlotsOpen', {
                      period: t('patient.providers.morningPeriod'),
                      count: morningSlots.length,
                    })}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={slotPeriod === 'afternoon'}
                    data-testid="auto-match-period-afternoon"
                    onClick={() => setSlotPeriod('afternoon')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      slotPeriod === 'afternoon'
                        ? 'bg-primary-soft dark:bg-primary-800 text-match-primary'
                        : 'text-match-muted hover:text-match-ink hover:bg-match-surface'
                    } ${FOCUS_RING_CLASS}`}
                  >
                    {t('patient.providers.periodSlotsOpen', {
                      period: t('patient.providers.afternoonPeriod'),
                      count: afternoonSlots.length,
                    })}
                  </button>
                </div>
              )}

              {availableSlots.length === 0 ? (
                <p className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2.5">
                  {t('patient.providers.noSlotsLeftToday')}
                </p>
              ) : visibleSlots.length === 0 ? (
                <p className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2.5">
                  {t('patient.providers.noPeriodSlots', {
                    period:
                      slotPeriod === 'morning'
                        ? t('patient.providers.morningPeriod')
                        : t('patient.providers.afternoonPeriod'),
                  })}
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {visibleSlots.map((slot) => {
                    const isSelected = selectedTime === slot.time;
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={slot.label}
                        onClick={() => setSelectedTime(slot.time)}
                        className={`min-h-[44px] px-2 rounded-xl text-[13px] font-bold transition-colors cursor-pointer tabular-nums ${
                          isSelected
                            ? 'bg-match-primary text-match-on-primary'
                            : 'bg-match-surface border border-match-border text-match-ink hover:border-match-primary/45'
                        } ${FOCUS_RING_CLASS}`}
                      >
                        {slot.shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>
          </div>
        )}

        {/* Push-In Sub-View: Location Pin & Optional Caregiver Note */}
        {subView === 'location' && (
          <div data-testid="auto-match-subview-location" className="px-[18px] py-3.5 space-y-4">
            <div className="space-y-2.5 pb-3.5 border-b border-match-border">
              <div className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    destinationConfirmed
                      ? 'bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark'
                      : 'bg-warning-soft dark:bg-warning-darkSoft text-warning dark:text-warning-dark'
                  }`}
                >
                  <MapPin className="w-[18px] h-[18px]" weight="fill" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-match-muted">
                    {destinationConfirmed
                      ? t('patient.autoMatch.expressHomePinned')
                      : t('patient.autoMatch.expressPinRequired')}
                  </p>
                  <p className="font-display font-bold text-sm text-match-ink leading-snug mt-0.5">
                    {displayAddress}
                  </p>
                </div>
              </div>

              <p className="flex items-start gap-1.5 text-xs text-match-muted leading-snug">
                <ShieldCheck
                  className="w-4 h-4 text-success dark:text-success-dark shrink-0 mt-0.5"
                  weight="fill"
                  aria-hidden="true"
                />
                <span>{t('patient.autoMatch.barangayPrivacySub')}</span>
              </p>

              <button
                type="button"
                data-testid="auto-match-change-location"
                onClick={() => onOpenDestinationModal?.()}
                className={`w-full min-h-[44px] px-3.5 rounded-2xl bg-match-surface border border-match-border text-xs font-display font-bold text-match-ink hover:border-match-primary/45 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
              >
                {destinationConfirmed
                  ? t('patient.autoMatch.expressChangePinBtn')
                  : t('patient.providers.pinLocationBtn')}
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={notesInputId}
                className="block text-xs font-semibold text-match-muted"
              >
                {t('patient.autoMatch.notesInputLabel')}
              </label>
              <textarea
                id={notesInputId}
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('patient.autoMatch.notesPlaceholder')}
                className="w-full rounded-2xl px-3 py-2.5 text-sm text-match-ink placeholder:text-match-muted bg-match-surface border border-match-border resize-y"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom CTA Footer */}
      <div className="shrink-0 px-[18px] pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-match-border bg-match-bg">
        {subView === 'main' ? (
          <button
            type="submit"
            disabled={submitting || loadingServices || services.length === 0}
            data-testid="auto-match-submit"
            className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-sm mc-neu-btn-primary transition-transform active:scale-[0.985] disabled:opacity-55 cursor-pointer ${FOCUS_RING_CLASS}`}
          >
            {submitting
              ? t('patient.autoMatch.submittingBtn')
              : t('patient.autoMatch.submitBtn')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="auto-match-subview-done"
            onClick={() => navigateSubView('main')}
            className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-sm mc-neu-btn-primary transition-transform active:scale-[0.985] cursor-pointer ${FOCUS_RING_CLASS}`}
          >
            {t('patient.autoMatch.expressDoneBtn')}
          </button>
        )}
      </div>
    </form>
  );

  if (isDesktop) {
    return (
      <aside
        ref={asideRef}
        aria-label={t('patient.autoMatch.modalTitle')}
        data-testid="auto-match-modal"
        className="fixed bottom-5 right-5 z-overlay w-[356px] max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden rounded-[24px] mc-neu-sheet font-sans overscroll-contain"
      >
        {sheetBody}
      </aside>
    );
  }

  return (
    <Dialog open={formVisible} onOpenChange={(open) => !open && !submitting && onClose?.()}>
      <DialogPortal>
        <DialogOverlay className="fixed inset-0 z-overlay bg-ink/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          asChild
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            headingRef.current?.focus();
          }}
        >
          <motion.div
            data-testid="auto-match-modal"
            {...(prefersReducedMotion ? {} : drawerMotionProps)}
            className="fixed inset-x-0 bottom-0 z-overlay mx-auto w-full max-w-[390px] max-h-[88dvh] flex flex-col overflow-hidden rounded-t-[24px] mc-neu-sheet font-sans outline-none overscroll-contain"
          >
            {sheetBody}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
