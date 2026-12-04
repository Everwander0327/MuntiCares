import { useLayoutEffect, useRef } from 'react';

const PILL_CLASS =
  'pointer-events-none absolute inset-0 overflow-hidden border border-slate-900/[0.14] dark:border-white/30 bg-slate-900/[0.02] dark:bg-white/[0.06] shadow-[0_4px_12px_-3px_rgba(15,23,42,0.14),inset_0_1.5px_0_rgba(255,255,255,0.95),inset_0_-1px_1px_rgba(15,23,42,0.08),inset_1px_0_0_rgba(255,255,255,0.75)] dark:shadow-[0_8px_18px_-4px_rgba(0,0,0,0.55),inset_0_1.5px_1px_rgba(255,255,255,0.5),inset_0_-1px_1px_rgba(255,255,255,0.14)]';

const lastRects = new Map();

function measureRelativeToTrack(button) {
  const track = button?.parentElement;
  if (!button || !track) return null;
  const b = button.getBoundingClientRect();
  const t = track.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  return {
    left: b.left - t.left + track.scrollLeft,
    top: b.top - t.top + track.scrollTop,
    width: b.width,
    height: b.height,
    track,
  };
}

export function SlidingGlassPill({ layoutId, radiusClass = 'rounded-xl', className = '' }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const button = el?.parentElement;
    if (!el || !button || !layoutId) return undefined;

    const current = measureRelativeToTrack(button);
    const prev = lastRects.get(layoutId);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (
      current &&
      prev &&
      prev.track === current.track &&
      !prefersReducedMotion &&
      (Math.abs(prev.left - current.left) > 0.5 || Math.abs(prev.top - current.top) > 0.5)
    ) {
      const dx = prev.left - current.left;
      const dy = prev.top - current.top;
      const sx = prev.width / current.width;
      const sy = prev.height / current.height;

      el.style.transition = 'none';
      el.style.transformOrigin = 'top left';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      // Force layout so the inverted frame commits before transitioning back to identity.
      void el.offsetWidth;
      el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
    }

    if (current) {
      lastRects.set(layoutId, current);
    }

    return () => {
      const latest = measureRelativeToTrack(button);
      if (latest) {
        lastRects.set(layoutId, latest);
      }
    };
  }, [layoutId]);

  return (
    <span ref={ref} aria-hidden="true" className={`${PILL_CLASS} ${radiusClass} ${className}`.trim()}>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-gradient-to-b from-white/45 to-transparent dark:from-white/25 dark:to-transparent" />
    </span>
  );
}

export default SlidingGlassPill;
