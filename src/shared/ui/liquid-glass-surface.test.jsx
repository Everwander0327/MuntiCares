import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LiquidGlassSurfaceDefault, { LiquidGlassSurface } from './liquid-glass-surface';

const ORIGINAL_UA = navigator.userAgent;

function setUserAgent(ua) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: ua,
  });
}

describe('LiquidGlassSurface', () => {
  beforeEach(() => {
    setUserAgent(ORIGINAL_UA);
  });

  afterEach(() => {
    cleanup();
    setUserAgent(ORIGINAL_UA);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('preserves named and default exports', () => {
    expect(LiquidGlassSurfaceDefault).toBe(LiquidGlassSurface);
  });

  it.each([
    ['topbar', 'mc-liquid-glass--topbar', 360],
    ['sidebar', 'mc-liquid-glass--sidebar', 320],
    ['dock', 'mc-liquid-glass--dock', 300],
    ['popover', 'mc-liquid-glass--popover', 340],
  ])('renders Chromium SDF edge refraction filter for %s and debounces ResizeObserver', (variant, expectedClass, initialWidth) => {
    vi.useFakeTimers();
    setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
    );

    const capturedImages = [];
    const mockCtx = {
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: vi.fn((img) => {
        capturedImages.push(img);
      }),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, opts) => {
      const el = origCreateElement(tag, opts);
      if (tag === 'canvas') {
        el.getContext = vi.fn(() => mockCtx);
        el.toDataURL = vi.fn(() => `data:image/png;base64,${el.width}x${el.height}`);
      }
      return el;
    });

    let roCallback = null;
    const disconnectSpy = vi.fn();
    class MockResizeObserver {
      constructor(cb) {
        roCallback = cb;
      }
      observe() {}
      disconnect() {
        disconnectSpy();
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    let mockWidth = initialWidth;
    let mockHeight = 64;
    const origOffsetW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const origOffsetH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get: () => mockWidth,
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get: () => mockHeight,
    });

    const origGetComputedStyle = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      const style = origGetComputedStyle(el);
      return new Proxy(style, {
        get(target, prop) {
          if (prop === 'borderTopLeftRadius') return variant === 'dock' ? '28px' : '20px';
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    });

    try {
      const { container, unmount } = render(
        <div className="relative">
          <LiquidGlassSurface variant={variant} />
        </div>
      );

      const surface = container.querySelector(`[data-liquid-glass-chrome="${variant}"]`);
      expect(surface).toBeTruthy();
      expect(surface.getAttribute('aria-hidden')).toBe('true');
      expect(surface.className).toContain('mc-liquid-glass');
      expect(surface.className).toContain(expectedClass);

      const filter = surface.querySelector('svg defs filter');
      const feBlur = filter?.querySelector('feGaussianBlur');
      const feImage = filter?.querySelector('feImage');
      const feDisp = filter?.querySelector('feDisplacementMap');
      expect(filter).toBeTruthy();
      expect(filter.id).toMatch(new RegExp(`^mc-liquid-chrome-${variant}-`));
      expect(feBlur?.getAttribute('result')).toBe('frosted');
      expect(feBlur?.getAttribute('edgeMode')).toBe('duplicate');
      expect(feImage?.getAttribute('href')).toBe(`data:image/png;base64,${initialWidth}x64`);
      expect(feDisp?.getAttribute('in')).toBe('frosted');
      expect(feDisp?.getAttribute('xChannelSelector')).toBe('R');
      expect(feDisp?.getAttribute('yChannelSelector')).toBe('G');
      expect(surface.style.backdropFilter).toContain(`url(#${filter.id})`);

      // Verify SDF displacement map has neutral interior and convex refraction at the expected edge.
      const img = capturedImages[0];
      expect(img).toBeTruthy();
      const pixelAt = (px, py) => {
        const i = (py * img.width + px) * 4;
        return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
      };
      expect(pixelAt(Math.floor(initialWidth / 2), 32)).toEqual([128, 128, 128, 255]);
      expect(pixelAt(0, 32)[0]).toBeGreaterThan(220);
      expect(pixelAt(initialWidth - 1, 32)[0]).toBeLessThan(35);
      expect(pixelAt(Math.floor(initialWidth / 2), 0)[1]).toBeGreaterThan(220);
      expect(pixelAt(Math.floor(initialWidth / 2), 63)[1]).toBeLessThan(35);

      // Debounced resize should not rebuild immediately, then rebuild after debounce settles.
      mockWidth = 240;
      act(() => {
        roCallback?.();
      });
      expect(feImage.getAttribute('href')).toBe(`data:image/png;base64,${initialWidth}x64`);

      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(feImage.getAttribute('href')).toBe('data:image/png;base64,240x64');

      unmount();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (origOffsetW) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetW);
      if (origOffsetH) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetH);
    }
  });

  it.each([
    [
      'Safari',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    ],
    [
      'Firefox',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
    ],
    [
      'Chrome iOS (CriOS)',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
    ],
  ])('falls back cleanly to CSS backdrop-filter without inline SVG in %s', (_browser, ua) => {
    setUserAgent(ua);
    const { container } = render(
      <div className="relative">
        <LiquidGlassSurface variant="dock" />
      </div>
    );

    const surface = container.querySelector('[data-liquid-glass-chrome="dock"]');
    expect(surface).toBeTruthy();
    expect(surface.querySelector('svg')).toBeNull();
    expect(surface.style.backdropFilter).toBe('');
  });
});
