import { useId, useLayoutEffect, useRef, useState } from 'react';

// Spring physics (bounce & settle)
const STIFFNESS = 320;
const DAMPING = 20;
const SETTLE_POS = 0.001;
const SETTLE_VEL = 0.002;
const MAX_DT = 0.05;
const SUBSTEP_DT = 1 / 120;

// Liquid stretch (velocity deformation along travel axis)
const MAX_STRETCH = 0.28;
const SQUASH_RATIO = 0.4;
const SPEED_DIVISOR = 6500;

// Drag interaction (liquid lift, spring-lagging follow & momentum snap)
const DRAG_THRESHOLD = 4;
const DRAG_STIFFNESS = 420;
const DRAG_DAMPING = 28;
const PRESS_LIFT_SCALE = 1.035;
const DRAG_LIFT_SCALE = 1.075;
const RUBBER_BAND_MAX = 18;
const FLICK_PROJECTION_SEC = 0.045;

// Optical refraction (rounded-rect SDF displacement map: subtle concave center zoom-out + inverted rim bevel)
const REFRACTION_SCALE = 14;
const BEZEL_WIDTH = 11;
const BEZEL_DISPLACEMENT = 4.2;
const CENTER_ZOOM_OUT = 0.08;
const CENTER_ZOOM_CAP = 3.2;
const MAX_CACHE_ENTRIES = 64;

const FALLBACK_BACKDROP = 'saturate(165%) brightness(1.04) contrast(1.03)';

const PILL_CLASS =
  'pointer-events-none absolute inset-0 z-20 overflow-hidden border border-white/75 dark:border-white/[0.22] bg-white/[0.04] dark:bg-white/[0.015] shadow-[0_6px_16px_-4px_rgba(15,23,42,0.18),0_1px_2px_rgba(15,23,42,0.07),inset_0_1px_1px_rgba(255,255,255,0.92),inset_0_-1px_2px_rgba(15,23,42,0.09),inset_0_0_0_0.5px_rgba(255,255,255,0.5)] dark:shadow-[0_6px_18px_-4px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.45),inset_0_-1px_2px_rgba(0,0,0,0.4),inset_0_0_0_0.5px_rgba(255,255,255,0.12)] data-[dragging=true]:shadow-[0_12px_28px_-4px_rgba(15,23,42,0.28),0_2px_6px_rgba(15,23,42,0.1),inset_0_1px_1.5px_rgba(255,255,255,0.98),inset_0_-1px_2px_rgba(15,23,42,0.12),inset_0_0_0_0.5px_rgba(255,255,255,0.65)] dark:data-[dragging=true]:shadow-[0_14px_30px_-4px_rgba(0,0,0,0.75),inset_0_1px_1.5px_rgba(255,255,255,0.6),inset_0_-1px_2px_rgba(0,0,0,0.5),inset_0_0_0_0.5px_rgba(255,255,255,0.2)]';

const lastRects = new Map();
const displacementMapCache = new Map();

function supportsSvgBackdropFilter() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /(Chrome|Chromium|Edg|OPR)\//.test(ua) && !/CriOS|FxiOS/.test(ua);
}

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

function isTrackOption(child) {
  if (!child) return false;
  if (child.tagName === 'BUTTON') return !child.disabled;
  if (child.tagName === 'A') return child.hasAttribute('href') && child.getAttribute('aria-disabled') !== 'true';
  return false;
}

function getTrackOptions(track) {
  if (!track) return [];
  return Array.from(track.children).filter(
    (child) => isTrackOption(child) && child.getBoundingClientRect().width > 0
  );
}

function rubberBand(overshoot, limit = RUBBER_BAND_MAX) {
  if (overshoot <= 0) return 0;
  return limit * (1 - Math.exp(-overshoot / (limit * 2.5)));
}

function clampWithRubberBand(value, min, max) {
  if (value < min) return min - rubberBand(min - value);
  if (value > max) return max + rubberBand(value - max);
  return value;
}

function activateOption(target) {
  if (!target || target.disabled) return;
  // Radix Tabs.Trigger switches on primary mousedown; standard React buttons switch on click.
  if (target.hasAttribute('data-radix-collection-item')) {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  }
  target.click();
}

function getDisplacementMapUrl(width, height, borderRadius) {
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 2 || h < 2 || typeof document === 'undefined') return null;

  const dpr =
    typeof window !== 'undefined' ? Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1))) : 1;
  const r = Math.max(0, Math.min(Math.round(borderRadius), Math.floor(Math.min(w, h) / 2)));
  const key = `${w}x${h}r${r}d${dpr}`;
  const cached = displacementMapCache.get(key);
  if (cached) return cached;

  const cw = w * dpr;
  const ch = h * dpr;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(cw, ch);
  const data = image.data;
  const hx = w / 2;
  const hy = h / 2;
  const bx = hx - r;
  const by = hy - r;
  // Keep a smooth optical center even on compact pills (e.g. EN/TL switchers),
  // and soften vertical bezel pull on short pills so text at rest stays clean on top/bottom edges.
  const bezel = Math.max(2, Math.min(BEZEL_WIDTH, Math.min(w, h) * 0.45));
  const yWeight = Math.min(1, Math.max(0.45, (h - 24) / 48));
  const maxDisp = REFRACTION_SCALE / 2;

  for (let py = 0; py < ch; py += 1) {
    const y = (py + 0.5) / dpr - hy;
    const ay = Math.abs(y);
    const qy = ay - by;
    const oy = qy > 0 ? qy : 0;
    const sy = y >= 0 ? 1 : -1;
    // Gentle isotropic minification across the interior, softly capped so wide pills never clip the rim bevel.
    const zoomDy = CENTER_ZOOM_CAP * Math.tanh((CENTER_ZOOM_OUT * y) / CENTER_ZOOM_CAP);

    for (let px = 0; px < cw; px += 1) {
      const x = (px + 0.5) / dpr - hx;
      const ax = Math.abs(x);
      const qx = ax - bx;
      const ox = qx > 0 ? qx : 0;
      const sx = x >= 0 ? 1 : -1;

      const outDist = Math.hypot(ox, oy);
      const inDist = Math.min(Math.max(qx, qy), 0);
      const sd = outDist + inDist - r;
      const distFromEdge = -sd;

      let dxPx = CENTER_ZOOM_CAP * Math.tanh((CENTER_ZOOM_OUT * x) / CENTER_ZOOM_CAP);
      let dyPx = zoomDy;

      if (distFromEdge < bezel) {
        let nx = 0;
        let ny = 0;
        if (outDist > 0) {
          nx = (ox / outDist) * sx;
          ny = (oy / outDist) * sy;
        } else if (qx > qy) {
          nx = sx;
        } else {
          ny = sy;
        }

        const t = distFromEdge <= 0 ? 1 : 1 - distFromEdge / bezel;
        const mag = t * t;
        // Inverted bevel displacement: curves refraction inward along the rim instead of flaring text outward.
        dxPx += nx * mag * BEZEL_DISPLACEMENT;
        dyPx += ny * yWeight * mag * BEZEL_DISPLACEMENT;
      }

      const rCh = Math.max(0, Math.min(255, Math.round(128 + (dxPx / maxDisp) * 127)));
      const gCh = Math.max(0, Math.min(255, Math.round(128 + (dyPx / maxDisp) * 127)));

      const idx = (py * cw + px) * 4;
      data[idx] = rCh;
      data[idx + 1] = gCh;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');

  if (displacementMapCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = displacementMapCache.keys().next().value;
    displacementMapCache.delete(oldestKey);
  }
  displacementMapCache.set(key, url);
  return url;
}

export function SlidingGlassPill({ layoutId, radiusClass = 'rounded-xl', className = '' }) {
  const ref = useRef(null);
  const rawId = useId();
  const filterId = `liquid-glass-${rawId.replace(/:/g, '')}`;
  const [canRefract] = useState(supportsSvgBackdropFilter);
  const [mapState, setMapState] = useState(null);
  const mapKeyRef = useRef('');
  const cancelFlipRef = useRef(null);
  const handedOffDragRef = useRef(false);

  // Spring FLIP + velocity-driven liquid stretch
  useLayoutEffect(() => {
    const el = ref.current;
    const button = el?.parentElement;
    if (!el || !button || !layoutId) return undefined;

    handedOffDragRef.current = false;
    const current = measureRelativeToTrack(button);
    const prev = lastRects.get(layoutId);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let settled = true;
    let p = 0;
    let v = 0;
    let dx = 0;
    let dy = 0;
    let dw = 0;
    let dh = 0;

    cancelFlipRef.current = () => {
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      settled = true;
    };

    if (
      current &&
      prev &&
      prev.track === current.track &&
      !prefersReducedMotion &&
      typeof requestAnimationFrame === 'function' &&
      (Math.abs(prev.left - current.left) > 0.5 ||
        Math.abs(prev.top - current.top) > 0.5 ||
        Math.abs(prev.width - current.width) > 0.5 ||
        Math.abs(prev.height - current.height) > 0.5)
    ) {
      dx = prev.left - current.left;
      dy = prev.top - current.top;
      dw = prev.width - current.width;
      dh = prev.height - current.height;
      const cdx = dx + dw / 2;
      const cdy = dy + dh / 2;
      const horizontal = Math.abs(cdx) >= Math.abs(cdy);

      p = 1;
      v = 0;
      settled = false;

      const applyTransform = () => {
        const baseSx = Math.max(0.2, 1 + (dw / current.width) * p);
        const baseSy = Math.max(0.2, 1 + (dh / current.height) * p);
        const speed = Math.hypot(cdx * v, cdy * v);
        const stretch = Math.min(MAX_STRETCH, speed / SPEED_DIVISOR);
        const stretchX = horizontal ? 1 + stretch : 1 - stretch * SQUASH_RATIO;
        const stretchY = horizontal ? 1 - stretch * SQUASH_RATIO : 1 + stretch;

        const totalSx = baseSx * stretchX;
        const totalSy = baseSy * stretchY;
        // Compensate translate so stretch expands around the pill's center, not top-left.
        const tx = dx * p + (current.width * (baseSx - totalSx)) / 2;
        const ty = dy * p + (current.height * (baseSy - totalSy)) / 2;

        el.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${totalSx}, ${totalSy})`;
      };

      el.style.transformOrigin = 'top left';
      el.style.willChange = 'transform';
      applyTransform();

      let lastTime = performance.now();
      const tick = (now) => {
        let remaining = Math.min(Math.max((now - lastTime) / 1000, 0), MAX_DT);
        lastTime = now;

        while (remaining > 0) {
          const step = Math.min(remaining, SUBSTEP_DT);
          const accel = -STIFFNESS * p - DAMPING * v;
          v += accel * step;
          p += v * step;
          remaining -= step;
        }

        if (Math.abs(p) < SETTLE_POS && Math.abs(v) < SETTLE_VEL) {
          settled = true;
          rafId = 0;
          el.style.transform = '';
          el.style.transformOrigin = '';
          el.style.willChange = '';
          const finalRect = measureRelativeToTrack(button);
          if (finalRect) {
            lastRects.set(layoutId, finalRect);
          }
          return;
        }

        applyTransform();
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    } else {
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.willChange = '';
    }

    if (current) {
      lastRects.set(layoutId, current);
    }

    return () => {
      cancelFlipRef.current = null;
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.willChange = '';

      if (handedOffDragRef.current) {
        return;
      }

      if (!settled && current) {
        // Save mid-flight position so rapid clicks redirect smoothly and StrictMode remounts preserve prev.
        lastRects.set(layoutId, {
          left: current.left + dx * p,
          top: current.top + dy * p,
          width: Math.max(1, current.width + dw * p),
          height: Math.max(1, current.height + dh * p),
          track: current.track,
        });
        return;
      }

      const latest = measureRelativeToTrack(button);
      if (latest) {
        lastRects.set(layoutId, latest);
      }
    };
  }, [layoutId]);

  // Pointer drag interaction (press lift, spring-lagging follow, rubber-band bounds, snap to nearest tab)
  useLayoutEffect(() => {
    const el = ref.current;
    const button = el?.parentElement;
    const track = button?.parentElement;
    if (!el || !button || !track || !layoutId) return undefined;

    const prevCursor = button.style.cursor;
    const prevTouchAction = button.style.touchAction;
    const enabledButtons = Array.from(track.children).filter(isTrackOption);

    if (enabledButtons.length >= 2) {
      const rects = enabledButtons.map((opt) => opt.getBoundingClientRect());
      const spanX = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
      const spanY = Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top));
      button.style.cursor = 'grab';
      // Allow perpendicular page scrolling while reserving the track axis for pill dragging.
      button.style.touchAction = spanX >= spanY ? 'pan-y' : 'pan-x';
    }

    let dragRafId = 0;
    let activePointerId = null;
    let isPressed = false;
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let horizontal = true;
    let baseRect = null;
    let optionMeta = [];
    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;

    // Live spring state (offset relative to button top-left, dimensions, lift scale)
    let curX = 0;
    let curY = 0;
    let vx = 0;
    let vy = 0;
    let curW = 0;
    let curH = 0;
    let vw = 0;
    let vh = 0;
    let lift = 1;
    let vLift = 0;

    let targetX = 0;
    let targetY = 0;
    let targetW = 0;
    let targetH = 0;
    let targetLift = 1;
    let lastTime = 0;

    const prefersReducedMotion = () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const stopDragRaf = () => {
      if (dragRafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(dragRafId);
        dragRafId = 0;
      }
    };

    const resetVisuals = () => {
      el.style.transform = '';
      el.style.transformOrigin = '';
      el.style.willChange = '';
      delete el.dataset.dragging;
      button.style.cursor = getTrackOptions(track).length >= 2 ? 'grab' : prevCursor;
    };

    const findNearestOption = (cx, cy) => {
      let best = optionMeta[0];
      let bestDist = Infinity;
      for (const opt of optionMeta) {
        const ocx = opt.relLeft + opt.width / 2;
        const ocy = opt.relTop + opt.height / 2;
        const d = Math.hypot(cx - ocx, cy - ocy);
        if (d < bestDist) {
          bestDist = d;
          best = opt;
        }
      }
      return best;
    };

    const applyDragTransform = () => {
      if (!baseRect) return;
      const baseSx = Math.max(0.2, curW / baseRect.width);
      const baseSy = Math.max(0.2, curH / baseRect.height);
      const speed = prefersReducedMotion() ? 0 : Math.hypot(vx, vy);
      const stretch = Math.min(MAX_STRETCH, speed / SPEED_DIVISOR);
      const stretchX = horizontal ? 1 + stretch : 1 - stretch * SQUASH_RATIO;
      const stretchY = horizontal ? 1 - stretch * SQUASH_RATIO : 1 + stretch;

      const totalSx = baseSx * stretchX * lift;
      const totalSy = baseSy * stretchY * lift;
      // Anchor both lift and velocity stretch around the pill's center.
      const tx = curX + (baseRect.width * (baseSx - totalSx)) / 2;
      const ty = curY + (baseRect.height * (baseSy - totalSy)) / 2;

      el.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${totalSx}, ${totalSy})`;
    };

    const startSpringLoop = () => {
      if (dragRafId || typeof requestAnimationFrame !== 'function') return;
      el.style.transformOrigin = 'top left';
      el.style.willChange = 'transform';
      lastTime = performance.now();

      const tick = (now) => {
        let remaining = Math.min(Math.max((now - lastTime) / 1000, 0), MAX_DT);
        lastTime = now;

        const stiffness = isPressed ? DRAG_STIFFNESS : STIFFNESS;
        const damping = isPressed ? DRAG_DAMPING : DAMPING;

        while (remaining > 0) {
          const step = Math.min(remaining, SUBSTEP_DT);

          const ax = stiffness * (targetX - curX) - damping * vx;
          vx += ax * step;
          curX += vx * step;

          const ay = stiffness * (targetY - curY) - damping * vy;
          vy += ay * step;
          curY += vy * step;

          const aw = stiffness * (targetW - curW) - damping * vw;
          vw += aw * step;
          curW += vw * step;

          const ah = stiffness * (targetH - curH) - damping * vh;
          vh += ah * step;
          curH += vh * step;

          const al = stiffness * (targetLift - lift) - damping * vLift;
          vLift += al * step;
          lift += vLift * step;

          remaining -= step;
        }

        const atRest =
          !isPressed &&
          Math.abs(targetX - curX) < 0.25 &&
          Math.abs(targetY - curY) < 0.25 &&
          Math.abs(vx) < 1 &&
          Math.abs(vy) < 1 &&
          Math.abs(targetW - curW) < 0.25 &&
          Math.abs(targetH - curH) < 0.25 &&
          Math.abs(targetLift - lift) < 0.002 &&
          Math.abs(vLift) < 0.01;

        if (atRest) {
          dragRafId = 0;
          resetVisuals();
          return;
        }

        applyDragTransform();
        dragRafId = requestAnimationFrame(tick);
      };

      dragRafId = requestAnimationFrame(tick);
    };

    const preventSelect = (event) => event.preventDefault();

    const onPointerDown = (e) => {
      if (e.button !== 0 || isPressed) return;
      const options = getTrackOptions(track);
      if (options.length < 2) return;

      const measured = measureRelativeToTrack(button);
      if (!measured) return;

      cancelFlipRef.current?.();
      stopDragRaf();

      baseRect = measured;
      const trackRect = track.getBoundingClientRect();
      optionMeta = options.map((opt) => {
        const r = opt.getBoundingClientRect();
        const leftInTrack = r.left - trackRect.left + track.scrollLeft;
        const topInTrack = r.top - trackRect.top + track.scrollTop;
        return {
          el: opt,
          relLeft: leftInTrack - baseRect.left,
          relTop: topInTrack - baseRect.top,
          width: r.width,
          height: r.height,
        };
      });

      const minLeft = Math.min(...optionMeta.map((o) => o.relLeft));
      const maxRight = Math.max(...optionMeta.map((o) => o.relLeft + o.width));
      const minTop = Math.min(...optionMeta.map((o) => o.relTop));
      const maxBottom = Math.max(...optionMeta.map((o) => o.relTop + o.height));

      horizontal = maxRight - minLeft >= maxBottom - minTop;
      minX = minLeft;
      maxX = maxRight - baseRect.width;
      minY = minTop;
      maxY = maxBottom - baseRect.height;

      activePointerId = e.pointerId;
      isPressed = true;
      isDragging = false;
      startX = e.clientX;
      startY = e.clientY;

      curX = 0;
      curY = 0;
      vx = 0;
      vy = 0;
      curW = baseRect.width;
      curH = baseRect.height;
      vw = 0;
      vh = 0;
      lift = 1;
      vLift = 0;

      targetX = 0;
      targetY = 0;
      targetW = baseRect.width;
      targetH = baseRect.height;
      targetLift = prefersReducedMotion() ? 1 : PRESS_LIFT_SCALE;

      if (!prefersReducedMotion()) {
        startSpringLoop();
      }

      document.addEventListener('selectstart', preventSelect);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
    };

    const onPointerMove = (e) => {
      if (!isPressed || e.pointerId !== activePointerId || !baseRect) return;

      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;

      if (!isDragging) {
        const primary = horizontal ? Math.abs(deltaX) : Math.abs(deltaY);
        const cross = horizontal ? Math.abs(deltaY) : Math.abs(deltaX);
        if (primary < DRAG_THRESHOLD || primary < cross) return;

        isDragging = true;
        el.dataset.dragging = 'true';
        button.style.cursor = 'grabbing';
        try {
          button.setPointerCapture?.(e.pointerId);
        } catch {
          // Synthetic pointer events in tests may not map to an active native pointer id.
        }
      }

      if (horizontal) {
        targetX = clampWithRubberBand(deltaX, minX, maxX);
        targetY = 0;
      } else {
        targetX = 0;
        targetY = clampWithRubberBand(deltaY, minY, maxY);
      }

      const nearest = findNearestOption(targetX + curW / 2, targetY + curH / 2);
      if (nearest) {
        targetW = nearest.width;
        targetH = nearest.height;
        if (horizontal) {
          maxX = Math.max(...optionMeta.map((o) => o.relLeft + o.width)) - targetW;
        } else {
          maxY = Math.max(...optionMeta.map((o) => o.relTop + o.height)) - targetH;
        }
      }

      if (prefersReducedMotion()) {
        curX = targetX;
        curY = targetY;
        curW = targetW;
        curH = targetH;
        lift = 1;
        el.style.transformOrigin = 'top left';
        applyDragTransform();
      } else {
        targetLift = DRAG_LIFT_SCALE;
        startSpringLoop();
      }
    };

    const onPointerEnd = (e) => {
      if (!isPressed || e.pointerId !== activePointerId) return;

      document.removeEventListener('selectstart', preventSelect);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);

      try {
        if (button.hasPointerCapture?.(e.pointerId)) {
          button.releasePointerCapture?.(e.pointerId);
        }
      } catch {
        // Ignore if pointer capture was already released.
      }

      const wasDragging = isDragging;
      const cancelled = e.type === 'pointercancel';
      isPressed = false;
      isDragging = false;
      activePointerId = null;
      delete el.dataset.dragging;
      button.style.cursor = getTrackOptions(track).length >= 2 ? 'grab' : prevCursor;

      if (wasDragging && baseRect) {
        // Swallow only the browser's trailing trusted click on the original button after a drag,
        // without letting our own programmatic activation click consume the blocker first.
        const blockTrustedClick = (clickEvent) => {
          if (!clickEvent.isTrusted) return;
          clickEvent.preventDefault();
          clickEvent.stopPropagation();
          window.removeEventListener('click', blockTrustedClick, { capture: true });
        };
        window.addEventListener('click', blockTrustedClick, { capture: true });
        setTimeout(() => window.removeEventListener('click', blockTrustedClick, { capture: true }), 0);

        if (!cancelled) {
          const projX = prefersReducedMotion() ? curX : curX + vx * FLICK_PROJECTION_SEC;
          const projY = prefersReducedMotion() ? curY : curY + vy * FLICK_PROJECTION_SEC;
          const nearest = findNearestOption(projX + curW / 2, projY + curH / 2);

          if (nearest && nearest.el !== button) {
            stopDragRaf();
            handedOffDragRef.current = true;
            lastRects.set(layoutId, {
              left: baseRect.left + curX,
              top: baseRect.top + curY,
              width: Math.max(1, curW),
              height: Math.max(1, curH),
              track: baseRect.track,
            });
            activateOption(nearest.el);
            return;
          }
        }
      }

      if (prefersReducedMotion()) {
        stopDragRaf();
        resetVisuals();
        return;
      }

      targetX = 0;
      targetY = 0;
      if (baseRect) {
        targetW = baseRect.width;
        targetH = baseRect.height;
      }
      targetLift = 1;
      startSpringLoop();
    };

    button.addEventListener('pointerdown', onPointerDown);

    return () => {
      stopDragRaf();
      document.removeEventListener('selectstart', preventSelect);
      button.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('selectstart', preventSelect);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      delete el.dataset.dragging;
      button.style.cursor = prevCursor;
      button.style.touchAction = prevTouchAction;
    };
  }, [layoutId]);

  // SDF displacement map generation & resize sync (Chromium only)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!canRefract || !el) return undefined;

    const updateMap = () => {
      // Read untransformed layout dimensions so spring scale doesn't thrash the map cache.
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (w < 2 || h < 2) return;

      const radius = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
      const key = `${w}x${h}r${radius}`;
      if (mapKeyRef.current === key) return;
      mapKeyRef.current = key;

      const nextUrl = getDisplacementMapUrl(w, h, radius);
      if (nextUrl) {
        setMapState({ url: nextUrl, width: w, height: h });
      }
    };

    updateMap();

    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(updateMap);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canRefract, radiusClass, className]);

  const useRefraction = canRefract && Boolean(mapState);
  const backdropValue = useRefraction
    ? `url(#${filterId}) saturate(175%) brightness(1.04) contrast(1.02)`
    : FALLBACK_BACKDROP;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-liquid-glass-pill=""
      className={`${PILL_CLASS} ${radiusClass} ${className}`.trim()}
      style={{
        backdropFilter: backdropValue,
        WebkitBackdropFilter: backdropValue,
      }}
    >
      {useRefraction && (
        <svg
          aria-hidden="true"
          focusable="false"
          width="0"
          height="0"
          className="pointer-events-none absolute h-0 w-0 overflow-hidden"
        >
          <defs>
            <filter
              id={filterId}
              x="0"
              y="0"
              width={mapState.width}
              height={mapState.height}
              filterUnits="userSpaceOnUse"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                href={mapState.url}
                preserveAspectRatio="none"
                x="0"
                y="0"
                width={mapState.width}
                height={mapState.height}
                result="dispMap"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="dispMap"
                scale={REFRACTION_SCALE}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
      )}
      <span className="pointer-events-none absolute inset-x-0 top-0 h-[24%] bg-gradient-to-b from-white/30 via-white/[0.06] to-transparent dark:from-white/[0.12] dark:via-white/[0.02] dark:to-transparent" />
      <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/[0.12] via-transparent to-white/[0.03] dark:from-white/[0.06] dark:via-transparent dark:to-white/[0.015]" />
    </span>
  );
}

export default SlidingGlassPill;
