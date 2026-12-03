import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AutoMatchModal from './AutoMatchModal';

const navigateMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => {
  const fn = vi.fn();
  fn.error = vi.fn();
  fn.success = vi.fn();
  return fn;
});

const matchingState = vi.hoisted(() => {
  let realtimeHandler = null;
  const getMatchableServices = vi.fn();
  const createMatchRequest = vi.fn();
  const cancelMatchRequest = vi.fn();
  const getActiveMatchRequest = vi.fn();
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
  const from = vi.fn((table) => {
    if (table === 'users') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { full_name: 'Nurse Maria', avatar_url: 'https://example.com/maria.jpg' },
              error: null,
            })),
          })),
        })),
      };
    }
    if (table === 'providers') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({ data: { professional_id_status: 'verified' }, error: null })),
          })),
        })),
      };
    }
    return {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        })),
      })),
    };
  });
  return {
    getRealtimeHandler: () => realtimeHandler,
    getMatchableServices,
    createMatchRequest,
    cancelMatchRequest,
    getActiveMatchRequest,
    channel,
    removeChannel,
    from,
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => navigateMock };
});
vi.mock('react-hot-toast', () => ({ default: toastMock }));
vi.mock('../services/matchingService', () => ({
  getMatchableServices: matchingState.getMatchableServices,
  createMatchRequest: matchingState.createMatchRequest,
  cancelMatchRequest: matchingState.cancelMatchRequest,
  getActiveMatchRequest: matchingState.getActiveMatchRequest,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: matchingState.channel,
    removeChannel: matchingState.removeChannel,
    from: matchingState.from,
  },
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'pat-1', role: 'patient' } }),
}));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
    isTagalog: false,
    translateService: (s) => s,
  }),
}));

const confirmedPin = {
  lat: 14.4195,
  lng: 121.0419,
  address: '12 Acacia Ave, Ayala Alabang',
  confirmed: true,
};

describe('AutoMatchModal (2-Step Care Request Sheet)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    matchingState.getActiveMatchRequest.mockResolvedValue(null);
    matchingState.getMatchableServices.mockResolvedValue([
      { service: 'Nursing Care', duration_minutes: 60, provider_count: 2 },
      { service: 'Stroke Rehab', duration_minutes: 30, provider_count: 4 },
    ]);
  });

  afterEach(() => {
    cleanup();
  });

  it('loads matchable services into the 2x2 grid, groups Schedule Later slots by AM/PM, progresses through 2 steps, shows live radar & status, and requires manual click on match', async () => {
    matchingState.createMatchRequest.mockResolvedValue({
      id: 'mr-1',
      status: 'searching',
      dispatched: 1,
      radius_multiplier: 1,
      dispatch_round: 1,
      approximate_area: 'Ayala Alabang',
      created_at: new Date(Date.now() - 12_000).toISOString(),
    });

    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <AutoMatchModal
          isOpen={true}
          onClose={onClose}
          patientHome={confirmedPin}
          visitDestination={confirmedPin}
          onOpenDestinationModal={vi.fn()}
          onActiveSearchChange={vi.fn()}
        />
      </MemoryRouter>
    );

    // Step 1: 2x2 service grid loads real services with provider counts
    expect(screen.getByTestId('auto-match-step-1')).toBeInTheDocument();
    const serviceGrid = await screen.findByTestId('auto-match-service-grid');
    expect(within(serviceGrid).getByText('Nursing Care')).toBeInTheDocument();
    expect(within(serviceGrid).getByText('Stroke Rehab')).toBeInTheDocument();

    // Switch to Schedule Later -> AM/PM slot period tabs appear
    fireEvent.click(screen.getByTestId('auto-match-mode-later'));
    const datesListbox = screen.getByRole('listbox', { name: 'patient.providers.appointmentDatesAria' });
    const dateChips = within(datesListbox).getAllByRole('option');
    fireEvent.click(dateChips[1]);

    expect(screen.getByTestId('auto-match-slot-period-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-period-morning')).toHaveAttribute('aria-selected', 'true');

    // Pick 9:00 AM slot in Morning tab and continue to Step 2
    const slot9am = await screen.findByRole('button', { name: /9:00 – 10:00 AM/i });
    fireEvent.click(slot9am);
    fireEvent.click(screen.getByTestId('auto-match-continue'));

    // Step 2: Location & consent + Step 1 recap
    expect(await screen.findByTestId('auto-match-step-2')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('patient.autoMatch.consentText'));
    fireEvent.click(screen.getByTestId('auto-match-submit'));

    await waitFor(() => {
      expect(matchingState.createMatchRequest).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('auto-match-waiting')).toBeInTheDocument();
    });

    // Unified Live Dispatch card with modern radar + recessed 3-step stepper + elapsed clock
    expect(screen.getByTestId('neighborhood-radar')).toHaveAttribute('data-status', 'searching');
    expect(screen.getByTestId('auto-match-barangay-card')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-milestones').querySelectorAll('li')).toHaveLength(3);
    const statusRegion = screen.getByTestId('auto-match-status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveTextContent('patient.autoMatch.statusCheckingArea:{"area":"Ayala Alabang"}');
    expect(screen.getByTestId('auto-match-elapsed').textContent).toMatch(/0:1[2-9]/);

    // Keep looking in background closes waiting view without cancelling
    fireEvent.click(screen.getByTestId('auto-match-keep-background'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(matchingState.cancelMatchRequest).not.toHaveBeenCalled();

    // Realtime reports radius expansion
    await act(async () => {
      matchingState.getRealtimeHandler()({
        new: {
          id: 'mr-1',
          service: 'Nursing Care',
          duration_minutes: 60,
          visit_date: '2030-01-15',
          visit_time: '09:00:00',
          approximate_area: 'Ayala Alabang',
          status: 'searching',
          radius_multiplier: 1.5,
          radius_expanded_count: 1,
          dispatch_round: 2,
          created_at: new Date(Date.now() - 25_000).toISOString(),
        },
      });
    });
    expect(statusRegion).toHaveTextContent('patient.autoMatch.statusWideningRound:{"round":2,"area":"Ayala Alabang"}');

    // Realtime reports matched -> displays matched caregiver name + verified badge without auto-redirect
    await act(async () => {
      matchingState.getRealtimeHandler()({
        new: {
          id: 'mr-1',
          service: 'Nursing Care',
          duration_minutes: 60,
          visit_date: '2030-01-15',
          visit_time: '09:00:00',
          approximate_area: 'Ayala Alabang',
          status: 'matched',
          matched_provider_id: 'prov-1',
          matched_request_id: 'req-1',
        },
      });
    });
    expect(await screen.findByText('patient.autoMatch.matchedHeading')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('auto-match-matched-caregiver')).toHaveTextContent('Nurse Maria');
      expect(screen.getByTestId('auto-match-provider-avatar')).toHaveAttribute(
        'src',
        'https://example.com/maria.jpg'
      );
      expect(screen.getByTestId('auto-match-verified-badge')).toBeInTheDocument();
    });
    expect(navigateMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('auto-match-view-requests'));
    expect(navigateMock).toHaveBeenCalledWith('/patient/requests?highlight=req-1');
  });

  it('uses 2-step inline cancel confirmation mid-flight and rejects Sunday custom date input', async () => {
    matchingState.getActiveMatchRequest.mockResolvedValue({
      id: 'mr-2',
      service: 'Nursing Care',
      duration_minutes: 60,
      visit_date: '2030-01-15',
      visit_time: '10:00:00',
      approximate_area: 'Alabang',
      status: 'searching',
      radius_expanded_count: 0,
      dispatch_round: 1,
      created_at: new Date().toISOString(),
    });
    matchingState.cancelMatchRequest.mockResolvedValue({ ok: true, id: 'mr-2', status: 'cancelled' });

    render(
      <MemoryRouter>
        <AutoMatchModal
          isOpen={true}
          onClose={vi.fn()}
          patientHome={confirmedPin}
          visitDestination={confirmedPin}
          onOpenDestinationModal={vi.fn()}
          onActiveSearchChange={vi.fn()}
        />
      </MemoryRouter>
    );

    const cancelBtn = await screen.findByTestId('auto-match-cancel');
    fireEvent.click(cancelBtn);
    expect(matchingState.cancelMatchRequest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('auto-match-cancel-abort'));
    expect(screen.queryByTestId('auto-match-cancel-confirm-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('auto-match-cancel'));
    fireEvent.click(screen.getByTestId('auto-match-cancel-confirm'));

    await waitFor(() => {
      expect(matchingState.cancelMatchRequest).toHaveBeenCalledWith('mr-2');
      expect(screen.getByText('patient.autoMatch.cancelledHeading')).toBeInTheDocument();
    });

    // Switch back to form via Try another time -> test Sunday rejection
    fireEvent.click(screen.getByTestId('auto-match-try-another'));
    fireEvent.click(await screen.findByText('patient.providers.otherDateBtn'));
    const dateInput = screen.getByLabelText('patient.providers.customDateLabel');
    fireEvent.change(dateInput, { target: { value: '2030-01-20' } }); // Sunday
    expect(screen.getByRole('alert')).toHaveTextContent('patient.providers.closedOnSundaysError');
  });

  it('validates consent inline and separates service fetch error from empty state', async () => {
    matchingState.getMatchableServices.mockRejectedValueOnce(new Error('Network down'));

    render(
      <MemoryRouter>
        <AutoMatchModal
          isOpen={true}
          onClose={vi.fn()}
          patientHome={confirmedPin}
          visitDestination={confirmedPin}
          onOpenDestinationModal={vi.fn()}
          onActiveSearchChange={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(await screen.findByText('patient.autoMatch.loadServicesError')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-continue')).toBeDisabled();

    // Retry returns empty list -> shows empty state
    matchingState.getMatchableServices.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByText('patient.autoMatch.retryServicesBtn'));
    expect(await screen.findByText('patient.autoMatch.noServicesAvailable')).toBeInTheDocument();
  });

  it('shows truthful Next Opening copy after 5:00 PM and focuses inline errors for unpinned and unconsented submissions on Step 2', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Wednesday 6:15 PM local time (past 5:00 PM closing)
    vi.setSystemTime(new Date(2030, 0, 16, 18, 15, 0));

    try {
      const { rerender } = render(
        <MemoryRouter>
          <AutoMatchModal
            isOpen={true}
            onClose={vi.fn()}
            patientHome={null}
            visitDestination={null}
            onOpenDestinationModal={vi.fn()}
            onActiveSearchChange={vi.fn()}
          />
        </MemoryRouter>
      );

      await screen.findByTestId('auto-match-service-grid');

      // Tab switches from Care Now to Next Opening and explains after-hours status
      expect(screen.getByTestId('auto-match-mode-now')).toHaveTextContent(
        'patient.autoMatch.careNextOpeningTab'
      );
      expect(screen.getByTestId('auto-match-after-hours-note')).toHaveTextContent(
        'patient.autoMatch.afterHoursBanner'
      );

      // Service tile uses localized duration/online key (no hardcoded English)
      expect(screen.getByTestId('auto-match-service-Nursing Care')).toHaveTextContent(
        'patient.autoMatch.serviceTileDurationOnline:{"mins":60,"count":2}'
      );

      // Advance to Step 2
      fireEvent.click(screen.getByTestId('auto-match-continue'));
      expect(await screen.findByTestId('auto-match-step-2')).toBeInTheDocument();

      // Submit without confirmed pin -> inline error + focuses Pin location button
      fireEvent.click(screen.getByTestId('auto-match-submit'));
      expect(screen.getByTestId('auto-match-location-error')).toHaveTextContent(
        'patient.providers.pinBeforeBookingError'
      );
      expect(document.activeElement).toBe(screen.getByTestId('auto-match-change-location'));

      // Provide confirmed pin, submit without consent -> inline error + focuses checkbox with aria-invalid
      rerender(
        <MemoryRouter>
          <AutoMatchModal
            isOpen={true}
            onClose={vi.fn()}
            patientHome={confirmedPin}
            visitDestination={confirmedPin}
            onOpenDestinationModal={vi.fn()}
            onActiveSearchChange={vi.fn()}
          />
        </MemoryRouter>
      );

      // 90-day RA 10173 consent scope is rendered
      const consentScope = screen.getByTestId('auto-match-consent-scope');
      expect(consentScope).toHaveTextContent('patient.autoMatch.consentScopeNote');

      // Expanding optional notes renders a properly labeled textarea
      fireEvent.click(screen.getByText(/\+ patient\.autoMatch\.addNoteLabel/));
      expect(screen.getByLabelText('patient.autoMatch.notesInputLabel')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('auto-match-submit'));
      const consentError = screen.getByTestId('auto-match-consent-error');
      expect(consentError).toHaveTextContent('patient.providers.consentRequiredError');
      const consentCheckbox = screen.getByRole('checkbox');
      expect(consentCheckbox).toHaveAttribute('aria-invalid', 'true');
      expect(consentCheckbox.getAttribute('aria-describedby')).toContain(consentScope.id);
      expect(consentCheckbox.getAttribute('aria-describedby')).toContain(consentError.id);
      expect(document.activeElement).toBe(consentCheckbox);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores service, notes, and Schedule Later mode from initialDraft (Try another time)', async () => {
    render(
      <MemoryRouter>
        <AutoMatchModal
          isOpen={true}
          onClose={vi.fn()}
          patientHome={confirmedPin}
          visitDestination={confirmedPin}
          initialDraft={{
            service: 'Stroke Rehab',
            notes: 'Ring the side gate bell',
            preferredMode: 'later',
          }}
          onOpenDestinationModal={vi.fn()}
          onActiveSearchChange={vi.fn()}
        />
      </MemoryRouter>
    );

    await screen.findByTestId('auto-match-service-grid');
    expect(screen.getByTestId('auto-match-mode-later')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('auto-match-service-Stroke Rehab')).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // Pick a future date chip to guarantee slots exist, then advance to Step 2 and check restored notes
    const datesListbox = screen.getByRole('listbox', { name: 'patient.providers.appointmentDatesAria' });
    fireEvent.click(within(datesListbox).getAllByRole('option')[1]);
    fireEvent.click(screen.getByTestId('auto-match-continue'));

    expect(await screen.findByTestId('auto-match-step-2')).toBeInTheDocument();
    expect(screen.getByLabelText('patient.autoMatch.notesInputLabel')).toHaveValue(
      'Ring the side gate bell'
    );
  });
});
