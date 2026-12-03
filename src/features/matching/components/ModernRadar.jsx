import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useOptionalTheme } from '@/contexts/ThemeContext';

const RADAR_MAX_DOTS = 6;

const VIEWPORT_PINGS = [
  { cx: 204, cy: 60, color: 'rgb(var(--match-search-rgb))', outerR: 14, midR: 8.5 },
  { cx: 105, cy: 80, color: 'rgb(var(--match-search-rgb))', outerR: 12, midR: 0 },
  { cx: 195, cy: 132, color: 'rgb(var(--match-primary-rgb))', outerR: 12, midR: 0 },
  { cx: 122, cy: 134, color: 'rgb(var(--match-search-rgb))', outerR: 11, midR: 0 },
  { cx: 142, cy: 42, color: 'rgb(var(--match-primary-rgb))', outerR: 11, midR: 0 },
  { cx: 222, cy: 102, color: 'rgb(var(--match-search-rgb))', outerR: 11, midR: 0 },
];

/**
 * Derives decorative radar ping count strictly from real match_requests
 * dispatch_round and radius_expanded_count (never fabricated from elapsed time).
 */
export function getRadarRoundDotCount(match) {
  if (!match) return 0;
  if (match.status === 'matched') return 1;
  if (match.status !== 'searching') return 0;

  const round = Math.max(1, Number(match.dispatch_round) || 1);
  const expanded = Math.max(0, Number(match.radius_expanded_count) || 0);
  return Math.min(RADAR_MAX_DOTS, Math.max(1, round + expanded * 2));
}

export default function ModernRadar({
  variant = 'viewport',
  status = 'searching',
  notifiedCount = 3,
  active = true,
  className = '',
}) {
  const osReducedMotion = useReducedMotion();
  const theme = useOptionalTheme();
  const prefersReducedMotion = Boolean(osReducedMotion || theme?.reducedMotion);
  const [isTabVisible, setIsTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisChange = () => setIsTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const isSearching = status === 'searching';
  const isMatched = status === 'matched';
  const isRunning = Boolean(active) && isSearching && !prefersReducedMotion;
  const isPaused = isRunning && !isTabVisible;
  const sweepClass = isRunning
    ? `mc-radar-svg-sweep ${isPaused ? 'mc-radar-svg-sweep--paused' : ''}`.trim()
    : '';

  if (variant === 'mini-idle') {
    return (
      <svg
        width="24"
        height="24"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        data-testid="neighborhood-radar-mini"
        data-status="idle"
        className={className}
      >
        <circle cx="16" cy="16" r="13" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.4" strokeDasharray="2.5 2.5" />
        <circle cx="16" cy="16" r="8.5" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.4" />
        <path d="M16 16 L22.5 5 A13 13 0 0 1 28.5 13 Z" fill="currentColor" fillOpacity="0.28" />
        <line x1="16" y1="16" x2="28" y2="13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="22.5" cy="10.5" r="2.4" fill="rgb(var(--match-search-rgb))" stroke="currentColor" strokeWidth="1" />
        <circle cx="16" cy="16" r="3" fill="currentColor" />
      </svg>
    );
  }

  if (variant === 'mini-searching') {
    return (
      <svg
        width="24"
        height="24"
        viewBox="0 0 34 34"
        fill="none"
        aria-hidden="true"
        data-testid="neighborhood-radar-mini"
        data-status={status}
        data-running={isRunning ? 'true' : 'false'}
        data-paused={isPaused ? 'true' : 'false'}
        className={className}
      >
        <circle cx="17" cy="17" r="14" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.24" strokeWidth="1.3" strokeDasharray="2.5 2.5" />
        <circle cx="17" cy="17" r="9" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.35" strokeWidth="1.3" />
        <g className={sweepClass} style={{ transformOrigin: '17px 17px' }}>
          <path d="M17 17 L24 5.5 A14 14 0 0 1 30.5 14 Z" fill="rgb(var(--match-primary-rgb))" fillOpacity="0.3" />
          <line x1="17" y1="17" x2="30" y2="14" stroke="rgb(var(--match-primary-rgb))" strokeWidth="1.6" strokeLinecap="round" />
        </g>
        <circle cx="24" cy="11" r="2.7" fill="rgb(var(--match-search-rgb))" stroke="rgb(var(--match-bg-rgb))" strokeWidth="1.2" />
        <circle cx="10.5" cy="15" r="2.3" fill="rgb(var(--match-search-rgb))" stroke="rgb(var(--match-bg-rgb))" strokeWidth="1.2" />
        <circle cx="17" cy="17" r="3.3" fill="rgb(var(--match-primary-rgb))" stroke="rgb(var(--match-bg-rgb))" strokeWidth="1.4" />
      </svg>
    );
  }

  const visiblePings = isMatched
    ? [VIEWPORT_PINGS[0]]
    : VIEWPORT_PINGS.slice(0, Math.max(1, Math.min(VIEWPORT_PINGS.length, notifiedCount || 3)));

  return (
    <div
      aria-hidden="true"
      data-testid="neighborhood-radar"
      data-status={status}
      data-running={isRunning ? 'true' : 'false'}
      data-paused={isPaused ? 'true' : 'false'}
      className={`relative w-full h-[116px] rounded-xl overflow-hidden select-none bg-match-surface ${className}`.trim()}
    >
      <svg
        viewBox="0 0 314 188"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
      >
        {/* Subtle crosshair & bearing axes */}
        <line x1="157" y1="6" x2="157" y2="182" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.1" strokeWidth="1" />
        <line x1="20" y1="94" x2="294" y2="94" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.1" strokeWidth="1" />
        <line x1="75" y1="12" x2="239" y2="176" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.06" strokeWidth="1" />
        <line x1="239" y1="12" x2="75" y2="176" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.06" strokeWidth="1" />

        {/* Concentric sonar range rings (fully unclipped inside 188px height) */}
        <circle cx="157" cy="94" r="82" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="4 4" />
        <circle cx="157" cy="94" r="56" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.22" strokeWidth="1" />
        <circle cx="157" cy="94" r="30" fill="rgb(var(--match-primary-rgb))" fillOpacity="0.05" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.28" strokeWidth="1" />

        {/* Sweeping sonar beam wedge */}
        {isSearching && (
          <g className={sweepClass} style={{ transformOrigin: '157px 94px' }}>
            <path d="M157 94 L198 23 A82 82 0 0 1 236 72 Z" fill="rgb(var(--match-primary-rgb))" fillOpacity="0.2" />
            <line x1="157" y1="94" x2="236" y2="72" stroke="rgb(var(--match-primary-rgb))" strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        )}

        {/* Active caregiver pings */}
        {visiblePings.map((ping, idx) => (
          <g
            key={`${ping.cx}-${ping.cy}`}
            data-radar-dot={isMatched ? 'accepted' : 'notified'}
            className={isMatched ? 'text-success dark:text-success-dark' : undefined}
          >
            <circle cx={ping.cx} cy={ping.cy} r={ping.outerR} fill={isMatched ? 'currentColor' : ping.color} fillOpacity="0.2" />
            {ping.midR > 0 && (
              <circle cx={ping.cx} cy={ping.cy} r={ping.midR} fill={isMatched ? 'currentColor' : ping.color} fillOpacity="0.32" />
            )}
            <circle
              cx={ping.cx}
              cy={ping.cy}
              r={idx === 0 && isMatched ? 6 : 5}
              fill={isMatched ? 'currentColor' : ping.color}
              stroke="rgb(var(--match-bg-rgb))"
              strokeWidth="2"
            />
          </g>
        ))}

        {/* Center Home Beacon */}
        <g data-testid="neighborhood-radar-home">
          <circle cx="157" cy="94" r="18" fill="rgb(var(--match-primary-rgb))" fillOpacity="0.14" />
          <circle cx="157" cy="94" r="11" fill="rgb(var(--match-primary-rgb))" fillOpacity="0.22" />
          <circle cx="157" cy="94" r="7.5" fill="rgb(var(--match-primary-rgb))" stroke="rgb(var(--match-bg-rgb))" strokeWidth="2.5" />
          <circle cx="157" cy="94" r="2.2" fill="rgb(var(--match-bg-rgb))" />
        </g>
      </svg>
    </div>
  );
}
