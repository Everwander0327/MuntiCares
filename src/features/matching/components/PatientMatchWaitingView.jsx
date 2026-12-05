import { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle, X } from '@phosphor-icons/react';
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
  const [isTabVisible, setIsTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  useEffect(() => {
    setAvatarBroken(false);
  }, [matchedProviderAvatarUrl, match?.matched_provider_id]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisChange = () => setIsTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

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

  const elapsedClock = formatElapsedClock(match.created_at, elapsedNowMs);
  const isAnimating = isSearching && !prefersReducedMotion;
  const isPaused = isAnimating && !isTabVisible;

  const headingText = isSearching
    ? t('patient.autoMatch.expressSearchingTitle', { area: areaCardHeading })
    : isMatched
      ? t('patient.autoMatch.matchedHeading')
      : isExpired
        ? t('patient.autoMatch.expiredHeading')
        : t('patient.autoMatch.cancelledHeading');

  const statusText = isSearching
    ? t(statusDescriptor.key, statusDescriptor.params)
    : isMatched
      ? matchedProviderName
        ? t('patient.autoMatch.privacyUnlockedLine', { name: matchedProviderName })
        : t('patient.autoMatch.privacyUnlockedFallback')
      : isExpired
        ? t('patient.autoMatch.expiredBody')
        : t('patient.autoMatch.cancelledBody');

  const renderHeading = (isDialog) =>
    isDialog ? (
      <DialogPrimitive.Title asChild>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-display font-bold text-[15px] text-match-ink tracking-tight leading-snug [text-wrap:balance] mc-step-region outline-none"
        >
          {headingText}
        </h2>
      </DialogPrimitive.Title>
    ) : (
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="font-display font-bold text-[15px] text-match-ink tracking-tight leading-snug [text-wrap:balance] mc-step-region outline-none"
      >
        {headingText}
      </h2>
    );

  const renderCardBody = ({ isDialog }) => (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Top-edge live scanning progress strip in Searching state */}
      {isSearching && (
        <div
          aria-hidden="true"
          data-testid="auto-match-scan-bar"
          data-status="searching"
          className="shrink-0 h-1 w-full bg-match-surface overflow-hidden"
        >
          <div
            className={`h-full w-[38%] rounded-full bg-match-primary ${
              isAnimating
                ? `mc-scan-bar--running ${isPaused ? 'mc-scan-bar--paused' : ''}`.trim()
                : ''
            }`}
          />
        </div>
      )}

      {/* Drag handle (mobile only) */}
      {!isDesktop && (
        <div className="shrink-0 flex justify-center pt-2 pb-0.5" {...dragHandleProps}>
          <div className="w-9 h-1 rounded-full bg-match-muted/35" aria-hidden="true" />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
      {/* STATE 02: SEARCHING — Compact Live Dispatch Card */}
      {isSearching && (
        <div className="p-[18px] pb-[max(1.125rem,env(safe-area-inset-bottom))] space-y-3.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <span
                aria-hidden="true"
                className="relative mt-1 w-3 h-3 flex items-center justify-center shrink-0"
              >
                {isAnimating && (
                  <span
                    className={`absolute inset-0 rounded-full bg-search mc-live-ping--running ${
                      isPaused ? 'mc-scan-bar--paused' : ''
                    }`}
                  />
                )}
                <span className="relative w-2 h-2 rounded-full bg-search" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                {renderHeading(isDialog)}
                <p
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  data-testid="auto-match-status"
                  className="text-xs text-match-muted leading-snug"
                >
                  {statusText}
                </p>
                {isDialog && <DialogDescription className="sr-only">{statusText}</DialogDescription>}
              </div>
            </div>

            <span
              data-testid="auto-match-elapsed"
              className="shrink-0 px-2.5 py-1 rounded-xl bg-match-surface text-match-ink font-display font-bold text-xs tabular-nums"
            >
              {elapsedClock}
            </span>
          </div>

          {/* Compact Visit Summary strip (never clips service or full time window) */}
          <div
            data-testid="auto-match-summary"
            className="rounded-2xl bg-match-surface px-3.5 py-2.5 space-y-0.5"
          >
            <p className="font-display font-bold text-[13px] text-match-ink leading-snug truncate">
              {serviceSummary}
            </p>
            <p className="text-xs text-match-muted tabular-nums leading-snug">
              {whenFormatted}
            </p>
          </div>

          {/* Action Row or Safe 2-Step Cancel Confirmation */}
          {confirmingCancel ? (
            <div
              data-testid="auto-match-cancel-confirm-panel"
              className="rounded-2xl bg-match-surface border border-match-border p-3 space-y-2.5"
            >
              <p className="text-xs font-bold text-match-ink text-center">
                {t('patient.autoMatch.confirmCancelPrompt')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  ref={abortCancelRef}
                  type="button"
                  disabled={cancelling}
                  onClick={() => onSetConfirmingCancel?.(false)}
                  data-testid="auto-match-cancel-abort"
                  className={`min-h-[44px] px-3 rounded-2xl text-xs font-display font-bold text-match-ink bg-match-bg border border-match-border cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                >
                  {t('patient.autoMatch.keepLookingBtn')}
                </button>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={onConfirmCancel}
                  data-testid="auto-match-cancel-confirm"
                  className={`min-h-[44px] px-3 rounded-2xl text-xs font-display font-bold bg-match-destructive text-white cursor-pointer disabled:opacity-50 ${FOCUS_RING_CLASS}`}
                >
                  {t(cancelling ? 'patient.autoMatch.cancellingBtn' : 'patient.autoMatch.confirmCancelBtn')}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
              <button
                type="button"
                disabled={cancelling}
                onClick={onKeepInBackground}
                data-testid="auto-match-keep-background"
                className={`min-h-[46px] px-3.5 rounded-2xl font-display font-bold text-[13px] whitespace-nowrap mc-neu-btn-primary cursor-pointer transition-transform active:scale-[0.985] disabled:opacity-50 ${FOCUS_RING_CLASS}`}
              >
                {t('patient.autoMatch.drawerKeepLooking')}
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => onSetConfirmingCancel?.(true)}
                data-testid="auto-match-cancel"
                aria-label={t('patient.autoMatch.cancelSearchBtn')}
                className={`min-h-[46px] px-3 rounded-2xl font-display font-semibold text-xs whitespace-nowrap text-match-muted hover:text-match-destructive hover:bg-danger-soft dark:hover:bg-danger-darkSoft cursor-pointer transition-colors disabled:opacity-50 ${FOCUS_RING_CLASS}`}
              >
                {t('patient.common.cancel')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* STATE 03: MATCHED — Caregiver Confirmed */}
      {isMatched && (
        <>
          <div className="flex items-center justify-between gap-2 pl-[18px] pr-2.5 py-2.5 border-b border-match-border">
            {renderHeading(isDialog)}
            <button
              type="button"
              onClick={onKeepInBackground}
              aria-label={t('patient.autoMatch.minimizePanelAria')}
              className={`w-11 h-11 rounded-2xl text-match-muted hover:text-match-ink hover:bg-match-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              <X className="w-[18px] h-[18px]" weight="bold" aria-hidden="true" />
            </button>
          </div>
          {isDialog && <DialogDescription className="sr-only">{statusText}</DialogDescription>}

          <div className="p-[18px] pb-[max(1.125rem,env(safe-area-inset-bottom))] space-y-3.5">
            <div
              data-testid="auto-match-matched-caregiver"
              className="rounded-2xl bg-success-soft dark:bg-success-darkSoft border border-success/25 dark:border-success-dark/25 p-3 flex items-center gap-3"
            >
              {!matchedProviderLoaded && !matchedProviderName ? (
                <div className="w-full space-y-1.5" aria-busy="true" data-testid="auto-match-provider-skeleton">
                  <div className="h-3.5 w-28 rounded-full bg-match-border/70 animate-pulse" />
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
                      className="w-11 h-11 rounded-full object-cover border-2 border-match-bg shrink-0"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-11 h-11 rounded-full bg-match-primary text-match-on-primary font-display font-bold text-sm flex items-center justify-center shrink-0"
                    >
                      {getInitials(matchedProviderName || t('patient.autoMatch.matchedCaregiverLabel'))}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="font-display font-bold text-[15px] text-match-ink truncate">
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
                    <p className="text-xs font-semibold text-success dark:text-success-dark truncate mt-0.5">
                      {t('patient.autoMatch.matchedCaregiverLabel')}
                    </p>
                  </div>
                </>
              )}
            </div>

            <p
              role="status"
              aria-live="polite"
              data-testid="auto-match-status"
              className="text-xs text-match-muted leading-snug"
            >
              {statusText}
            </p>

            <dl
              data-testid="auto-match-summary"
              className="divide-y divide-match-border border-y border-match-border text-sm"
            >
              <div className="grid grid-cols-[4.5rem_1fr] gap-2.5 py-2.5">
                <dt className="text-xs text-match-muted self-center">{t('patient.autoMatch.detailServiceLabel')}</dt>
                <dd className="font-semibold text-match-ink min-w-0 truncate">{serviceSummary}</dd>
              </div>
              <div className="grid grid-cols-[4.5rem_1fr] gap-2.5 py-2.5">
                <dt className="text-xs text-match-muted self-center">{t('patient.autoMatch.detailWhenLabel')}</dt>
                <dd className="font-semibold text-match-ink min-w-0 tabular-nums">{whenFormatted}</dd>
              </div>
              <div className="grid grid-cols-[4.5rem_1fr] gap-2.5 py-2.5">
                <dt className="text-xs text-match-muted self-center">{t('patient.autoMatch.detailWhereLabel')}</dt>
                <dd className="font-semibold text-match-ink min-w-0 truncate">{areaCardHeading}</dd>
              </div>
            </dl>

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={onViewMyRequests}
                data-testid="auto-match-view-requests"
                className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-sm mc-neu-btn-primary cursor-pointer transition-transform active:scale-[0.985] ${FOCUS_RING_CLASS}`}
              >
                {t('patient.autoMatch.viewMyRequestsBtn')}
              </button>
              <button
                type="button"
                onClick={onMessageProvider || onKeepInBackground}
                className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-xs text-match-ink bg-match-surface border border-match-border hover:border-match-primary/45 cursor-pointer transition-colors ${FOCUS_RING_CLASS}`}
              >
                {matchedProviderName
                  ? t('patient.autoMatch.messageCaregiverBtn', { name: matchedProviderName })
                  : t('patient.common.close')}
              </button>
            </div>
          </div>
        </>
      )}

      {/* STATE 04: EXPIRED / CANCELLED — Compact 1-Tap Recovery */}
      {(isExpired || isCancelled) && (
        <>
          <div className="flex items-center justify-between gap-2 pl-[18px] pr-2.5 py-2.5 border-b border-match-border">
            {renderHeading(isDialog)}
            <button
              type="button"
              onClick={onKeepInBackground}
              aria-label={t('patient.common.close')}
              className={`w-11 h-11 rounded-2xl text-match-muted hover:text-match-ink hover:bg-match-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
            >
              <X className="w-[18px] h-[18px]" weight="bold" aria-hidden="true" />
            </button>
          </div>
          {isDialog && <DialogDescription className="sr-only">{statusText}</DialogDescription>}

          <div className="p-[18px] pb-[max(1.125rem,env(safe-area-inset-bottom))] space-y-3.5">
            <p
              role="status"
              aria-live="polite"
              data-testid="auto-match-status"
              className="text-sm text-match-muted leading-relaxed"
            >
              {statusText}
            </p>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onTryAnotherTime}
                data-testid="auto-match-try-another"
                className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-sm mc-neu-btn-primary cursor-pointer transition-transform active:scale-[0.985] ${FOCUS_RING_CLASS}`}
              >
                {t('patient.autoMatch.tryAnotherTimeBtn')}
              </button>
              <button
                type="button"
                onClick={onBrowseProviders}
                data-testid="auto-match-browse-providers"
                className={`w-full min-h-[46px] px-4 rounded-2xl font-display font-bold text-xs text-match-ink bg-match-surface border border-match-border hover:border-match-primary/45 cursor-pointer transition-colors ${FOCUS_RING_CLASS}`}
              >
                {t('patient.autoMatch.browseManuallyBtn')}
              </button>
            </div>
          </div>
        </>
      )}
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <aside
        ref={asideRef}
        aria-label={t('patient.autoMatch.waitingPanelAria')}
        data-testid="auto-match-waiting"
        className="fixed bottom-5 right-5 z-overlay w-[356px] max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden rounded-[24px] mc-neu-sheet font-sans"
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
            className="fixed inset-x-0 bottom-0 z-overlay mx-auto w-full max-w-[390px] max-h-[88dvh] flex flex-col overflow-hidden rounded-t-[24px] mc-neu-sheet font-sans outline-none"
          >
            {renderCardBody({ isDialog: true })}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
