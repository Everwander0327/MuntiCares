import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProviderMatchOfferOverlay from './ProviderMatchOfferOverlay';

const navigateMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => {
  const fn = vi.fn();
  fn.error = vi.fn();
  fn.success = vi.fn();
  return fn;
});

const supabaseState = vi.hoisted(() => {
  let realtimeHandler = null;
  const pendingOffers = { data: [], error: null };
  const rpc = vi.fn();
  const removeChannel = vi.fn();
  const channel = vi.fn(() => {
    const ch = {
      on: vi.fn((_event, _filter, cb) => {
        realtimeHandler = cb;
        return ch;
      }),
      subscribe: vi.fn(() => ch),
    };
    return ch;
  });
  const from = vi.fn(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: vi.fn(() => ({
          gt: vi.fn(() => ({
            order: vi.fn(async () => pendingOffers),
          })),
        })),
      })),
    })),
  }));
  return {
    getRealtimeHandler: () => realtimeHandler,
    pendingOffers,
    rpc,
    from,
    channel,
    removeChannel,
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});
vi.mock('react-hot-toast', () => ({ default: toastMock }));
vi.mock('@/lib/audio', () => ({ playToastSound: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: supabaseState.rpc,
    from: supabaseState.from,
    channel: supabaseState.channel,
    removeChannel: supabaseState.removeChannel,
  },
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'prov-1', role: 'provider' } }),
}));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key, vars) => {
      if (key === 'provider.matching.timeRangeTo') return 'to';
      return vars ? `${key}:${JSON.stringify(vars)}` : key;
    },
    isTagalog: false,
    translateService: (s) => s,
  }),
}));

const liveOffer = () => ({
  id: 'offer-1',
  match_request_id: 'mr-1',
  provider_id: 'prov-1',
  status: 'pending',
  service: 'Nursing Care',
  duration_minutes: 60,
  visit_date: '2030-01-15',
  visit_time: '10:00:00',
  approximate_area: 'Ayala Alabang',
  distance_km: 1.4,
  score: 0.88,
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 55_000).toISOString(),
});

describe('ProviderMatchOfferOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseState.pendingOffers.data = [];
  });

  afterEach(() => {
    cleanup();
  });

  it('displays live offer via Realtime with privacy-safe fields, guards double-tap accept, and navigates on accept', async () => {
    let resolveAccept;
    supabaseState.rpc.mockImplementation(
      () => new Promise((resolve) => { resolveAccept = resolve; })
    );

    render(
      <MemoryRouter>
        <ProviderMatchOfferOverlay />
      </MemoryRouter>
    );

    await waitFor(() => expect(supabaseState.channel).toHaveBeenCalledWith('provider-match-offers-prov-1'));

    const offer = liveOffer();
    act(() => {
      supabaseState.getRealtimeHandler()({ eventType: 'INSERT', new: offer });
    });

    expect(await screen.findByTestId('match-offer-overlay')).toBeInTheDocument();
    expect(screen.getByText('Nursing Care')).toBeInTheDocument();
    expect(screen.getByTestId('match-offer-details')).toHaveTextContent(
      'provider.matching.whereDistanceAway:{"area":"Ayala Alabang","km":"1.4"}'
    );
    expect(screen.getByTestId('match-offer-countdown')).toBeInTheDocument();

    const acceptBtn = screen.getByTestId('match-offer-accept');
    expect(acceptBtn.className).toContain('h-14');
    expect(acceptBtn).toHaveTextContent('provider.matching.acceptVisitBtn');
    // Double-tap accept -> only one RPC call sent
    fireEvent.click(acceptBtn);
    fireEvent.click(acceptBtn);

    expect(supabaseState.rpc).toHaveBeenCalledTimes(1);
    expect(supabaseState.rpc).toHaveBeenCalledWith('accept_match_offer', { p_offer_id: 'offer-1' });

    await act(async () => {
      resolveAccept({ data: { ok: true, request_id: 'req-99' }, error: null });
    });

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith('/provider/requests');
      expect(screen.queryByTestId('match-offer-overlay')).not.toBeInTheDocument();
    });
  });

  it('calls decline_match_offer on Decline and dismisses on Realtime lost update', async () => {
    supabaseState.pendingOffers.data = [liveOffer()];
    supabaseState.rpc.mockResolvedValue({ data: { ok: true, status: 'declined' }, error: null });

    render(
      <MemoryRouter>
        <ProviderMatchOfferOverlay />
      </MemoryRouter>
    );

    expect(await screen.findByTestId('match-offer-overlay')).toBeInTheDocument();

    // Simulate another provider accepting first -> Realtime status='lost' removes overlay
    act(() => {
      supabaseState.getRealtimeHandler()({
        eventType: 'UPDATE',
        new: { ...liveOffer(), status: 'lost' },
      });
    });
    await waitFor(() => {
      expect(screen.queryByTestId('match-offer-overlay')).not.toBeInTheDocument();
    });

    // New offer arrives -> provider clicks Decline
    const offer2 = { ...liveOffer(), id: 'offer-2' };
    act(() => {
      supabaseState.getRealtimeHandler()({ eventType: 'INSERT', new: offer2 });
    });
    expect(await screen.findByTestId('match-offer-overlay')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('match-offer-decline'));
    await waitFor(() => {
      expect(supabaseState.rpc).toHaveBeenCalledWith('decline_match_offer', { p_offer_id: 'offer-2' });
      expect(screen.queryByTestId('match-offer-overlay')).not.toBeInTheDocument();
    });
  });

  it('uses z-overlay, locks body scroll on mobile, focuses heading safely instead of Accept, blocks Escape, announces via aria-live, shows queue count, auto-offline rule, and supports Peek schedule', async () => {
    const first = { ...liveOffer(), id: 'offer-q1', distance_km: 0.0, expires_at: new Date(Date.now() + 12_000).toISOString() };
    const second = { ...liveOffer(), id: 'offer-q2', distance_km: 2.3, expires_at: new Date(Date.now() + 50_000).toISOString() };
    supabaseState.pendingOffers.data = [first, second];

    render(
      <MemoryRouter>
        <ProviderMatchOfferOverlay />
      </MemoryRouter>
    );

    const overlay = await screen.findByTestId('match-offer-overlay');
    expect(overlay.className).toContain('z-overlay');
    expect(overlay.className).not.toContain('z-[75]');
    expect(document.body.classList.contains('modal-open')).toBe(true);
    const describedById = overlay.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById)?.textContent).toContain('provider.matching.offerSrDescription');

    // Initial focus lands safely on the dialog heading — NEVER on the committing Accept button
    const heading = screen.getByTestId('match-offer-heading');
    const acceptBtn = screen.getByTestId('match-offer-accept');
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.activeElement).not.toBe(acceptBtn);

    // Auto-offline rule note is surfaced upfront in the offer footer
    expect(screen.getByTestId('match-offer-auto-offline-note')).toHaveTextContent(
      'provider.matching.autoOfflineRuleNote'
    );

    // Escape is a no-op: neither accepts nor dismisses
    fireEvent.keyDown(overlay, { key: 'Escape' });
    expect(screen.getByTestId('match-offer-overlay')).toBeInTheDocument();
    expect(supabaseState.rpc).not.toHaveBeenCalled();

    // Queue badge shows Offer 1 of 2
    expect(screen.getByTestId('match-offer-queue-badge')).toHaveTextContent('"current":1,"total":2');

    // Assertive live region announced arrival
    const liveRegion = screen.getByTestId('match-offer-live-region');
    expect(liveRegion).toHaveAttribute('aria-live', 'assertive');
    expect(liveRegion.textContent).toContain('provider.matching.offerArrivalAnnouncement');

    // Progress bar uses scaleX transform (not width) with theme-aware destructive color at <= 15s
    const bar = screen.getByTestId('match-offer-progress');
    expect(bar.className).toContain('bg-match-destructive');
    expect(bar.className).toContain('mc-countdown-bar-fill');
    expect(bar.style.transform).toMatch(/^scaleX\(/);

    // Peek schedule collapses the offer to a live-countdown pill and releases scroll lock
    fireEvent.click(screen.getByTestId('match-offer-peek-schedule'));
    const peekPill = await screen.findByTestId('match-offer-peek-pill');
    expect(peekPill).toBeInTheDocument();
    expect(screen.getByTestId('match-offer-peek-countdown')).toBeInTheDocument();
    expect(document.body.classList.contains('modal-open')).toBe(false);

    // Clicking the pill restores the full offer card
    fireEvent.click(peekPill.querySelector('button'));
    expect(await screen.findByTestId('match-offer-overlay')).toBeInTheDocument();
  });

  it('omits full-screen dimming backdrop and body scroll lock on desktop viewports so providers can read their schedule', async () => {
    const prevMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query.includes('min-width: 1024px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      supabaseState.pendingOffers.data = [liveOffer()];
      render(
        <MemoryRouter>
          <ProviderMatchOfferOverlay />
        </MemoryRouter>
      );

      expect(await screen.findByTestId('match-offer-overlay')).toBeInTheDocument();
      expect(screen.queryByTestId('match-offer-backdrop')).not.toBeInTheDocument();
      expect(document.body.classList.contains('modal-open')).toBe(false);
    } finally {
      window.matchMedia = prevMatchMedia;
    }
  });

  it('uses same-barangay wording when distance_km < 0.5, computes scaleX from real expires_at after refresh, and preserves error mapping', async () => {
    const now = Date.now();
    const closeOffer = {
      ...liveOffer(),
      id: 'offer-near',
      approximate_area: 'Cupang',
      distance_km: 0.0,
      created_at: new Date(now - 30_000).toISOString(),
      expires_at: new Date(now + 30_000).toISOString(),
    };
    supabaseState.pendingOffers.data = [closeOffer];
    supabaseState.rpc.mockResolvedValue({ data: { ok: false, error: 'slot_conflict' }, error: null });

    render(
      <MemoryRouter>
        <ProviderMatchOfferOverlay />
      </MemoryRouter>
    );

    const details = await screen.findByTestId('match-offer-details');
    expect(details).toHaveTextContent('provider.matching.whereSameBarangay:{"area":"Cupang"}');
    expect(details.textContent).not.toContain('0.0');
    expect(screen.getByTestId('match-offer-address-note')).toHaveTextContent(
      'provider.matching.fullAddressAfterAcceptNote'
    );

    // Remaining ratio reflects half-elapsed 60s window (~0.5, not hardcoded 1.0)
    const bar = screen.getByTestId('match-offer-progress');
    const ratioMatch = bar.style.transform.match(/^scaleX\(([0-9.]+)\)$/);
    expect(ratioMatch).not.toBeNull();
    const ratio = Number(ratioMatch[1]);
    expect(ratio).toBeGreaterThan(0.35);
    expect(ratio).toBeLessThan(0.65);

    // Error mapping toast fires on slot_conflict
    fireEvent.click(screen.getByTestId('match-offer-accept'));
    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('provider.matching.offerSlotConflictToast');
    });
  });
});
