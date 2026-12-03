import { useId, useState } from 'react';
import { Broadcast, CaretRight, Check, X } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useLanguage } from '@/contexts/LanguageContext';
import { useOptionalTheme } from '@/contexts/ThemeContext';
import { useProviderOnlineStatus } from '../hooks/useProviderOnlineStatus';

export function ProviderPresenceBadge({ online, size = 'md', className = '' }) {
  const sizeStyles =
    size === 'xs'
      ? { box: 'w-3 h-3', icon: 'w-2 h-2', border: 'border-[1.5px]' }
      : size === 'sm'
        ? { box: 'w-3.5 h-3.5', icon: 'w-2 h-2', border: 'border-[1.5px]' }
        : { box: 'w-4 h-4', icon: 'w-2.5 h-2.5', border: 'border-[1.75px]' };

  if (online) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full shrink-0 bg-success dark:bg-success-dark text-white ${sizeStyles.box} ${className}`}
        aria-hidden="true"
      >
        <Check className={sizeStyles.icon} weight="bold" />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full shrink-0 bg-surface-shell dark:bg-surface-dark ${sizeStyles.border} border-match-muted text-match-muted ${sizeStyles.box} ${className}`}
      aria-hidden="true"
    >
      <X className={sizeStyles.icon} weight="bold" />
    </span>
  );
}

export default function ProviderOnlineToggle({
  variant = 'header',
  statusState,
  onlineSubtitle,
  offlineSubtitle,
  testIdPrefix = 'provider',
  showRuleNote = true,
} = {}) {
  const { t } = useLanguage();
  const osReducedMotion = useReducedMotion();
  const theme = useOptionalTheme();
  const prefersReducedMotion = Boolean(osReducedMotion || theme?.reducedMotion);
  const internalState = useProviderOnlineStatus({ enabled: !statusState });
  const state = statusState ?? internalState;
  const [pickerOpen, setPickerOpen] = useState(false);
  const ruleDescId = useId();
  const listboxId = useId();

  if (state.isProvider === false) return null;

  const { loading, saving, isOnline, isPendingVerification, setOnlineStatus, handleToggle } = state;

  const labelText = saving
    ? t('provider.matching.updatingStatusLabel')
    : isOnline
      ? t('provider.matching.onlineLabel')
      : t('provider.matching.offlineLabel');

  const titleText = isPendingVerification
    ? t('provider.matching.verifyToGoOnlineToast')
    : isOnline
      ? t('provider.matching.statusOnlineTitle')
      : t('provider.matching.statusOfflineTitle');

  if (variant === 'menu') {
    const handleSelect = async (nextOnline) => {
      if (saving || loading) return;
      const ok = await setOnlineStatus(nextOnline);
      if (ok || !nextOnline) {
        setPickerOpen(false);
      }
    };

    const options = [
      {
        value: true,
        label: t('provider.matching.onlineLabel'),
        subtitle: isPendingVerification
          ? t('provider.matching.pendingVerificationBadge')
          : (onlineSubtitle ?? t('provider.matching.onlineSubtitle')),
        disabled: isPendingVerification,
      },
      {
        value: false,
        label: t('provider.matching.offlineLabel'),
        subtitle: offlineSubtitle ?? t('provider.matching.offlineSubtitle'),
        disabled: false,
      },
    ];

    return (
      <div className="space-y-1">
        <button
          type="button"
          aria-expanded={pickerOpen}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-label={`${t('provider.matching.statusPickerAria')}: ${labelText}`}
          aria-describedby={showRuleNote ? ruleDescId : undefined}
          title={titleText}
          disabled={saving || loading}
          onClick={() => setPickerOpen((prev) => !prev)}
          data-testid={`${testIdPrefix}-online-toggle`}
          className="group flex items-center gap-3 w-full min-h-[2.75rem] px-3 py-2 rounded-xl text-sm font-semibold text-txt-primary dark:text-txt-darkPrimary hover:bg-primary/8 dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <span className="relative inline-flex items-center justify-center shrink-0">
            {isOnline && !saving && !prefersReducedMotion && (
              <span
                className="animate-ping absolute inline-flex h-4 w-4 rounded-full bg-success/40 dark:bg-success-dark/40"
                aria-hidden="true"
              />
            )}
            <ProviderPresenceBadge online={isOnline} size="md" className="relative" />
          </span>
          <span className="flex-1 min-w-0 text-left truncate">{labelText}</span>
          <CaretRight
            className={`w-3.5 h-3.5 shrink-0 text-txt-secondary dark:text-txt-darkSecondary transition-transform duration-150 ${
              pickerOpen ? 'rotate-90 text-link' : 'group-hover:text-link'
            }`}
            aria-hidden="true"
          />
        </button>

        <AnimatePresence initial={false}>
          {pickerOpen && (
            <motion.div
              id={listboxId}
              role="listbox"
              aria-label={t('provider.matching.statusRowLabel')}
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              <div className="mx-1 mb-1 p-1 rounded-xl bg-surface-page/75 dark:bg-white/[0.04] border border-match-border space-y-0.5">
                {options.map((opt) => {
                  const selected = isOnline === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      aria-disabled={opt.disabled ? 'true' : undefined}
                      disabled={saving || loading}
                      onClick={() => handleSelect(opt.value)}
                      data-testid={opt.value ? `${testIdPrefix}-status-option-online` : `${testIdPrefix}-status-option-offline`}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                        opt.disabled
                          ? 'cursor-not-allowed opacity-70'
                          : selected
                            ? 'cursor-pointer bg-primary/10 dark:bg-primary/15'
                            : 'cursor-pointer hover:bg-primary/8 dark:hover:bg-white/5'
                      }`}
                    >
                      <ProviderPresenceBadge online={opt.value} size="md" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-bold text-txt-primary dark:text-txt-darkPrimary leading-tight">
                          {opt.label}
                        </span>
                        <span className="block text-[0.6875rem] text-txt-secondary dark:text-txt-darkSecondary truncate mt-0.5 leading-tight">
                          {opt.subtitle}
                        </span>
                      </span>
                      {selected && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0 text-link"
                          weight="bold"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {showRuleNote && (
          <span id={ruleDescId} data-testid="provider-online-rule-note" className="sr-only">
            {t('provider.matching.autoOfflineRuleNote')}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center">
      <button
        type="button"
        role="switch"
        aria-checked={isOnline}
        aria-disabled={isPendingVerification ? 'true' : undefined}
        aria-label={isOnline ? t('provider.matching.statusOnlineAria') : t('provider.matching.statusOfflineAria')}
        aria-describedby={ruleDescId}
        title={titleText}
        disabled={saving || loading}
        onClick={handleToggle}
        data-testid="provider-online-toggle"
        className={`neu-btn min-h-[2.75rem] px-3 py-2 rounded-xl inline-flex items-center gap-1.5 sm:gap-2 text-xs font-extrabold transition-colors active:scale-[0.97] disabled:opacity-60 border ${
          isOnline
            ? 'cursor-pointer border-success/35 bg-success-soft dark:bg-success-darkSoft text-success dark:text-success-dark'
            : isPendingVerification
              ? 'cursor-not-allowed opacity-75 border-dashed border-match-border text-match-muted'
              : 'cursor-pointer border-match-border text-match-muted'
        }`}
      >
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          {isOnline && !saving && !prefersReducedMotion && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success dark:bg-success-dark opacity-75" />
          )}
          <span
            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
              isOnline ? 'bg-success dark:bg-success-dark' : 'bg-match-muted/60'
            }`}
          />
        </span>
        <Broadcast className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
        <span className="whitespace-nowrap">{labelText}</span>
      </button>
      <span id={ruleDescId} data-testid="provider-online-rule-note" className="sr-only">
        {t('provider.matching.autoOfflineRuleNote')}
      </span>
    </div>
  );
}
