import { useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { toast, resolveValue } from 'react-hot-toast';
import {
  CheckCircle,
  PauseCircle,
  WarningCircle,
  SpinnerGap,
  BellRinging,
  X,
} from '@phosphor-icons/react';
import { playToastSound } from '@/lib/audio';
import { getStoredLanguage, isPortalPath, translate } from '@/i18n';

const TONE_STYLES = {
  success: {
    Icon: CheckCircle,
    weight: 'fill',
    badge: 'bg-emerald-500/12 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300',
    miniBadge: 'bg-emerald-500 text-white',
    ring: '#10b981',
    action: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/22',
  },
  error: {
    Icon: WarningCircle,
    weight: 'fill',
    badge: 'bg-rose-500/12 dark:bg-rose-400/15 text-rose-700 dark:text-rose-300',
    miniBadge: 'bg-rose-500 text-white',
    ring: '#f43f5e',
    action: 'bg-rose-500/14 text-rose-700 dark:text-rose-300 hover:bg-rose-500/22',
  },
  paused: {
    Icon: PauseCircle,
    weight: 'fill',
    badge: 'bg-amber-500/15 dark:bg-amber-400/15 text-amber-700 dark:text-amber-300',
    miniBadge: 'bg-amber-500 text-white',
    ring: '#f59e0b',
    action: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25',
  },
  loading: {
    Icon: SpinnerGap,
    weight: 'bold',
    badge: 'bg-primary/12 dark:bg-primary/20 text-link',
    miniBadge: 'bg-primary text-white',
    ring: 'rgb(var(--primary-rgb))',
    action: 'bg-primary/14 text-link hover:bg-primary/22',
  },
  notice: {
    Icon: BellRinging,
    weight: 'fill',
    badge: 'bg-slate-500/10 dark:bg-white/10 text-txt-secondary dark:text-txt-darkSecondary',
    miniBadge: 'bg-primary text-white',
    ring: '#64748b',
    action: 'bg-primary/14 text-link hover:bg-primary/22',
  },
};

const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const getInitials = (name = '') =>
  String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

const NeumorphicToast = ({ t, defaultPosition = 'bottom-left' }) => {
  const prefersReducedMotion = useReducedMotion();
  const message = resolveValue(t.message, t);
  const isCurrentVisible = t.visible !== false;
  const pathname = typeof window !== 'undefined' ? window.location?.pathname || '' : '';
  const lang = isPortalPath(pathname) ? getStoredLanguage() : 'en';

  const rawText = typeof message === 'string' ? message : '';
  const lower = rawText.toLowerCase();
  const isPaused =
    t.icon === 'pause' ||
    t.type === 'pause' ||
    lower.includes('paused') ||
    lower.includes('suspended') ||
    lower.includes('revoked') ||
    lower.includes('naka-pause') ||
    lower.includes('binawi');

  const isSuccess = t.type === 'success' && !isPaused;
  const isError = t.type === 'error';
  const isLoading = t.type === 'loading';

  useEffect(() => {
    playToastSound(isPaused ? 'blank' : t.type);
  }, [t.type, isPaused]);

  const toneKey = isPaused
    ? 'paused'
    : isSuccess
      ? 'success'
      : isError
        ? 'error'
        : isLoading
          ? 'loading'
          : 'notice';

  const tone = TONE_STYLES[toneKey];
  const Icon = tone.Icon;

  let defaultTitle = translate(lang, 'common.toast.notice');
  if (isPaused) {
    defaultTitle = translate(lang, 'common.toast.paused');
  } else if (isSuccess) {
    defaultTitle =
      lower.includes('grant') || lower.includes('pinayagan')
        ? translate(lang, 'common.toast.granted')
        : translate(lang, 'common.toast.saved');
  } else if (isError) {
    defaultTitle = translate(lang, 'common.toast.failed');
  } else if (isLoading) {
    defaultTitle = translate(lang, 'common.toast.syncing');
  }

  const title = t.title || defaultTitle;
  const avatarUrl = t.avatarUrl || '';
  const avatarInitials = t.initials || (t.actorName ? getInitials(t.actorName) : '');
  const hasAvatar = Boolean(avatarUrl || avatarInitials);

  const position = t.position || defaultPosition;
  const isLeft = position.endsWith('left');
  const isRight = position.endsWith('right');
  const isBottom = position.startsWith('bottom');

  const enterOffset = isLeft ? { x: -28, y: 0 } : isRight ? { x: 28, y: 0 } : { x: 0, y: isBottom ? 16 : -14 };
  const exitOffset = isLeft ? { x: -24, y: 0 } : isRight ? { x: 24, y: 0 } : { x: 0, y: isBottom ? 12 : -10 };

  const durationMs =
    !isLoading && Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0;

  return (
    <motion.div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      initial={prefersReducedMotion ? { opacity: 0 } : { ...enterOffset, scale: 0.96, opacity: 1 }}
      animate={
        isCurrentVisible
          ? prefersReducedMotion
            ? { opacity: 1, transition: { duration: 0.14 } }
            : { opacity: 1, x: 0, y: 0, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 28, mass: 0.75 } }
          : prefersReducedMotion
            ? { opacity: 0, transition: { duration: 0.12 } }
            : { opacity: 0, ...exitOffset, scale: 0.94, transition: { duration: 0.16, ease: 'easeIn' } }
      }
      drag={isLeft || isRight ? 'x' : 'y'}
      dragConstraints={{ top: 0, bottom: 0, left: 0, right: 0 }}
      dragElastic={0.45}
      onDragEnd={(_, info) => {
        if (isLeft && (info.offset.x < -28 || info.velocity.x < -220)) toast.dismiss(t.id);
        else if (isRight && (info.offset.x > 28 || info.velocity.x > 220)) toast.dismiss(t.id);
        else if (!isLeft && !isRight && (Math.abs(info.offset.y) > 20 || Math.abs(info.velocity.y) > 200)) {
          toast.dismiss(t.id);
        }
      }}
      className="pointer-events-auto select-none max-w-[min(92vw,24rem)] w-auto relative overflow-hidden flex items-center gap-3 pl-2 pr-2.5 py-2 rounded-full border border-slate-900/[0.12] dark:border-white/35 bg-gradient-to-br from-white/35 via-white/[0.12] to-white/25 dark:from-white/[0.14] dark:via-slate-950/20 dark:to-white/[0.08] backdrop-blur-[2px] shadow-[0_14px_34px_-8px_rgba(15,23,42,0.22),0_4px_12px_-2px_rgba(15,23,42,0.10),inset_0_2px_1px_rgba(255,255,255,0.98),inset_0_-1px_1.5px_rgba(15,23,42,0.08),inset_1px_0_1px_rgba(255,255,255,0.7)] dark:shadow-[0_18px_44px_-8px_rgba(0,0,0,0.68),inset_0_1.5px_1px_rgba(255,255,255,0.55),inset_0_-1px_1.5px_rgba(255,255,255,0.18),inset_1px_0_1px_rgba(255,255,255,0.28)]"
      style={{ WebkitBackdropFilter: 'blur(2px)' }}
    >
        {/* Crisp upper-half specular gloss reflection */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[52%] rounded-t-full bg-gradient-to-b from-white/75 via-white/25 to-white/[0.04] dark:from-white/30 dark:via-white/10 dark:to-transparent"
        />
        {/* Care Avatar or Concentric Medallion with Countdown Ring */}
        {hasAvatar ? (
          <div className="relative z-10 w-9 h-9 shrink-0" aria-hidden="true">
            <div className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center bg-primary/15 text-link text-xs font-extrabold ring-1 ring-white/50 dark:ring-white/20">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <span>{avatarInitials}</span>
              )}
            </div>
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-white/80 dark:ring-slate-900/90 ${tone.miniBadge}`}
            >
              <Icon
                weight={tone.weight}
                className={`w-2.5 h-2.5 ${isLoading ? 'animate-spin' : ''}`}
              />
            </span>
          </div>
        ) : (
          <div className="relative z-10 w-9 h-9 shrink-0 flex items-center justify-center" aria-hidden="true">
            <span className={`w-8 h-8 rounded-full flex items-center justify-center ${tone.badge}`}>
              <Icon
                weight={tone.weight}
                className={`w-[1.125rem] h-[1.125rem] ${isLoading ? 'animate-spin' : ''}`}
              />
            </span>
            {durationMs > 0 && !prefersReducedMotion && (
              <svg
                className="absolute inset-0 w-9 h-9 -rotate-90 pointer-events-none"
                viewBox="0 0 36 36"
              >
                <circle
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={tone.ring}
                  strokeOpacity="0.2"
                  strokeWidth="2"
                />
                <motion.circle
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={tone.ring}
                  strokeOpacity="0.9"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  initial={{ strokeDashoffset: 0 }}
                  animate={{ strokeDashoffset: isCurrentVisible ? RING_CIRCUMFERENCE : RING_CIRCUMFERENCE }}
                  transition={{ duration: durationMs / 1000, ease: 'linear' }}
                />
              </svg>
            )}
          </div>
        )}

        {/* Structured Two-Tier Copy */}
        <div className="relative z-10 min-w-0 flex-1 pr-1">
          <p className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
            {title}
          </p>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-200/90 leading-snug line-clamp-2 mt-0.5">
            {message}
          </div>
        </div>

        {/* Optional Action Pill + Circular Dismiss */}
        <div className="relative z-10 flex items-center gap-1 shrink-0">
          {t.actionLabel && typeof t.onAction === 'function' && (
            <button
              type="button"
              onClick={() => {
                t.onAction();
                toast.dismiss(t.id);
              }}
              className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${tone.action}`}
            >
              {t.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => toast.dismiss(t.id)}
            aria-label={translate(lang, 'notif.dismissTitle')}
            className="w-7 h-7 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200/80 hover:bg-white/40 dark:hover:bg-white/15 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <X className="w-3.5 h-3.5" weight="bold" aria-hidden="true" />
          </button>
        </div>
    </motion.div>
  );
};

export default NeumorphicToast;
