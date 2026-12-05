import { useId, useLayoutEffect, useRef, useState } from 'react';

// Optical 360-degree rounded-rect SDF refraction for floating liquid glass chrome.
// Matches SlidingGlassPill's convex bezel math with light optical diffusion for legible overlays.
const VARIANT_CONFIG = {
  topbar: {
    bezel: 22,
    scale: 18,
    svgBlur: 2.8,
    className: 'mc-liquid-glass mc-liquid-glass--topbar',
  },
  sidebar: {
    bezel: 22,
    scale: 17,
    svgBlur: 3,
    className: 'mc-liquid-glass mc-liquid-glass--sidebar',
  },
  dock: {
    bezel: 22,
    scale: 20,
    svgBlur: 2.4,
    className: 'mc-liquid-glass mc-liquid-glass--dock',
  },
  popover: {
    bezel: 24,
    scale: 19,
    svgBlur: 3.2,
    className: 'mc-liquid-glass mc-liquid-glass--popover',
  },
};

const MAX_MAP_AXIS = 480;
const MAX_CACHE_ENTRIES = 32;
const RESIZE_DEBOUNCE_MS = 120;

const chromeDisplacementCache = new Map();

export function supportsChromeSvgBackdrop() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /(Chrome|Chromium|Edg|OPR)\//.test(ua) && !/CriOS|FxiOS/.test(ua);
}

function getChromeDisplacementMap(width, height, borderRadius, bezelWidth) {
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 4 || h < 4 || typeof document === 'undefined') return null;

  const r = Math.max(0, Math.min(Math.round(borderRadius), Math.floor(Math.min(w, h) / 2)));
  // Downsample large chrome maps cleanly; feImage bilinearly interpolates smooth normal gradients on GPU.
  const downscale = Math.min(1, MAX_MAP_AXIS / Math.max(w, h));
  const cw = Math.max(4, Math.round(w * downscale));
  const ch = Math.max(4, Math.round(h * downscale));
  const key = `${cw}x${ch}r${Math.round(r * downscale)}:${bezelWidth}`;

  const cached = chromeDisplacementCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(cw, ch);
  const data = image.data;

  const sxFactor = w / cw;
  const syFactor = h / ch;
  const hx = w / 2;
  const hy = h / 2;
  const bx = hx - r;
  const by = hy - r;
  const bezel = Math.max(4, Math.min(bezelWidth, Math.min(w, h) * 0.42));

  for (let py = 0; py < ch; py += 1) {
    const y = (py + 0.5) * syFactor - hy;
    const ay = Math.abs(y);
    const qy = ay - by;
    const oy = qy > 0 ? qy : 0;
    const sy = y >= 0 ? 1 : -1;

    for (let px = 0; px < cw; px += 1) {
      const x = (px + 0.5) * sxFactor - hx;
      const ax = Math.abs(x);
      const qx = ax - bx;
      const ox = qx > 0 ? qx : 0;
      const sx = x >= 0 ? 1 : -1;

      const outDist = Math.hypot(ox, oy);
      const inDist = Math.min(Math.max(qx, qy), 0);
      const distFromEdge = -(outDist + inDist - r);

      let rCh = 128;
      let gCh = 128;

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
        rCh = Math.max(0, Math.min(255, Math.round(128 - nx * mag * 127)));
        gCh = Math.max(0, Math.min(255, Math.round(128 - ny * mag * 127)));
      }

      const idx = (py * cw + px) * 4;
      data[idx] = rCh;
      data[idx + 1] = gCh;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');

  if (chromeDisplacementCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = chromeDisplacementCache.keys().next().value;
    chromeDisplacementCache.delete(oldestKey);
  }
  chromeDisplacementCache.set(key, url);
  return url;
}

/**
 * Non-interactive optical Liquid Glass backing layer for floating navigation chrome.
 * Renders as an absolute inset-0 sibling behind nav content so dropdowns and popovers
 * stay unclipped and preserve their own backdrop blur.
 */
export function LiquidGlassSurface({ variant = 'topbar', className = '' }) {
  const cfg = VARIANT_CONFIG[variant] || VARIANT_CONFIG.topbar;
  const ref = useRef(null);
  const rawId = useId();
  const filterId = `mc-liquid-chrome-${variant}-${rawId.replace(/:/g, '')}`;
  const [canRefract] = useState(supportsChromeSvgBackdrop);
  const [mapState, setMapState] = useState(null);
  const mapKeyRef = useRef('');

  useLayoutEffect(() => {
    const el = ref.current;
    if (!canRefract || !el) return undefined;

    let timerId = 0;

    const computeMap = () => {
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (w < 4 || h < 4) return;

      const radius = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
      const key = `${w}x${h}r${radius}:${cfg.bezel}`;
      if (mapKeyRef.current === key) return;
      mapKeyRef.current = key;

      const url = getChromeDisplacementMap(w, h, radius, cfg.bezel);
      if (url) {
        setMapState({ url, width: w, height: h });
      }
    };

    computeMap();

    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(computeMap, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(el);

    return () => {
      if (timerId) clearTimeout(timerId);
      observer.disconnect();
    };
  }, [canRefract, cfg.bezel]);

  const useRefraction = canRefract && Boolean(mapState);
  const backdropValue = useRefraction
    ? `url(#${filterId}) saturate(var(--lg-saturate, 185%)) brightness(var(--lg-bright, 1.18)) contrast(var(--lg-contrast, 0.92))`
    : undefined;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-liquid-glass-chrome={variant}
      className={`${cfg.className} ${className}`.trim()}
      style={
        backdropValue
          ? {
              backdropFilter: backdropValue,
              WebkitBackdropFilter: backdropValue,
            }
          : undefined
      }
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
              <feGaussianBlur
                in="SourceGraphic"
                stdDeviation={cfg.svgBlur}
                edgeMode="duplicate"
                result="frosted"
              />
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
                in="frosted"
                in2="dispMap"
                scale={cfg.scale}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
      )}
    </span>
  );
}

export default LiquidGlassSurface;
