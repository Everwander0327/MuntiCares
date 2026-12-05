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

describe('AutoMatchModal (Option 2 Smart-Default Express Sheet)', () => {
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

  it('pre-fills smart defaults in 3 hairline rows, supports push-in Care & When subviews, submits into compact live dispatch, and requires manual click on match', async () => {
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

    // Main Express Sheet renders 3 summary rows with pre-filled Nursing Care default
    expect(screen.getByTestId('auto-match-express-main')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('auto-match-row-care')).toHaveTextContent('Nursing Care');
    });

    // Open Care subview -> shows all matchable services with localized online count -> selecting returns to main
    fireEvent.click(screen.getByTestId('auto-match-row-care'));
    const serviceList = await screen.findByTestId('auto-match-service-grid');
    expect(within(serviceList).getByText('Nursing Care')).toBeInTheDocument();
    expect(within(serviceList).getByText('Stroke Rehab')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('auto-match-service-Nursing Care'));
    expect(await screen.findByTestId('auto-match-express-main')).toBeInTheDocument();

    // Open When subview -> switch to Schedule Later -> AM/PM tabs appear
    fireEvent.click(screen.getByTestId('auto-match-row-when'));
    fireEvent.click(screen.getByTestId('auto-match-mode-later'));
    const datesListbox = screen.getByRole('listbox', { name: 'patient.providers.appointmentDatesAria' });
    const dateChips = within(datesListbox).getAllByRole('option');
    fireEvent.click(dateChips[1]);

    expect(screen.getByTestId('auto-match-slot-period-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-period-morning')).toHaveAttribute('aria-selected', 'true');

    // Pick 9:00 AM slot and return to Express Sheet
    const slot9am = await screen.findByRole('button', { name: /9:00 – 10:00 AM/i });
    fireEvent.click(slot9am);
    fireEvent.click(screen.getByTestId('auto-match-subview-done'));

    // Back on main express view -> check consent + submit
    expect(await screen.findByTestId('auto-match-express-main')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/patient\.autoMatch\.consentText/));
    fireEvent.click(screen.getByTestId('auto-match-submit'));

    await waitFor(() => {
      expect(matchingState.createMatchRequest).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('auto-match-waiting')).toBeInTheDocument();
    });

    // Compact Live Dispatch card with scanning bar + honest status + elapsed clock
    expect(screen.getByTestId('auto-match-scan-bar')).toHaveAttribute('data-status', 'searching');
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

    // Realtime reports matched -> displays matched caregiver name + avatar + verified badge without auto-redirect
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

  it('uses 2-step inline cancel confirmation mid-flight and rejects Sunday custom date input on Try another time', async () => {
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

    // Switch back via Try another time -> opens When subview in Schedule Later -> rejects Sunday
    fireEvent.click(screen.getByTestId('auto-match-try-another'));
    expect(await screen.findByTestId('auto-match-subview-when')).toBeInTheDocument();
    fireEvent.click(await screen.findByText('patient.providers.otherDateBtn'));
    const dateInput = screen.getByLabelText('patient.providers.customDateLabel');
    fireEvent.change(dateInput, { target: { value: '2030-01-20' } }); // Sunday
    expect(screen.getByRole('alert')).toHaveTextContent('patient.providers.closedOnSundaysError');
  });

  it('separates service fetch error from empty state and disables submit when unavailable', async () => {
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
    expect(screen.getByTestId('auto-match-submit')).toBeDisabled();

    // Retry returns empty list -> shows empty state
    matchingState.getMatchableServices.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByText('patient.autoMatch.retryServicesBtn'));
    expect(await screen.findByText('patient.autoMatch.noServicesAvailable')).toBeInTheDocument();
  });

  it('shows truthful Next Opening copy after 5:00 PM, renders 90-day consent & 911 notice, and focuses inline errors for unpinned/unconsented submits', async () => {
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

      await waitFor(() => {
        expect(screen.getByTestId('auto-match-row-care')).toHaveTextContent('Nursing Care');
      });

      // When row reflects Next Opening truthfully after 5:00 PM
      expect(screen.getByTestId('auto-match-row-when')).toHaveTextContent(
        'patient.autoMatch.expressNextOpeningSummary'
      );

      // Opening When subview shows Next Opening tab + after-hours explanation
      fireEvent.click(screen.getByTestId('auto-match-row-when'));
      expect(screen.getByTestId('auto-match-mode-now')).toHaveTextContent(
        'patient.autoMatch.careNextOpeningTab'
      );
      expect(screen.getByTestId('auto-match-after-hours-note')).toHaveTextContent(
        'patient.autoMatch.afterHoursBanner'
      );
      fireEvent.click(screen.getByTestId('auto-match-subview-back'));

      // Care subview uses localized duration/online key (no hardcoded English)
      fireEvent.click(screen.getByTestId('auto-match-row-care'));
      expect(screen.getByTestId('auto-match-service-Nursing Care')).toHaveTextContent(
        'patient.autoMatch.serviceTileDurationOnline:{"mins":60,"count":2}'
      );
      fireEvent.click(screen.getByTestId('auto-match-subview-back'));

      // Submit without confirmed pin -> inline error + focuses location row
      fireEvent.click(screen.getByTestId('auto-match-submit'));
      expect(screen.getByTestId('auto-match-location-error')).toHaveTextContent(
        'patient.providers.pinBeforeBookingError'
      );
      expect(document.activeElement).toBe(screen.getByTestId('auto-match-row-location'));

      // Provide confirmed pin, verify RA 10173 90-day scope + 911 non-emergency notice + notes subview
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

      const consentScope = screen.getByTestId('auto-match-consent-scope');
      expect(consentScope).toHaveTextContent('patient.autoMatch.consentScopeNote');
      expect(screen.getByTestId('auto-match-emergency-note')).toHaveTextContent(
        'patient.autoMatch.emergencyReminder'
      );

      // Location subview renders labeled notes textarea and Change Pin trigger
      fireEvent.click(screen.getByTestId('auto-match-row-location'));
      expect(screen.getByLabelText('patient.autoMatch.notesInputLabel')).toBeInTheDocument();
      expect(screen.getByTestId('auto-match-change-location')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('auto-match-subview-done'));

      // Submit without consent -> inline error + focuses checkbox with aria-invalid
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

  it('restores service, notes, and opens When subview in Schedule Later mode from initialDraft (Try another time)', async () => {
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

    // Opens directly into When subview in Schedule Later mode
    expect(await screen.findByTestId('auto-match-subview-when')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-mode-later')).toHaveAttribute('aria-selected', 'true');

    // Return to main express view -> Stroke Rehab & restored note indicator are preserved
    fireEvent.click(screen.getByTestId('auto-match-subview-done'));
    await waitFor(() => {
      expect(screen.getByTestId('auto-match-row-care')).toHaveTextContent('Stroke Rehab');
    });
    expect(screen.getByTestId('auto-match-row-location')).toHaveTextContent(
      'patient.autoMatch.expressNoteAdded'
    );

    fireEvent.click(screen.getByTestId('auto-match-row-location'));
    expect(screen.getByLabelText('patient.autoMatch.notesInputLabel')).toHaveValue(
      'Ring the side gate bell'
    );
  });
});
