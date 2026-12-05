import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SlidingGlassPillDefault, { SlidingGlassPill } from './sliding-glass-pill';

const ORIGINAL_UA = navigator.userAgent;

function setUserAgent(ua) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: ua,
  });
}

function mockMatchMedia(reducedMotion) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function parseTransform(transformStr) {
  const match =
    /translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0(?:px)?\)\s*scale\(([-\d.]+),\s*([-\d.]+)\)/.exec(
      transformStr || ''
    );
  if (!match) return null;
  return {
    tx: Number(match[1]),
    ty: Number(match[2]),
    sx: Number(match[3]),
    sy: Number(match[4]),
  };
}

function SegmentedHarness({ layoutId, tabs }) {
  const [activeId, setActiveId] = useState(tabs[0].id);
  return (
    <div data-testid="track" className="neu-inset flex p-1.5 rounded-2xl gap-1">
      {tabs.map((tab) => {
        const active = activeId === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            data-testid={`tab-${tab.id}`}
            onClick={() => setActiveId(tab.id)}
            className="relative rounded-xl"
          >
            {active && <SlidingGlassPill layoutId={layoutId} />}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function installRectMocks(container, rects) {
  const track = container.querySelector('[data-testid="track"]');
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 400,
    height: 44,
    right: 400,
    bottom: 44,
    x: 0,
    y: 0,
    toJSON: () => {},
  });

  Object.entries(rects).forEach(([id, rect]) => {
    const btn = container.querySelector(`[data-testid="tab-${id}"]`);
    if (!btn) return;
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      left: rect.left,
      top: rect.top ?? 4,
      width: rect.width,
      height: rect.height ?? 36,
      right: rect.left + rect.width,
      bottom: (rect.top ?? 4) + (rect.height ?? 36),
      x: rect.left,
      y: rect.top ?? 4,
      toJSON: () => {},
    });
  });
}

describe('SlidingGlassPill', () => {
  let rafQueue;
  let nextRafId;
  let nowMs;

  beforeEach(() => {
    rafQueue = new Map();
    nextRafId = 1;
    nowMs = 1000;
    mockMatchMedia(false);
    setUserAgent(ORIGINAL_UA);

    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.stubGlobal('requestAnimationFrame', (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id) => {
      rafQueue.delete(id);
    });
  });

  afterEach(() => {
    cleanup();
    setUserAgent(ORIGINAL_UA);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stepFrames(count, dtMs = 16) {
    for (let i = 0; i < count; i += 1) {
      nowMs += dtMs;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      entries.forEach(([, cb]) => cb(nowMs));
    }
  }

  it('preserves named and default exports', () => {
    expect(SlidingGlassPillDefault).toBe(SlidingGlassPill);
  });

  it('springs with overshoot, stretches horizontally with vertical squash, and clears transform on settle', () => {
    const tabs = [
      { id: 'a', label: 'All' },
      { id: 'b', label: 'Unread Messages' },
    ];
    const { container } = render(<SegmentedHarness layoutId="test-spring-stretch" tabs={tabs} />);
    installRectMocks(container, {
      a: { left: 4, width: 100, height: 36 },
      b: { left: 112, width: 160, height: 36 },
    });

    fireEvent.click(screen.getByTestId('tab-b'));
    const pill = container.querySelector('[data-liquid-glass-pill]');
    expect(pill).toBeTruthy();

    // Initial inverted frame maps tab A onto tab B without width jump.
    const initial = parseTransform(pill.style.transform);
    expect(initial).not.toBeNull();
    expect(initial.tx).toBeCloseTo(-108, 1);
    expect(initial.sx).toBeCloseTo(100 / 160, 2);

    // Sample frames through flight to verify velocity stretch, cross-axis squash, and overshoot.
    let maxStretchRatio = 1;
    let minSy = 1;
    let maxTx = -Infinity;

    for (let frame = 0; frame < 60; frame += 1) {
      stepFrames(1, 16);
      const parsed = parseTransform(pill.style.transform);
      if (!parsed) break;
      if (parsed.sy < minSy) minSy = parsed.sy;
      if (parsed.tx > maxTx) maxTx = parsed.tx;
      if (parsed.sx > maxStretchRatio) maxStretchRatio = parsed.sx;
    }

    // Mid-flight should visibly stretch along X, squash along Y, and overshoot past target (tx > 0).
    expect(maxStretchRatio).toBeGreaterThan(1.08);
    expect(minSy).toBeLessThan(0.95);
    expect(maxTx).toBeGreaterThan(2);

    // Let spring settle fully and verify inline transform is cleared.
    stepFrames(120, 16);
    expect(pill.style.transform).toBe('');
    expect(rafQueue.size).toBe(0);
  });

  it('handles rapid repeated clicks without glitching or leaving a stuck transform', () => {
    const tabs = [
      { id: 'one', label: 'One' },
      { id: 'two', label: 'Two' },
      { id: 'three', label: 'Three' },
    ];
    const { container } = render(<SegmentedHarness layoutId="test-rapid-clicks" tabs={tabs} />);
    installRectMocks(container, {
      one: { left: 4, width: 110, height: 36 },
      two: { left: 120, width: 110, height: 36 },
      three: { left: 236, width: 110, height: 36 },
    });

    fireEvent.click(screen.getByTestId('tab-two'));
    stepFrames(3, 16); // mid-flight
    fireEvent.click(screen.getByTestId('tab-three'));
    stepFrames(2, 16); // mid-flight redirect
    fireEvent.click(screen.getByTestId('tab-one'));
    stepFrames(1, 16);
    fireEvent.click(screen.getByTestId('tab-three'));

    const pill = container.querySelector('[data-liquid-glass-pill]');
    expect(pill.style.transform).not.toBe('');

    stepFrames(160, 16);
    expect(pill.style.transform).toBe('');
    expect(rafQueue.size).toBe(0);
  });

  it('respects prefers-reduced-motion by skipping rAF and transform animation', () => {
    mockMatchMedia(true);
    const tabs = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ];
    const { container } = render(<SegmentedHarness layoutId="test-reduced-motion" tabs={tabs} />);
    installRectMocks(container, {
      a: { left: 4, width: 100, height: 36 },
      b: { left: 112, width: 100, height: 36 },
    });

    fireEvent.click(screen.getByTestId('tab-b'));
    const pill = container.querySelector('[data-liquid-glass-pill]');
    expect(pill.style.transform).toBe('');
    expect(rafQueue.size).toBe(0);
  });

  it('renders inline SVG SDF displacement filter in Chromium and regenerates on ResizeObserver', () => {
    setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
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
    class MockResizeObserver {
      constructor(cb) {
        roCallback = cb;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    let mockWidth = 140;
    let mockHeight = 36;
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
          if (prop === 'borderTopLeftRadius') return '12px';
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    });

    try {
      const { container } = render(
        <div className="neu-inset">
          <button type="button" className="relative">
            <SlidingGlassPill layoutId="test-chromium-refract" />
          </button>
        </div>
      );

      const pill = container.querySelector('[data-liquid-glass-pill]');
      const filter = pill.querySelector('svg defs filter');
      const feImage = filter?.querySelector('feImage');
      const feDisplacement = filter?.querySelector('feDisplacementMap');

      expect(filter).toBeTruthy();
      expect(filter.id).toMatch(/^liquid-glass-/);
      expect(filter.id).not.toContain(':');
      expect(filter.getAttribute('filterUnits')).toBe('userSpaceOnUse');
      expect(filter.getAttribute('width')).toBe('140');
      expect(filter.getAttribute('height')).toBe('36');
      expect(filter.getAttribute('color-interpolation-filters')).toBe('sRGB');
      expect(feImage.getAttribute('href')).toBe('data:image/png;base64,140x36');
      expect(feImage.getAttribute('width')).toBe('140');
      expect(feImage.getAttribute('height')).toBe('36');
      expect(feDisplacement.getAttribute('scale')).toBe('14');
      expect(feDisplacement.getAttribute('xChannelSelector')).toBe('R');
      expect(feDisplacement.getAttribute('yChannelSelector')).toBe('G');
      expect(pill.className).toContain('z-20');
      expect(pill.style.backdropFilter).toBe(
        `url(#${filter.id}) saturate(175%) brightness(1.04) contrast(1.02)`
      );

      // Verify SDF displacement map pixel channels: neutral center axis, subtle interior zoom-out, and inverted bevel normals.
      const img = capturedImages[0];
      expect(img).toBeTruthy();
      const pixelAt = (px, py) => {
        const i = (py * img.width + px) * 4;
        return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
      };
      expect(Math.abs(pixelAt(70, 18)[0] - 128)).toBeLessThanOrEqual(1);
      expect(Math.abs(pixelAt(70, 18)[1] - 128)).toBeLessThanOrEqual(1);
      expect(pixelAt(45, 18)[0]).toBeLessThan(115); // interior left zooms out slightly (samples outward)
      expect(pixelAt(95, 18)[0]).toBeGreaterThan(140); // interior right zooms out slightly (samples outward)
      expect(pixelAt(139, 18)[0]).toBeGreaterThan(220); // right edge curves inward (inverted bevel)
      expect(pixelAt(0, 18)[0]).toBeLessThan(35); // left edge curves inward (inverted bevel)
      expect(pixelAt(70, 0)[1]).toBeLessThan(90); // top edge curves inward (softened vertical weight)
      expect(pixelAt(70, 35)[1]).toBeGreaterThan(165); // bottom edge curves inward (softened vertical weight)

      // Trigger resize and confirm displacement map and filter bounds regenerate for new dimensions.
      mockWidth = 200;
      act(() => {
        roCallback?.();
      });
      expect(feImage.getAttribute('href')).toBe('data:image/png;base64,200x36');
      expect(filter.getAttribute('width')).toBe('200');
      expect(feImage.getAttribute('width')).toBe('200');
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
    [
      'Firefox iOS (FxiOS)',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15',
    ],
  ])('uses blur fallback without SVG in %s', (_browser, ua) => {
    setUserAgent(ua);
    const { container } = render(
      <div className="neu-inset">
        <button type="button" className="relative">
          <SlidingGlassPill layoutId="test-fallback" />
        </button>
      </div>
    );

    const pill = container.querySelector('[data-liquid-glass-pill]');
    expect(pill.querySelector('svg')).toBeNull();
    expect(pill.style.backdropFilter).toBe('saturate(165%) brightness(1.04) contrast(1.03)');
  });

  it('drags the pill across tabs with lift/follow and snaps to the nearest tab on release', () => {
    const tabs = [
      { id: 'one', label: 'One' },
      { id: 'two', label: 'Two' },
      { id: 'three', label: 'Three' },
    ];
    const { container } = render(<SegmentedHarness layoutId="test-drag-switch" tabs={tabs} />);
    installRectMocks(container, {
      one: { left: 4, width: 110, height: 36 },
      two: { left: 120, width: 110, height: 36 },
      three: { left: 236, width: 110, height: 36 },
    });

    const tabOne = screen.getByTestId('tab-one');
    const tabThree = screen.getByTestId('tab-three');
    expect(tabOne.querySelector('[data-liquid-glass-pill]')).toBeTruthy();

    // Press and drag horizontally across tab Two onto tab Three.
    fireEvent.pointerDown(tabOne, { button: 0, pointerId: 1, clientX: 50, clientY: 20 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 290, clientY: 20 });
    stepFrames(15, 16);

    const draggingPill = tabOne.querySelector('[data-liquid-glass-pill]');
    expect(draggingPill.dataset.dragging).toBe('true');
    const midDrag = parseTransform(draggingPill.style.transform);
    expect(midDrag).not.toBeNull();
    expect(midDrag.tx).toBeGreaterThan(100);
    expect(midDrag.sx).toBeGreaterThan(1.03); // glass lifts up while dragging

    // Release over tab Three -> switches active tab and settles cleanly.
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 290, clientY: 20 });
    const landedPill = tabThree.querySelector('[data-liquid-glass-pill]');
    expect(landedPill).toBeTruthy();

    stepFrames(160, 16);
    expect(landedPill.style.transform).toBe('');
    expect(rafQueue.size).toBe(0);
  });

  it('springs back smoothly to the same tab when dragged short of another option', () => {
    const tabs = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ];
    const { container } = render(<SegmentedHarness layoutId="test-drag-snapback" tabs={tabs} />);
    installRectMocks(container, {
      a: { left: 4, width: 140, height: 36 },
      b: { left: 152, width: 140, height: 36 },
    });

    const tabA = screen.getByTestId('tab-a');
    fireEvent.pointerDown(tabA, { button: 0, pointerId: 2, clientX: 60, clientY: 20 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 85, clientY: 20 });
    stepFrames(8, 16);

    const pill = tabA.querySelector('[data-liquid-glass-pill]');
    expect(pill.dataset.dragging).toBe('true');

    fireEvent.pointerUp(window, { pointerId: 2, clientX: 85, clientY: 20 });
    expect(tabA.querySelector('[data-liquid-glass-pill]')).toBeTruthy();

    stepFrames(160, 16);
    expect(pill.style.transform).toBe('');
    expect(pill.dataset.dragging).toBeUndefined();
    expect(rafQueue.size).toBe(0);
  });

  it('supports dragging across anchor link tracks such as the mobile bottom nav', () => {
    function LinkTrackHarness() {
      const [activeId, setActiveId] = useState('care');
      const items = [
        { id: 'care', label: 'Care', href: '#care' },
        { id: 'home', label: 'Home', href: '#home' },
        { id: 'chat', label: 'Chat', href: '#chat' },
      ];
      return (
        <nav data-testid="track" className="mc-bottom-nav">
          <span aria-hidden="true" data-liquid-glass-chrome="dock" />
          {items.map((item) => {
            const active = activeId === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                data-testid={`tab-${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  setActiveId(item.id);
                }}
                className="relative rounded-full"
              >
                {active && <SlidingGlassPill layoutId="test-link-track" radiusClass="rounded-full" />}
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>
      );
    }

    const { container } = render(<LinkTrackHarness />);
    installRectMocks(container, {
      care: { left: 4, width: 90, height: 48 },
      home: { left: 98, width: 90, height: 48 },
      chat: { left: 192, width: 90, height: 48 },
    });

    const careTab = screen.getByTestId('tab-care');
    const chatTab = screen.getByTestId('tab-chat');
    expect(careTab.querySelector('[data-liquid-glass-pill]')).toBeTruthy();

    fireEvent.pointerDown(careTab, { button: 0, pointerId: 3, clientX: 40, clientY: 24 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 235, clientY: 24 });
    stepFrames(15, 16);

    const draggingPill = careTab.querySelector('[data-liquid-glass-pill]');
    expect(draggingPill.dataset.dragging).toBe('true');

    fireEvent.pointerUp(window, { pointerId: 3, clientX: 235, clientY: 24 });
    expect(chatTab.querySelector('[data-liquid-glass-pill]')).toBeTruthy();

    stepFrames(160, 16);
    expect(chatTab.querySelector('[data-liquid-glass-pill]').style.transform).toBe('');
    expect(rafQueue.size).toBe(0);
  });
});
