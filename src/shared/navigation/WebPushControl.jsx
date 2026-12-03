import { useEffect, useState } from 'react';
import { BellRinging, BellSlash, SpinnerGap } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  enableWebPush,
  clearPushToken,
  isWebPushSupported,
  webPushOwner,
  PUSH_STATE_EVENT,
} from '@/lib/pushNotifications';
import { getFriendlyErrorMessage } from '@/lib/errorMessages';

export default function WebPushControl() {
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const supported = isWebPushSupported();

  const readPermission = () => globalThis.Notification?.permission ?? 'default';
  const readEnabled = () => webPushOwner() === user?.id && readPermission() === 'granted';

  const [permission, setPermission] = useState(readPermission);
  const [enabled, setEnabled] = useState(readEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => {
      setPermission(readPermission());
      setEnabled(readEnabled());
    };
    refresh();
    window.addEventListener(PUSH_STATE_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(PUSH_STATE_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [user?.id]);

  const toggle = async () => {
    if (!user?.id || busy) return;
    setBusy(true);
    setError('');
    try {
      if (enabled) {
        await clearPushToken();
      } else {
        await enableWebPush(user.id);
      }
      setPermission(readPermission());
      setEnabled(readEnabled());
    } catch (err) {
      setPermission(readPermission());
      setError(
        getFriendlyErrorMessage(err, {
          lang: language,
          context: 'push',
          fallbackKey: 'errors.push.updateFailed',
        })
      );
    } finally {
      setBusy(false);
    }
  };

  const isDenied = supported && permission === 'denied';
  const statusLabel = !supported
    ? t('settings.notifications.pushUnsupported')
    : isDenied
      ? t('settings.notifications.pushBlocked')
      : enabled
        ? t('settings.notifications.pushActive')
        : t('settings.notifications.pushOff');

  return (
    <div className="w-full space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3 w-full">
        <div className="flex items-center gap-2.5 text-sm font-medium text-tertiary min-w-0">
          {enabled ? (
            <BellRinging className="w-4 h-4 shrink-0 text-success dark:text-success-dark" aria-hidden="true" />
          ) : (
            <BellSlash className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span className={enabled ? 'text-ink dark:text-white font-semibold' : ''}>
            {statusLabel}
          </span>
        </div>

        {supported && !isDenied && (
          <button
            type="button"
            onClick={toggle}
            disabled={busy || !user?.id}
            className={`px-4 py-2.5 min-h-[2.75rem] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-all shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              enabled
                ? 'neu-btn text-txt-secondary dark:text-txt-darkSecondary hover:text-danger dark:hover:text-danger-dark'
                : 'neu-btn-primary'
            }`}
          >
            {busy && <SpinnerGap className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
            <span>
              {busy
                ? t('settings.notifications.updatingPush')
                : enabled
                  ? t('settings.notifications.disablePush')
                  : t('settings.notifications.enablePush')}
            </span>
          </button>
        )}
      </div>

      {!supported && (
        <p className="text-xs text-tertiary leading-relaxed">
          {t('settings.notifications.pushUnsupportedHint')}
        </p>
      )}

      {isDenied && (
        <p className="text-xs text-tertiary leading-relaxed">
          {t('settings.notifications.pushBlockedHint')}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-semibold text-danger dark:text-danger-dark">
          {error}
        </p>
      )}
    </div>
  );
}
