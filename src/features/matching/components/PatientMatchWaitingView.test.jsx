import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import PatientMatchWaitingView from './PatientMatchWaitingView';
import PatientMatchPanel from './PatientMatchPanel';
import { PatientMatchProvider, usePatientMatch } from '../contexts/PatientMatchContext';

const getActiveMatchRequestMock = vi.hoisted(() => vi.fn());
const cancelMatchRequestMock = vi.hoisted(() => vi.fn());

vi.mock('../services/matchingService', () => ({
  getActiveMatchRequest: getActiveMatchRequestMock,
  cancelMatchRequest: cancelMatchRequestMock,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: vi.fn(() => {
      const ch = {
        on: vi.fn(() => ch),
        subscribe: vi.fn(() => ch),
      };
      return ch;
    }),
    removeChannel: vi.fn(),
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        })),
      })),
    })),
  },
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'pat-1', role: 'patient' } }),
}));

vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key, vars) => {
      if (key === 'patient.autoMatch.timeRangeTo') return 'to';
      return vars ? `${key}:${JSON.stringify(vars)}` : key;
    },
    isTagalog: false,
    translateService: (s) => s,
  }),
}));

function setViewportDesktop(isDesktop) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes('min-width: 1024px') ? isDesktop : !isDesktop,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

const sampleSearchingMatch = {
  id: 'mr-10',
  service: 'Nursing Care',
  duration_minutes: 60,
  visit_date: '2026-11-28',
  visit_time: '09:00:00',
  approximate_area: 'Cupang',
  status: 'searching',
  dispatch_round: 1,
  radius_expanded_count: 0,
  created_at: '2026-11-28T06:00:00.000Z',
};

describe('PatientMatchWaitingView & FloatingRadarLauncher', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.classList.remove('modal-open');
  });

  afterEach(() => {
    cleanup();
    document.body.classList.remove('modal-open');
  });

  it('renders a non-modal compact 356px floating card on desktop (>= 1024px) without scroll lock and closes on Escape', () => {
    setViewportDesktop(true);
    const onKeepInBackground = vi.fn();

    render(
      <PatientMatchWaitingView
        isOpen={true}
        match={sampleSearchingMatch}
        elapsedNowMs={Date.parse('2026-11-28T06:00:42.000Z')}
        onKeepInBackground={onKeepInBackground}
        onSetConfirmingCancel={vi.fn()}
      />
    );

    const card = screen.getByTestId('auto-match-waiting');
    expect(card.tagName).toBe('ASIDE');
    expect(card.className).toContain('w-[356px]');
    expect(card.className).toContain('mc-neu-sheet');
    expect(document.body.classList.contains('modal-open')).toBe(false);
    expect(screen.getByTestId('auto-match-scan-bar')).toHaveAttribute('data-status', 'searching');
    expect(screen.getByTestId('auto-match-elapsed')).toHaveTextContent('0:42');
    // Status uses real match_requests telemetry rather than fabricated "X of 6" counts
    expect(screen.getByTestId('auto-match-status')).toHaveTextContent(
      'patient.autoMatch.statusCheckingArea:{"area":"Cupang"}'
    );
    expect(screen.getByTestId('auto-match-status').textContent).not.toContain(
      'radarNotifiedCount'
    );
    expect(screen.getByTestId('auto-match-summary')).toHaveTextContent('Nursing Care');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onKeepInBackground).toHaveBeenCalledTimes(1);
  });

  it('renders a bottom drawer Radix Dialog at z-overlay with body scroll lock on mobile (< 1024px)', () => {
    setViewportDesktop(false);

    render(
      <PatientMatchWaitingView
        isOpen={true}
        match={sampleSearchingMatch}
        elapsedNowMs={Date.parse('2026-11-28T06:00:24.000Z')}
        onKeepInBackground={vi.fn()}
        onSetConfirmingCancel={vi.fn()}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body.classList.contains('modal-open')).toBe(true);
    expect(screen.getByTestId('auto-match-scan-bar')).toHaveAttribute('data-status', 'searching');
    expect(screen.getByTestId('auto-match-elapsed')).toHaveTextContent('0:24');
  });

  it('prevents dismissal while cancellation is pending', () => {
    setViewportDesktop(true);
    const onKeepInBackground = vi.fn();

    render(
      <PatientMatchWaitingView
        isOpen={true}
        match={sampleSearchingMatch}
        cancelling={true}
        confirmingCancel={true}
        onKeepInBackground={onKeepInBackground}
        onSetConfirmingCancel={vi.fn()}
        onConfirmCancel={vi.fn()}
      />
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onKeepInBackground).not.toHaveBeenCalled();
    expect(screen.getByTestId('auto-match-cancel-confirm')).toBeDisabled();
  });

  it('keeps the compact floating pill mounted across patient route navigation at the app-shell level', async () => {
    setViewportDesktop(true);
    getActiveMatchRequestMock.mockResolvedValue(sampleSearchingMatch);

    render(
      <MemoryRouter initialEntries={['/patient/dashboard']}>
        <PatientMatchProvider>
          <nav>
            <Link to="/patient/requests">Requests</Link>
          </nav>
          <Routes>
            <Route path="/patient/dashboard" element={<div>Dashboard</div>} />
            <Route path="/patient/requests" element={<div>Requests Page</div>} />
          </Routes>
          <PatientMatchPanel />
        </PatientMatchProvider>
      </MemoryRouter>
    );

    const bgPill = await screen.findByTestId('auto-match-bg-pill');
    expect(bgPill).toBeInTheDocument();
    expect(bgPill.textContent).toContain('patient.autoMatch.compactSearchingPill');
    expect(bgPill.textContent).not.toContain('"count"');

    fireEvent.click(screen.getByText('Requests'));
    expect(screen.getByText('Requests Page')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-bg-pill')).toBeInTheDocument();

    // Clicking the compact searching pill opens the live dispatch view
    fireEvent.click(screen.getByTestId('auto-match-bg-pill').querySelector('button'));
    expect(await screen.findByTestId('auto-match-waiting')).toBeInTheDocument();
  });

  it('shows the compact idle floating radar button when no search is active and opens the match form on click', async () => {
    setViewportDesktop(true);
    getActiveMatchRequestMock.mockResolvedValue(null);

    function FormProbe() {
      const ctx = usePatientMatch();
      return <div data-testid="form-open-state">{ctx.isFormOpen ? 'open' : 'closed'}</div>;
    }

    render(
      <MemoryRouter initialEntries={['/patient/dashboard']}>
        <PatientMatchProvider>
          <FormProbe />
          <PatientMatchPanel />
        </PatientMatchProvider>
      </MemoryRouter>
    );

    const idleBtnRegion = await screen.findByTestId('radar-floating-btn');
    expect(screen.getByTestId('form-open-state')).toHaveTextContent('closed');
    fireEvent.click(idleBtnRegion.querySelector('button'));
    await waitFor(() => {
      expect(screen.getByTestId('form-open-state')).toHaveTextContent('open');
    });
  });

  it('shows the idle Find Caregiver button only on dashboard and find provider pages', async () => {
    setViewportDesktop(true);
    getActiveMatchRequestMock.mockResolvedValue(null);

    render(
      <MemoryRouter initialEntries={['/patient/dashboard']}>
        <PatientMatchProvider>
          <nav>
            <Link to="/patient/providers">Providers</Link>
            <Link to="/patient/messages">Messages</Link>
            <Link to="/patient/requests">Requests</Link>
          </nav>
          <Routes>
            <Route path="/patient/dashboard" element={<div>Dashboard</div>} />
            <Route path="/patient/providers" element={<div>Providers Page</div>} />
            <Route path="/patient/messages" element={<div>Messages Page</div>} />
            <Route path="/patient/requests" element={<div>Requests Page</div>} />
          </Routes>
          <PatientMatchPanel />
        </PatientMatchProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('radar-floating-btn')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Providers'));
    expect(screen.getByTestId('radar-floating-btn')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Messages'));
    expect(screen.queryByTestId('radar-floating-btn')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Requests'));
    expect(screen.queryByTestId('radar-floating-btn')).not.toBeInTheDocument();
  });

  it('renders matched state with caregiver name, verified badge, and explicit View my requests CTA', () => {
    setViewportDesktop(true);
    const onViewMyRequests = vi.fn();

    render(
      <PatientMatchWaitingView
        isOpen={true}
        match={{ ...sampleSearchingMatch, status: 'matched', matched_provider_id: 'prov-1' }}
        matchedProviderName="Maria Reyes, RN"
        matchedProviderVerified={true}
        onViewMyRequests={onViewMyRequests}
        onKeepInBackground={vi.fn()}
      />
    );

    expect(screen.getByText('patient.autoMatch.matchedHeading')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-matched-caregiver')).toHaveTextContent('Maria Reyes, RN');
    expect(screen.getByTestId('auto-match-verified-badge')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('auto-match-view-requests'));
    expect(onViewMyRequests).toHaveBeenCalledTimes(1);
  });

  it('renders expired and cancelled states with 1-tap Try another time and Browse providers recovery actions', () => {
    setViewportDesktop(true);
    const onTryAnotherTime = vi.fn();
    const onBrowseProviders = vi.fn();

    render(
      <PatientMatchWaitingView
        isOpen={true}
        match={{ ...sampleSearchingMatch, status: 'expired' }}
        onTryAnotherTime={onTryAnotherTime}
        onBrowseProviders={onBrowseProviders}
        onKeepInBackground={vi.fn()}
      />
    );

    expect(screen.getByText('patient.autoMatch.expiredHeading')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-browse-providers')).toHaveTextContent(
      'patient.autoMatch.browseManuallyBtn'
    );
    fireEvent.click(screen.getByTestId('auto-match-try-another'));
    expect(onTryAnotherTime).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('auto-match-browse-providers'));
    expect(onBrowseProviders).toHaveBeenCalledTimes(1);
  });

  it('supports 2-step inline cancel confirmation with abort and confirm callbacks', () => {
    setViewportDesktop(true);
    const onSetConfirmingCancel = vi.fn();
    const onConfirmCancel = vi.fn();

    const { rerender } = render(
      <PatientMatchWaitingView
        isOpen={true}
        match={sampleSearchingMatch}
        confirmingCancel={false}
        onSetConfirmingCancel={onSetConfirmingCancel}
        onConfirmCancel={onConfirmCancel}
      />
    );

    fireEvent.click(screen.getByTestId('auto-match-cancel'));
    expect(onSetConfirmingCancel).toHaveBeenCalledWith(true);

    rerender(
      <PatientMatchWaitingView
        isOpen={true}
        match={sampleSearchingMatch}
        confirmingCancel={true}
        onSetConfirmingCancel={onSetConfirmingCancel}
        onConfirmCancel={onConfirmCancel}
      />
    );

    fireEvent.click(screen.getByTestId('auto-match-cancel-abort'));
    expect(onSetConfirmingCancel).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByTestId('auto-match-cancel-confirm'));
    expect(onConfirmCancel).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly without infinite skeleton when matched provider lookup returns empty, and renders avatar_url when present', () => {
    setViewportDesktop(true);
    const { rerender } = render(
      <PatientMatchWaitingView
        isOpen={true}
        match={{ ...sampleSearchingMatch, status: 'matched', matched_provider_id: 'prov-1' }}
        matchedProviderName=""
        matchedProviderAvatarUrl=""
        matchedProviderLoaded={true}
        onKeepInBackground={vi.fn()}
      />
    );

    expect(screen.queryByTestId('auto-match-provider-skeleton')).not.toBeInTheDocument();
    expect(screen.getByTestId('auto-match-matched-caregiver')).toHaveTextContent(
      'patient.autoMatch.matchedCaregiverLabel'
    );

    rerender(
      <PatientMatchWaitingView
        isOpen={true}
        match={{ ...sampleSearchingMatch, status: 'matched', matched_provider_id: 'prov-1' }}
        matchedProviderName="Maria Reyes, RN"
        matchedProviderAvatarUrl="https://example.com/maria.jpg"
        matchedProviderLoaded={true}
        onKeepInBackground={vi.fn()}
      />
    );
    expect(screen.getByTestId('auto-match-provider-avatar')).toHaveAttribute(
      'src',
      'https://example.com/maria.jpg'
    );
  });

  it('preserves Matched pill when minimizing matched view and preserves draft on Try another time', async () => {
    setViewportDesktop(true);
    getActiveMatchRequestMock.mockResolvedValue(null);

    let capturedCtx = null;
    function ContextHarness() {
      const ctx = usePatientMatch();
      capturedCtx = ctx;
      return (
        <div data-testid="ctx-draft">
          {ctx.lastRequestDraft ? JSON.stringify(ctx.lastRequestDraft) : 'none'}
        </div>
      );
    }

    render(
      <MemoryRouter initialEntries={['/patient/dashboard']}>
        <PatientMatchProvider>
          <ContextHarness />
          <PatientMatchPanel />
        </PatientMatchProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(capturedCtx).not.toBeNull());

    // Start a matched search with a draft -> minimize -> "Matched · View" pill stays reachable
    const launcherRegion = await screen.findByTestId('radar-floating-btn');
    fireEvent.click(launcherRegion.querySelector('button'));
    await waitFor(() => expect(capturedCtx.isFormOpen).toBe(true));

    act(() => {
      capturedCtx.startWatchingMatch(
        {
          ...sampleSearchingMatch,
          status: 'matched',
          matched_provider_id: 'prov-1',
          matched_request_id: 'req-42',
        },
        { open: true, draft: { service: 'Nursing Care', notes: 'Gate 2', preferredMode: 'now' } }
      );
    });

    expect(await screen.findByTestId('auto-match-waiting')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });

    const matchedPill = await screen.findByTestId('radar-floating-btn');
    expect(matchedPill).toHaveTextContent('patient.autoMatch.compactMatchedPill');

    // Trigger Try another time -> draft switches preferredMode to 'later' while keeping service & notes
    act(() => {
      capturedCtx.handleTryAnotherTime();
    });
    await waitFor(() => {
      expect(screen.getByTestId('ctx-draft')).toHaveTextContent(
        '{"service":"Nursing Care","notes":"Gate 2","preferredMode":"later"}'
      );
    });
  });
});
