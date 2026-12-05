import { Check } from '@phosphor-icons/react';
import { useLanguage } from '@/contexts/LanguageContext';
import ModernRadar, { getRadarRoundDotCount } from './ModernRadar';

const FOCUS_RING_CLASS =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2';

function formatElapsedClock(createdAt, nowMs) {
  const createdMs = createdAt ? Date.parse(createdAt) : NaN;
  const elapsedSec = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor(((nowMs ?? Date.now()) - createdMs) / 1000))
    : 0;
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Compact 44px-tall neumorphic pill launcher docked bottom-right across /patient/*.
 * Renders 3 states:
 *  - Idle:      [blue radar] Find Caregiver
 *  - Searching: [recessed radar] Searching · 0:24
 *  - Matched:   [green check] Matched · View
 */
export default function FloatingRadarLauncher({
  activeMatch,
  elapsedNowMs,
  onOpenForm,
  onOpenWaiting,
}) {
  const { t } = useLanguage();

  const isSearching = activeMatch?.status === 'searching';
  const isMatched = activeMatch?.status === 'matched';
  const isIdle = !isSearching && !isMatched;
  const radarDotCount = isSearching ? getRadarRoundDotCount(activeMatch) : 0;
  const elapsedClock = isSearching ? formatElapsedClock(activeMatch?.created_at, elapsedNowMs) : '';

  const handleClick = isSearching || isMatched ? onOpenWaiting : onOpenForm;

  const ariaLabel = isSearching
    ? t('patient.autoMatch.expandRadarAria', { time: elapsedClock })
    : isMatched
      ? t('patient.autoMatch.matchedHeading')
      : t('patient.autoMatch.radarLauncherLabel');

  const pillSurfaceClass = isMatched
    ? 'mc-neu-card-success border border-white/80 dark:border-success-dark/30'
    : isSearching
      ? 'mc-neu-card border-[1.5px] border-search/75'
      : 'mc-neu-card border border-white/85 dark:border-surface-darkBorder';

  return (
    <div
      role="region"
      aria-label={t('patient.autoMatch.waitingPanelAria')}
      data-testid={isSearching ? 'auto-match-bg-pill' : 'radar-floating-btn'}
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 lg:right-6 z-dock"
    >
      <button
        type="button"
        onClick={handleClick}
        title={isIdle ? undefined : ariaLabel}
        aria-label={ariaLabel}
        className={`group inline-flex items-center rounded-full cursor-pointer transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] ${
          isIdle ? 'flex-row-reverse p-[5px]' : 'gap-2 pl-[5px] pr-[13px] py-[5px]'
        } ${pillSurfaceClass} ${FOCUS_RING_CLASS}`}
      >
        {isMatched ? (
          <span
            aria-hidden="true"
            className="w-[34px] h-[34px] rounded-full bg-success dark:bg-success-dark text-white dark:text-neu-fg flex items-center justify-center shrink-0"
          >
            <Check className="w-4 h-4" weight="bold" />
          </span>
        ) : isSearching ? (
          <span
            aria-hidden="true"
            className="w-[34px] h-[34px] rounded-full mc-neu-inset flex items-center justify-center shrink-0"
          >
            <ModernRadar
              variant="mini-searching"
              status="searching"
              notifiedCount={radarDotCount}
              active={true}
            />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="w-[34px] h-[34px] rounded-full bg-match-primary text-match-on-primary mc-neu-btn-primary flex items-center justify-center shrink-0"
          >
            <ModernRadar variant="mini-idle" status="idle" active={false} />
          </span>
        )}

        <span
          className={`whitespace-nowrap leading-none font-display font-bold tracking-tight ${
            isMatched
              ? 'text-xs text-success dark:text-success-dark'
              : isSearching
                ? 'text-xs text-match-ink tabular-nums'
                : 'text-[13px] text-match-ink overflow-hidden max-w-0 opacity-0 translate-x-2 pl-0 pr-0 group-hover:max-w-[200px] group-hover:opacity-100 group-hover:translate-x-0 group-hover:pl-2.5 group-hover:pr-2 group-focus-visible:max-w-[200px] group-focus-visible:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:pl-2.5 group-focus-visible:pr-2 transition-all duration-200 ease-out motion-reduce:transition-none'
          }`}
        >
          {isMatched
            ? t('patient.autoMatch.compactMatchedPill')
            : isSearching
              ? t('patient.autoMatch.compactSearchingPill', {
                  time: elapsedClock,
                })
              : t('patient.autoMatch.radarLauncherLabel')}
        </span>
      </button>
    </div>
  );
}
