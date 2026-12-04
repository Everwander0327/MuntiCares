import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Check, WarningCircle } from '@phosphor-icons/react';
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
import { formatMatchWhen } from '../lib/matchFormatting';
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

  const [step, setStep] = useState(1); // 1: Care & time, 2: Location & consent
  const [mode, setMode] = useState('now'); // 'now' | 'later'
  const [slotPeriod, setSlotPeriod] = useState('morning'); // 'morning' | 'afternoon'
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(false);
  const [servicesError, setServicesError] = useState(false);
  const [showAllServices, setShowAllServices] = useState(false);

  const [selectedService, setSelectedService] = useState('');
  const [selectedDate, setSelectedDate] = useState(() =>
    getNextBookableDateKey(new Date(), WORKING_HOURS_END)
  );
  const [selectedTime, setSelectedTime] = useState('');
  const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
  const [showNotesInput, setShowNotesInput] = useState(false);
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [dateError, setDateError] = useState('');
  const [attemptedStep1, setAttemptedStep1] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [activeMatch, setActiveMatch] = useState(null);

  const asideRef = useRef(null);
  const headingRef = useRef(null);
  const stepRegionRef = useRef(null);
  const scrollBodyRef = useRef(null);
  const serviceSectionRef = useRef(null);
  const dateSectionRef = useRef(null);
  const timeSectionRef = useRef(null);
  const locationCardRef = useRef(null);
  const pinLocationBtnRef = useRef(null);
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
      ? availableSlots.slice(0, 4)
      : slotPeriod === 'morning'
        ? morningSlots
        : afternoonSlots;
  const visibleServices = showAllServices ? services : services.slice(0, 4);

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

  // Reset step, validation banners, and restore any preserved draft on open
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setAttemptedStep1(false);
    setAttemptedSubmit(false);
    setDateError('');
    const draft = initialDraftRef.current;
    if (draft) {
      setMode(draft.preferredMode === 'later' ? 'later' : 'now');
      if (draft.service) setSelectedService(draft.service);
      const draftNotes = draft.notes || '';
      setNotes(draftNotes);
      setShowNotesInput(Boolean(draftNotes));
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
  }, [formVisible, isDesktop]);

  useEffect(() => {
    if (!formVisible || !isDesktop) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting && !cancelling) {
        onClose?.();
      }
    };
    const handlePointerDownOutside = (event) => {
      if (submitting || cancelling) return;
      const target = event.target;
      if (!target || asideRef.current?.contains(target)) return;
      // Keep open when interacting with nested modals/popovers (e.g. VisitDestinationModal)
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
  }, [formVisible, isDesktop, submitting, cancelling, onClose]);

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
    (targetEl, scrollEl = targetEl) => {
      if (scrollEl && typeof scrollEl.scrollIntoView === 'function') {
        scrollEl.scrollIntoView({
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

  const validateStep1 = useCallback(() => {
    setAttemptedStep1(true);
    if (!selectedService) {
      const firstServiceBtn = serviceSectionRef.current?.querySelector('button[role="radio"]');
      focusAndReveal(firstServiceBtn || serviceSectionRef.current, serviceSectionRef.current);
      return false;
    }
    if (!selectedDate || isSundayDate(selectedDate) || dateError) {
      if (selectedDate && isSundayDate(selectedDate) && !dateError) {
        setDateError(t('patient.providers.closedOnSundaysError'));
      }
      const dateFocusTarget =
        dateSectionRef.current?.querySelector('input, button[role="option"], button') ||
        dateSectionRef.current;
      focusAndReveal(dateFocusTarget, dateSectionRef.current);
      return false;
    }
    if (!selectedTime) {
      const firstSlotBtn = timeSectionRef.current?.querySelector('button');
      focusAndReveal(firstSlotBtn || timeSectionRef.current, timeSectionRef.current);
      return false;
    }
    return true;
  }, [selectedService, selectedDate, selectedTime, dateError, focusAndReveal, t]);

  const handleContinueToStep2 = useCallback(() => {
    if (!validateStep1()) return;
    setStep(2);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
    window.requestAnimationFrame?.(() => {
      stepRegionRef.current?.focus();
    });
  }, [validateStep1]);

  const handleBackToStep1 = useCallback(() => {
    setStep(1);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
    window.requestAnimationFrame?.(() => {
      stepRegionRef.current?.focus();
    });
  }, []);

  const handleSubmit = async (e) => {
    e?.preventDefault?.();

    if (step === 1) {
      handleContinueToStep2();
      return;
    }

    setAttemptedSubmit(true);
    setConsentTouched(true);

    if (!selectedService || !selectedDate || !selectedTime || isSundayDate(selectedDate) || dateError) {
      setStep(1);
      return;
    }
    if (!destinationConfirmed) {
      toast.error(t('patient.providers.pinBeforeBookingError'));
      focusAndReveal(pinLocationBtnRef.current, locationCardRef.current);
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
          setStep(1);
        }}
      />
    );
  }

  if (!formVisible) return null;

  const activeDateOption = dateOptions.find((d) => d.key === selectedDate);
  const dateHeadingSuffix =
    activeDateOption?.label ||
    (activeDateOption?.dayName && activeDateOption?.dateNum
      ? `${activeDateOption.dayName}, ${activeDateOption.dateNum}`
      : selectedDate);
  const displayAddress =
    visitDestination?.address || patientHome?.address || t('patient.providers.pinLocationPlaceholder');

  const stepLabel =
    step === 1
      ? t('patient.autoMatch.stepCareTime')
      : t('patient.autoMatch.stepLocationConsent');

  const recapServiceSummary = selectedService
    ? t('patient.autoMatch.serviceWithDuration', {
        service: translateService(selectedService),
        mins: durationMinutes,
      })
    : '';
  const recapWhenSummary = selectedDate && selectedTime
    ? formatMatchWhen(
        selectedDate,
        selectedTime,
        durationMinutes,
        locale,
        t('patient.autoMatch.timeRangeTo')
      )
    : dateHeadingSuffix;

  const sheetBody = (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 flex-1">
      {/* Compact Pinned Header + Step Bar (no X button — dismiss via Escape, backdrop, swipe, or outside click) */}
      <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-match-border space-y-2">
        {/* Drag handle (mobile only) */}
        {!isDesktop && (
          <div className="flex justify-center -mt-1" {...dragHandleProps}>
            <div className="w-9 h-1 rounded-full bg-match-muted/35" aria-hidden="true" />
          </div>
        )}

        <div className="flex items-baseline justify-between gap-2">
          {!isDesktop ? (
            <DialogPrimitive.Title asChild>
              <h2
                ref={headingRef}
                tabIndex={-1}
                className="font-display font-bold text-base text-match-ink tracking-tight leading-snug mc-step-region outline-none"
              >
                {t('patient.autoMatch.modalTitle')}
              </h2>
            </DialogPrimitive.Title>
          ) : (
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="font-display font-bold text-base text-match-ink tracking-tight leading-snug mc-step-region outline-none"
            >
              {t('patient.autoMatch.modalTitle')}
            </h2>
          )}
          <span
            data-testid="auto-match-step-indicator"
            className="text-[11px] font-semibold text-match-primary shrink-0 tabular-nums"
          >
            {t('patient.autoMatch.stepCounter', { current: step, total: 2 })} · {stepLabel}
          </span>
        </div>

        {!isDesktop && (
          <DialogDescription className="sr-only">
            {t('patient.autoMatch.modalSubtitle')}
          </DialogDescription>
        )}

        <div className="grid grid-cols-2 gap-1" aria-hidden="true">
          <span className="h-[3px] rounded-full bg-match-primary" />
          <span
            className={`h-[3px] rounded-full transition-colors ${
              step === 2 ? 'bg-match-primary' : 'bg-match-border'
            }`}
          />
        </div>
      </div>

      {/* Compact Scrollable Step Content */}
      <div
        ref={scrollBodyRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3"
      >
        <div
          ref={stepRegionRef}
          tabIndex={-1}
          data-testid={`auto-match-step-${step}`}
          className="space-y-3 mc-step-region outline-none"
        >
          {step === 1 ? (
            <>
              {/* Compact Mode Segmented Control */}
              <div
                role="tablist"
                aria-label={t('patient.autoMatch.whenStepLabel')}
                className="neu-inset grid grid-cols-2 gap-1 p-1 rounded-2xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'now'}
                  data-testid="auto-match-mode-now"
                  onClick={() => handleModeSwitch('now')}
                  className={`relative py-1.5 px-2.5 rounded-xl text-xs font-display transition-colors cursor-pointer ${
                    mode === 'now'
                      ? 'text-link font-extrabold'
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
                  className={`relative py-1.5 px-2.5 rounded-xl text-xs font-display transition-colors cursor-pointer ${
                    mode === 'later'
                      ? 'text-link font-extrabold'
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
                  className="text-[11px] font-medium text-match-muted rounded-xl bg-match-surface border border-match-border px-2.5 py-1.5 leading-snug"
                >
                  {t('patient.autoMatch.afterHoursBanner', { date: dateHeadingSuffix })}
                </p>
              )}

              {/* Compact Type of Care (2x2 Grid) */}
              <div ref={serviceSectionRef} tabIndex={-1} className="space-y-1.5 mc-step-region outline-none">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
                    {t('patient.autoMatch.typeOfCareLabel')}
                  </span>
                  {services.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllServices((v) => !v)}
                      className={`text-[11px] font-semibold text-match-primary hover:underline cursor-pointer rounded px-1 ${FOCUS_RING_CLASS}`}
                    >
                      {showAllServices
                        ? t('patient.providers.sheetShowLess')
                        : t('patient.providers.sheetShowAll', { count: services.length })}
                    </button>
                  )}
                </div>

                {loadingServices ? (
                  <div className="grid grid-cols-2 gap-1.5" aria-busy="true">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="h-[46px] rounded-xl bg-match-surface animate-pulse" />
                    ))}
                  </div>
                ) : servicesError ? (
                  <div className="rounded-xl bg-match-surface border border-match-destructive/30 p-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-match-destructive flex items-center gap-1.5">
                      <WarningCircle className="w-3.5 h-3.5 shrink-0" weight="fill" aria-hidden="true" />
                      {t('patient.autoMatch.loadServicesError')}
                    </span>
                    <button
                      type="button"
                      onClick={loadServices}
                      className={`text-xs font-bold text-match-primary underline shrink-0 cursor-pointer rounded px-1 ${FOCUS_RING_CLASS}`}
                    >
                      {t('patient.autoMatch.retryServicesBtn')}
                    </button>
                  </div>
                ) : services.length === 0 ? (
                  <p className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2">
                    {t('patient.autoMatch.noServicesAvailable')}
                  </p>
                ) : (
                  <div
                    role="radiogroup"
                    aria-label={t('patient.autoMatch.typeOfCareLabel')}
                    data-testid="auto-match-service-grid"
                    className="grid grid-cols-2 gap-1.5"
                  >
                    {visibleServices.map((item) => {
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
                          onClick={() => setSelectedService(item.service)}
                          className={`text-left rounded-xl px-2.5 py-2 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-primary-soft dark:bg-primary-deep border-[1.5px] border-match-primary'
                              : 'bg-match-surface border border-match-border hover:border-match-primary/45'
                          } ${FOCUS_RING_CLASS}`}
                        >
                          <p className="font-display font-bold text-xs text-match-ink leading-tight truncate">
                            {translateService(item.service)}
                          </p>
                          <p
                            className={`text-[11px] mt-0.5 leading-tight truncate ${
                              isSelected ? 'font-semibold text-match-primary' : 'text-match-muted'
                            }`}
                          >
                            {count > 0
                              ? t('patient.autoMatch.serviceTileDurationOnline', { mins, count })
                              : t('patient.autoMatch.serviceTileDuration', { mins })}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}

                {attemptedStep1 && !selectedService && services.length > 0 && (
                  <p
                    role="alert"
                    data-testid="auto-match-service-error"
                    className="text-xs font-semibold text-match-destructive"
                  >
                    {t('patient.autoMatch.serviceRequiredError')}
                  </p>
                )}
              </div>

              {/* Compact Date Picker Strip (only in Schedule Later mode) */}
              {mode === 'later' && (
                <div ref={dateSectionRef} tabIndex={-1} className="space-y-1.5 mc-step-region outline-none">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
                      {t('patient.providers.appointmentDatesAria')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomDatePicker((v) => !v)}
                      className={`text-[11px] font-semibold text-match-primary hover:underline cursor-pointer rounded px-1 ${FOCUS_RING_CLASS}`}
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
                          className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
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
                      className="w-full rounded-xl px-3 py-1.5 text-sm sm:text-xs text-match-ink bg-match-surface border border-match-border"
                    />
                  )}

                  {dateError && (
                    <p role="alert" className="text-xs font-semibold text-match-destructive">
                      {dateError}
                    </p>
                  )}
                </div>
              )}

              {/* Compact Preferred Time Slots (with Morning / Afternoon grouping in Schedule Later) */}
              <fieldset
                ref={timeSectionRef}
                tabIndex={-1}
                className="space-y-1.5 border-0 p-0 m-0 mc-step-region outline-none"
              >
                <legend className="block text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted mb-1.5">
                  {t('patient.autoMatch.preferredTimeLabel')} · {dateHeadingSuffix}
                </legend>

                {mode === 'later' && availableSlots.length > 0 && (
                  <div
                    role="tablist"
                    aria-label={t('patient.autoMatch.preferredTimeLabel')}
                    data-testid="auto-match-slot-period-tabs"
                    className="neu-inset grid grid-cols-2 gap-1 p-1 rounded-2xl"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={slotPeriod === 'morning'}
                      data-testid="auto-match-period-morning"
                      onClick={() => setSlotPeriod('morning')}
                      className={`relative py-1 px-2 rounded-xl text-[11px] transition-colors cursor-pointer ${
                        slotPeriod === 'morning'
                          ? 'text-link font-extrabold'
                          : 'text-match-muted font-semibold hover:text-match-ink'
                      } ${FOCUS_RING_CLASS}`}
                    >
                      {slotPeriod === 'morning' && <SlidingGlassPill layoutId="automatch-period-pill" />}
                      <span className="relative z-10">
                        {t('patient.providers.periodSlotsOpen', {
                          period: t('patient.providers.morningPeriod'),
                          count: morningSlots.length,
                        })}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={slotPeriod === 'afternoon'}
                      data-testid="auto-match-period-afternoon"
                      onClick={() => setSlotPeriod('afternoon')}
                      className={`relative py-1 px-2 rounded-xl text-[11px] transition-colors cursor-pointer ${
                        slotPeriod === 'afternoon'
                          ? 'text-link font-extrabold'
                          : 'text-match-muted font-semibold hover:text-match-ink'
                      } ${FOCUS_RING_CLASS}`}
                    >
                      {slotPeriod === 'afternoon' && <SlidingGlassPill layoutId="automatch-period-pill" />}
                      <span className="relative z-10">
                        {t('patient.providers.periodSlotsOpen', {
                          period: t('patient.providers.afternoonPeriod'),
                          count: afternoonSlots.length,
                        })}
                      </span>
                    </button>
                  </div>
                )}

                {availableSlots.length === 0 ? (
                  <p className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2">
                    {t('patient.providers.noSlotsLeftToday')}
                  </p>
                ) : visibleSlots.length === 0 ? (
                  <p className="text-xs text-match-muted rounded-xl bg-match-surface border border-match-border px-3 py-2">
                    {t('patient.providers.noPeriodSlots', {
                      period:
                        slotPeriod === 'morning'
                          ? t('patient.providers.morningPeriod')
                          : t('patient.providers.afternoonPeriod'),
                    })}
                  </p>
                ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {visibleSlots.map((slot) => {
                      const isSelected = selectedTime === slot.time;
                      return (
                        <button
                          key={slot.time}
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={slot.label}
                          onClick={() => setSelectedTime(slot.time)}
                          className={`py-1.5 px-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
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

                {attemptedStep1 && !selectedTime && (
                  <p
                    role="alert"
                    data-testid="auto-match-time-error"
                    className="text-xs font-semibold text-match-destructive"
                  >
                    {t('patient.autoMatch.timeRequiredError')}
                  </p>
                )}
              </fieldset>
            </>
          ) : (
            <>
              {/* Compact Step 1 Hairline Recap Ledger */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
                    {t('patient.autoMatch.visitSummaryHeading')}
                  </span>
                  <button
                    type="button"
                    data-testid="auto-match-edit-step1"
                    onClick={handleBackToStep1}
                    className={`text-[11px] font-bold text-match-primary hover:underline cursor-pointer rounded px-1 ${FOCUS_RING_CLASS}`}
                  >
                    {t('patient.autoMatch.editStepBtn')}
                  </button>
                </div>

                <dl className="space-y-1 text-xs">
                  <div className="grid grid-cols-[4.25rem_1fr] gap-2">
                    <dt className="text-match-muted">{t('patient.autoMatch.detailServiceLabel')}</dt>
                    <dd className="font-semibold text-match-ink min-w-0 truncate">{recapServiceSummary}</dd>
                  </div>
                  <div className="grid grid-cols-[4.25rem_1fr] gap-2">
                    <dt className="text-match-muted">{t('patient.autoMatch.detailWhenLabel')}</dt>
                    <dd className="font-semibold text-match-ink min-w-0 tabular-nums [text-wrap:pretty]">
                      {recapWhenSummary}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Compact Visit Location Section */}
              <div
                ref={locationCardRef}
                data-testid="auto-match-location-card"
                className={`space-y-0.5 transition-colors ${
                  attemptedSubmit && !destinationConfirmed
                    ? 'rounded-xl p-2.5 bg-match-destructive/5 ring-2 ring-match-destructive/70'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-display font-bold tracking-[0.05em] uppercase ${
                      attemptedSubmit && !destinationConfirmed
                        ? 'text-match-destructive'
                        : 'text-match-muted'
                    }`}
                  >
                    {destinationConfirmed
                      ? t('patient.autoMatch.locationPinnedHeading')
                      : t('patient.autoMatch.locationUnpinnedHeading')}
                  </span>
                  <button
                    ref={pinLocationBtnRef}
                    type="button"
                    data-testid="auto-match-change-location"
                    onClick={() => onOpenDestinationModal?.()}
                    className={`text-[11px] font-bold text-match-primary hover:underline shrink-0 cursor-pointer rounded px-1 ${FOCUS_RING_CLASS}`}
                  >
                    {destinationConfirmed
                      ? t('patient.autoMatch.changeLocationBtn')
                      : t('patient.providers.pinLocationBtn')}
                  </button>
                </div>
                <p className="text-xs font-bold text-match-ink leading-snug truncate">
                  {displayAddress}
                </p>
                <p className="text-[11px] text-match-muted leading-snug">
                  {t('patient.autoMatch.barangayPrivacySub')}
                </p>
                {attemptedSubmit && !destinationConfirmed && (
                  <p
                    role="alert"
                    data-testid="auto-match-location-error"
                    className="text-xs font-semibold text-match-destructive pt-1"
                  >
                    {t('patient.providers.pinBeforeBookingError')}
                  </p>
                )}
              </div>

              {/* Compact Optional Caregiver Note */}
              {showNotesInput ? (
                <div className="space-y-1">
                  <label
                    htmlFor={notesInputId}
                    className="block text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted"
                  >
                    {t('patient.autoMatch.notesInputLabel')}
                  </label>
                  <textarea
                    id={notesInputId}
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t('patient.autoMatch.notesPlaceholder')}
                    className="w-full rounded-xl px-3 py-2 text-sm sm:text-xs text-match-ink placeholder:text-match-muted bg-match-surface border border-match-border resize-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNotesInput(true)}
                  className={`text-xs font-semibold text-match-muted hover:text-match-ink cursor-pointer rounded px-0.5 ${FOCUS_RING_CLASS}`}
                >
                  + {t('patient.autoMatch.addNoteLabel')}
                </button>
              )}

              {/* Compact RA 10173 Consent + 90-day scope */}
              <div className="space-y-1">
                <label className="flex items-start gap-2 cursor-pointer select-none">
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
                      className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition-all peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-[var(--focus-ring)] peer-focus-visible:outline-offset-2 ${
                        consent
                          ? 'bg-match-primary text-match-on-primary border border-match-primary'
                          : 'bg-match-surface border border-match-border'
                      }`}
                    >
                      {consent && <Check className="w-3 h-3" weight="bold" />}
                    </span>
                  </span>
                  <span className="text-xs text-match-ink leading-snug">
                    {t('patient.autoMatch.consentText')}
                  </span>
                </label>

                <p
                  id={consentScopeId}
                  data-testid="auto-match-consent-scope"
                  className="pl-6 text-[11px] text-match-muted leading-snug"
                >
                  {t('patient.autoMatch.consentScopeNote')}
                </p>

                {(attemptedSubmit || consentTouched) && !consent && (
                  <p
                    id={consentErrorId}
                    role="alert"
                    data-testid="auto-match-consent-error"
                    className="pl-6 text-xs font-semibold text-match-destructive"
                  >
                    {t('patient.providers.consentRequiredError')}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Compact Sticky Bottom CTA Footer */}
      <div className="shrink-0 px-4 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-match-border bg-match-bg">
        {step === 1 ? (
          <button
            type="button"
            disabled={loadingServices || services.length === 0}
            onClick={handleContinueToStep2}
            data-testid="auto-match-continue"
            className={`w-full h-10 px-4 rounded-xl font-display font-bold text-sm mc-neu-btn-primary transition-transform active:scale-[0.99] disabled:opacity-55 cursor-pointer ${FOCUS_RING_CLASS}`}
          >
            {t('patient.autoMatch.continueBtn')}
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleBackToStep1}
              data-testid="auto-match-back"
              className={`h-10 px-3 rounded-xl bg-match-surface border border-match-border text-xs font-semibold text-match-ink hover:border-match-primary/45 inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" weight="bold" aria-hidden="true" />
              <span>{t('patient.autoMatch.backToScheduleBtn')}</span>
            </button>
            <button
              type="submit"
              disabled={submitting || loadingServices || services.length === 0}
              data-testid="auto-match-submit"
              className={`flex-1 h-10 px-4 rounded-xl font-display font-bold text-sm mc-neu-btn-primary transition-transform active:scale-[0.99] disabled:opacity-55 cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              {submitting
                ? t('patient.autoMatch.submittingBtn')
                : t('patient.autoMatch.submitBtn')}
            </button>
          </div>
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
        className="fixed bottom-5 right-5 z-overlay w-[348px] max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden rounded-[22px] mc-neu-sheet"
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
            className="fixed inset-x-0 bottom-0 z-overlay mx-auto w-full max-w-[390px] max-h-[88dvh] flex flex-col overflow-hidden rounded-t-[22px] mc-neu-sheet outline-none"
          >
            {sheetBody}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
