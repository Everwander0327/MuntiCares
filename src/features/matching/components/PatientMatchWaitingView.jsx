import { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, CheckCircle } from '@phosphor-icons/react';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogDescription,
} from '@/shared/ui/dialog';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOptionalTheme } from '@/contexts/ThemeContext';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import useBottomDrawerDrag from '@/hooks/useBottomDrawerDrag';
import useMediaQuery from '@/hooks/useMediaQuery';
import ModernRadar, { getRadarRoundDotCount } from './ModernRadar';
import { getMatchStatusDescriptor } from '../lib/matchStatusCopy';
import { formatMatchWhen } from '../lib/matchFormatting';

const DESKTOP_QUERY = '(min-width: 1024px)';
const MOBILE_DRAWER_QUERY = '(max-width: 1023px)';

const FOCUS_RING_CLASS =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2';

function getInitials(name) {
  if (!name) return 'MC';
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'MC'
  );
}

function formatElapsedClock(createdAt, nowMs) {
  const createdMs = createdAt ? Date.parse(createdAt) : NaN;
  const elapsedSeconds = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor(((nowMs ?? Date.now()) - createdMs) / 1000))
    : 0;
  return `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, '0')}`;
}

export default function PatientMatchWaitingView({
  isOpen,
  match,
  matchedProviderName = '',
  matchedProviderAvatarUrl = '',
  matchedProviderVerified = false,
  matchedProviderLoaded = true,
  radiusSteps = null,
  elapsedNowMs,
  cancelling = false,
  confirmingCancel = false,
  onSetConfirmingCancel,
  onKeepInBackground,
  onConfirmCancel,
  onViewMyRequests,
  onBrowseProviders,
  onTryAnotherTime,
  onMessageProvider,
}) {
  const { t, isTagalog, translateService } = useLanguage();
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [matchedProviderAvatarUrl, match?.matched_provider_id]);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const osReducedMotion = useReducedMotion();
  const theme = useOptionalTheme();
  const prefersReducedMotion = Boolean(osReducedMotion || theme?.reducedMotion);
  const locale = isTagalog ? 'fil-PH' : 'en-US';

  const visible = Boolean(isOpen && match);
  const isSearching = match?.status === 'searching';
  const isMatched = match?.status === 'matched';
  const isExpired = match?.status === 'expired';
  const isCancelled = match?.status === 'cancelled';

  const asideRef = useRef(null);
  const abortCancelRef = useRef(null);
  const headingRef = useRef(null);

  useBodyScrollLock(visible && !isDesktop);

  useEffect(() => {
    if (visible && isDesktop) {
      headingRef.current?.focus();
    }
  }, [visible, isDesktop]);

  useEffect(() => {
    if (visible && confirmingCancel) {
      abortCancelRef.current?.focus();
    }
  }, [visible, confirmingCancel]);

  useEffect(() => {
    if (!visible || !isDesktop) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape' || cancelling) return;
      if (confirmingCancel) {
        onSetConfirmingCancel?.(false);
        return;
      }
      onKeepInBackground?.();
    };
    const handlePointerDownOutside = (event) => {
      if (cancelling || confirmingCancel) return;
      const target = event.target;
      if (!target || asideRef.current?.contains(target)) return;
      if (target.closest?.('[role="dialog"], [data-radix-portal]')) {
        return;
      }
      onKeepInBackground?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [visible, isDesktop, cancelling, confirmingCancel, onSetConfirmingCancel, onKeepInBackground]);

  const { drawerMotionProps, dragHandleProps } = useBottomDrawerDrag({
    onClose: onKeepInBackground,
    disabled: !visible || isDesktop || cancelling,
    mobileQuery: MOBILE_DRAWER_QUERY,
  });

  if (!visible) return null;

  const rawArea = typeof match.approximate_area === 'string' ? match.approximate_area.trim() : '';
  const approximateArea = rawArea || t('patient.common.muntinlupaCity');
  const isGenericCity =
    !rawArea ||
    /^muntinlupa(\s+city)?$/i.test(rawArea) ||
    /^lungsod\s+ng\s+muntinlupa$/i.test(rawArea);
  const alreadyPrefixedBarangay = /^(barangay|brgy\.?)\s+/i.test(rawArea);
  const areaCardHeading =
    isGenericCity || alreadyPrefixedBarangay
      ? approximateArea
      : t('patient.autoMatch.barangayHeading', { area: approximateArea });

  const durationMinutes = match.duration_minutes || 30;
  const serviceLabel = translateService(match.service);
  const statusDescriptor = getMatchStatusDescriptor({
    dispatchRound: match.dispatch_round,
    radiusExpandedCount: match.radius_expanded_count,
    radiusSteps,
    approximateArea,
  });
  const whenFormatted = formatMatchWhen(
    match.visit_date,
    match.visit_time,
    durationMinutes,
    locale,
    t('patient.autoMatch.timeRangeTo')
  );
  const serviceSummary = t('patient.autoMatch.serviceWithDuration', {
    service: serviceLabel,
    mins: durationMinutes,
  });

  const radarDotCount = getRadarRoundDotCount(match);
  const dispatchRound = Math.max(1, Number(match.dispatch_round) || 1);
  const isAreaWidened = Number(match.radius_expanded_count) > 0;
  const elapsedClock = formatElapsedClock(match.created_at, elapsedNowMs);

  const headingText = isSearching
    ? t('patient.autoMatch.waitingHeading')
    : isMatched
      ? t('patient.autoMatch.matchedHeading')
      : isExpired
        ? t('patient.autoMatch.expiredHeading')
        : t('patient.autoMatch.cancelledHeading');

  const statusText = isSearching
    ? t(statusDescriptor.key, statusDescriptor.params)
    : isMatched
      ? matchedProviderName
        ? t('patient.autoMatch.matchedWithProviderBody', { name: matchedProviderName })
        : t('patient.autoMatch.matchedBody')
      : isExpired
        ? t('patient.autoMatch.expiredBody')
        : t('patient.autoMatch.cancelledBody');

  const renderCardBody = ({ isDialog }) => (
    <div className="p-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
      {/* Drag handle (mobile only) */}
      {!isDesktop && (
        <div className="flex justify-center -mt-1" {...dragHandleProps}>
          <div className="w-9 h-1 rounded-full bg-match-muted/35" aria-hidden="true" />
        </div>
      )}

      {/* Compact Header (no X/minimize button — dismiss via Escape, outside click, backdrop, swipe, or Keep looking) */}
      <div className="space-y-0.5 min-w-0">
        {isDialog ? (
          <DialogPrimitive.Title asChild>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="font-display font-bold text-base text-match-ink tracking-tight leading-snug [text-wrap:balance] mc-step-region outline-none"
            >
              {headingText}
            </h2>
          </DialogPrimitive.Title>
        ) : (
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="font-display font-bold text-base text-match-ink tracking-tight leading-snug [text-wrap:balance] mc-step-region outline-none"
          >
            {headingText}
          </h2>
        )}

        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="auto-match-status"
          className={`text-xs leading-snug ${
            isMatched ? 'font-medium text-success dark:text-success-dark' : 'text-match-muted'
          }`}
        >
          {statusText}
        </p>

        {isDialog && <DialogDescription className="sr-only">{statusText}</DialogDescription>}
      </div>

      {/* STATE 02: SEARCHING — Compact Single-Container Clinical Dispatch Ledger */}
      {isSearching && (
        <>
          <div data-testid="auto-match-barangay-card" className="space-y-2">
            <ModernRadar
              variant="viewport"
              status={match.status}
              notifiedCount={radarDotCount}
              active={isSearching && isOpen}
            />

            <div className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-display font-bold text-sm text-match-ink leading-snug">
                  {areaCardHeading}
                </p>
                <p
                  data-testid="auto-match-elapsed"
                  className="text-[11px] font-bold text-match-muted tabular-nums shrink-0"
                >
                  {t('patient.autoMatch.drawerWaiting', { time: elapsedClock })}
                </p>
              </div>
              <p
                data-testid="auto-match-dispatch-telemetry"
                className="text-xs text-match-muted leading-snug [text-wrap:pretty]"
              >
                {t(
                  isAreaWidened
                    ? 'patient.autoMatch.dispatchRoundWidening'
                    : 'patient.autoMatch.dispatchRoundChecking',
                  { round: dispatchRound }
                )}{' '}
                · {t('patient.autoMatch.waitingForFirstAccept')}
              </p>
            </div>

            {/* Horizontal Unclipped 3-Step Progress Row (no border lines) */}
            <ol
              data-testid="auto-match-milestones"
              aria-label={t('patient.autoMatch.waitingPanelAria')}
              className="grid grid-cols-3 gap-2 pt-1.5 pb-1"
            >
              <li className="flex flex-col items-center text-center gap-1 text-[11px] font-semibold text-match-ink leading-tight">
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full bg-match-primary/15 text-match-primary flex items-center justify-center shrink-0"
                >
                  <Check className="w-3 h-3" weight="bold" />
                </span>
                <span>{t('patient.autoMatch.progressStepSent')}</span>
              </li>
              <li
                aria-current="step"
                className="flex flex-col items-center text-center gap-1 text-[11px] font-bold text-match-ink leading-tight"
              >
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full bg-search/15 flex items-center justify-center shrink-0"
                >
                  <span
                    className={`w-2 h-2 rounded-full bg-search ${
                      prefersReducedMotion ? '' : 'mc-triage-pulse'
                    }`}
                  />
                </span>
                <span>{t('patient.autoMatch.progressStepAsking')}</span>
              </li>
              <li className="flex flex-col items-center text-center gap-1 text-[11px] font-medium text-match-muted leading-tight">
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full border border-match-border flex items-center justify-center shrink-0"
                >
                  <span className="w-2 h-2 rounded-full border-[1.5px] border-match-muted" />
                </span>
                <span>{t('patient.autoMatch.progressStepAccepted')}</span>
              </li>
            </ol>
          </div>

          {/* Compact Visit Summary (no divider lines) */}
          <div data-testid="auto-match-summary" className="space-y-1 pt-0.5">
            <p className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
              {t('patient.autoMatch.requestSummaryLabel')}
            </p>
            <dl className="space-y-1 text-xs">
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailServiceLabel')}</dt>
                <dd className="font-semibold text-match-ink min-w-0 truncate">{serviceSummary}</dd>
              </div>
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailWhenLabel')}</dt>
                <dd className="font-medium text-match-ink min-w-0 tabular-nums [text-wrap:pretty]">
                  {whenFormatted}
                </dd>
              </div>
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailWhereLabel')}</dt>
                <dd className="font-medium text-match-ink min-w-0 truncate">{areaCardHeading}</dd>
              </div>
            </dl>
          </div>

          {/* Compact Action Stack */}
          <div className="space-y-1.5 pt-0.5">
            {confirmingCancel ? (
              <div
                data-testid="auto-match-cancel-confirm-panel"
                className="rounded-xl bg-match-surface border border-match-border p-3 space-y-2.5"
              >
                <p className="text-xs font-semibold text-match-ink text-center">
                  {t('patient.autoMatch.confirmCancelPrompt')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    ref={abortCancelRef}
                    type="button"
                    disabled={cancelling}
                    onClick={() => onSetConfirmingCancel?.(false)}
                    data-testid="auto-match-cancel-abort"
                    className={`h-9 px-3 rounded-xl text-xs font-bold text-match-ink bg-match-bg border border-match-border cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                  >
                    {t('patient.autoMatch.keepLookingBtn')}
                  </button>
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={onConfirmCancel}
                    data-testid="auto-match-cancel-confirm"
                    className={`h-9 px-3 rounded-xl text-xs font-bold bg-match-destructive text-white cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                  >
                    {t(cancelling ? 'patient.autoMatch.cancellingBtn' : 'patient.autoMatch.confirmCancelBtn')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-center text-[11px] text-match-muted leading-snug">
                  {t('patient.autoMatch.drawerBackgroundNote')}
                </p>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={onKeepInBackground}
                  data-testid="auto-match-keep-background"
                  className={`w-full h-10 px-4 rounded-xl font-display font-bold text-sm mc-neu-btn-primary cursor-pointer transition-transform active:scale-[0.99] disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                >
                  {t('patient.autoMatch.drawerKeepLooking')}
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => onSetConfirmingCancel?.(true)}
                  data-testid="auto-match-cancel"
                  className={`w-full h-9 px-3 rounded-xl font-display font-semibold text-xs text-match-muted hover:text-match-destructive hover:underline cursor-pointer transition-colors disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                >
                  {t('patient.autoMatch.cancelSearchBtn')}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* STATE 03: MATCHED — Caregiver Confirmed */}
      {isMatched && (
        <>
          <div
            data-testid="auto-match-matched-caregiver"
            className="rounded-xl bg-success-soft dark:bg-success-darkSoft border border-success/25 dark:border-success-dark/25 p-2.5 flex items-center gap-3"
          >
            {!matchedProviderLoaded && !matchedProviderName ? (
              <div className="w-full space-y-1.5" aria-busy="true" data-testid="auto-match-provider-skeleton">
                <div className="h-3 w-24 rounded-full bg-match-border/70 animate-pulse" />
                <div className="h-4 w-40 rounded-full bg-match-border/70 animate-pulse" />
              </div>
            ) : (
              <>
                {matchedProviderAvatarUrl && !avatarBroken ? (
                  <img
                    src={matchedProviderAvatarUrl}
                    alt={matchedProviderName || t('patient.autoMatch.matchedCaregiverLabel')}
                    onError={() => setAvatarBroken(true)}
                    data-testid="auto-match-provider-avatar"
                    className="w-10 h-10 rounded-full object-cover border-2 border-match-bg shrink-0"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-10 h-10 rounded-full bg-match-primary text-match-on-primary font-display font-bold text-sm flex items-center justify-center shrink-0"
                  >
                    {getInitials(matchedProviderName || t('patient.autoMatch.matchedCaregiverLabel'))}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="font-display font-bold text-sm text-match-ink truncate">
                      {matchedProviderName || t('patient.autoMatch.matchedCaregiverLabel')}
                    </p>
                    {matchedProviderVerified && (
                      <CheckCircle
                        data-testid="auto-match-verified-badge"
                        className="w-4 h-4 text-success dark:text-success-dark shrink-0"
                        weight="fill"
                        aria-label={t('patient.autoMatch.verifiedBadge')}
                      />
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-match-muted truncate">
                    {t('patient.autoMatch.matchedCaregiverLabel')}
                  </p>
                </div>
              </>
            )}
          </div>

          <div data-testid="auto-match-summary" className="space-y-1">
            <p className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
              {t('patient.autoMatch.confirmedVisitDetailsLabel')}
            </p>
            <dl className="space-y-1 text-xs">
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailServiceLabel')}</dt>
                <dd className="font-semibold text-match-ink min-w-0 truncate">{serviceSummary}</dd>
              </div>
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailWhenLabel')}</dt>
                <dd className="font-medium text-match-ink min-w-0 tabular-nums [text-wrap:pretty]">
                  {whenFormatted}
                </dd>
              </div>
              <div className="grid grid-cols-[4rem_1fr] gap-2">
                <dt className="text-match-muted">{t('patient.autoMatch.detailWhereLabel')}</dt>
                <dd className="font-medium text-match-ink min-w-0 truncate">{areaCardHeading}</dd>
              </div>
            </dl>
          </div>

          <div className="space-y-1.5 pt-0.5">
            <button
              type="button"
              onClick={onViewMyRequests}
              data-testid="auto-match-view-requests"
              className={`w-full h-10 px-4 rounded-xl font-display font-bold text-sm mc-neu-btn-primary cursor-pointer transition-transform active:scale-[0.99] ${FOCUS_RING_CLASS}`}
            >
              {t('patient.autoMatch.viewMyRequestsBtn')}
            </button>
            <button
              type="button"
              onClick={onMessageProvider || onKeepInBackground}
              className={`w-full h-9 px-3 rounded-xl font-display font-semibold text-xs text-match-ink bg-match-surface border border-match-border hover:border-match-primary/45 cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              {matchedProviderName
                ? t('patient.autoMatch.messageCaregiverBtn', { name: matchedProviderName })
                : t('patient.common.close')}
            </button>
          </div>
        </>
      )}

      {/* STATE 04: EXPIRED / CANCELLED — Compact 1-Tap Recovery */}
      {(isExpired || isCancelled) && (
        <div className="space-y-2">
          <p className="text-[11px] font-display font-bold tracking-[0.05em] uppercase text-match-muted">
            {t('patient.autoMatch.quickWaysToContinue')}
          </p>

          <div className="rounded-xl bg-primary-soft dark:bg-primary-deep border border-match-primary/35 p-2.5 flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="font-display font-bold text-xs text-match-ink leading-snug">
                {t('patient.autoMatch.tryAnotherTimeBtn')}
              </p>
              <p className="text-[11px] font-medium text-match-primary mt-0.5 leading-snug">
                {t('patient.autoMatch.keepSameDetailsHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={onTryAnotherTime}
              data-testid="auto-match-try-another"
              className={`shrink-0 h-9 px-3 rounded-xl text-xs font-bold mc-neu-btn-primary cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              {t('patient.autoMatch.switchBtn')}
            </button>
          </div>

          <button
            type="button"
            onClick={onBrowseProviders}
            data-testid="auto-match-browse-providers"
            className={`w-full h-9 px-3 rounded-xl font-display font-semibold text-xs text-match-ink bg-match-surface border border-match-border hover:border-match-primary/45 cursor-pointer ${FOCUS_RING_CLASS}`}
          >
            {t('patient.autoMatch.browseManuallyBtn')}
          </button>
        </div>
      )}
    </div>
  );

  if (isDesktop) {
    return (
      <aside
        ref={asideRef}
        aria-label={t('patient.autoMatch.waitingPanelAria')}
        data-testid="auto-match-waiting"
        className="fixed bottom-5 right-5 z-overlay w-[348px] max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-[22px] mc-neu-sheet"
      >
        {renderCardBody({ isDialog: false })}
      </aside>
    );
  }

  return (
    <Dialog open={visible} onOpenChange={(open) => !open && !cancelling && onKeepInBackground?.()}>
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
            data-testid="auto-match-waiting"
            {...(prefersReducedMotion ? {} : drawerMotionProps)}
            className="fixed inset-x-0 bottom-0 z-overlay mx-auto w-full max-w-[390px] max-h-[88dvh] overflow-y-auto rounded-t-[22px] mc-neu-sheet outline-none"
          >
            {renderCardBody({ isDialog: true })}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
