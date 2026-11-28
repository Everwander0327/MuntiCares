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
            maybeSingle: vi.fn(async () => ({ data: { full_name: 'Nurse Maria' }, error: null })),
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

describe('AutoMatchModal', () => {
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

  it('loads matchable services, submits create_match_request, shows live aria-live status/privacy/elapsed time, and requires manual click on match', async () => {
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

    // Loads exact matchable services from RPC and opens neumorphic dropdown
    const serviceTrigger = await screen.findByTestId('auto-match-service-trigger');
    expect(serviceTrigger).toHaveTextContent('Nursing Care');
    fireEvent.click(serviceTrigger);
    expect(await screen.findByText('Stroke Rehab')).toBeInTheDocument();
    fireEvent.click(serviceTrigger);

    // Pick a future Mon-Sat date chip (2nd chip is guaranteed future full day)
    const datesListbox = screen.getByRole('listbox', { name: 'patient.providers.appointmentDatesAria' });
    const dateChips = within(datesListbox).getAllByRole('option');
    fireEvent.click(dateChips[1]);

    // Pick a time slot & check consent
    const slot9am = await screen.findByRole('button', { name: /9:00 – 10:00 AM/i });
    fireEvent.click(slot9am);
    fireEvent.click(screen.getByLabelText('patient.autoMatch.consentText'));

    // Submit -> calls create_match_request and enters waiting state
    fireEvent.click(screen.getByTestId('auto-match-submit'));

    await waitFor(() => {
      expect(matchingState.createMatchRequest).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('auto-match-waiting')).toBeInTheDocument();
    });

    // Polite live status with elapsed time and barangay privacy line
    const statusRegion = screen.getByTestId('auto-match-status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('auto-match-elapsed').textContent).toMatch(/0:1[2-9]/);
    expect(screen.getByText('patient.autoMatch.searchingHeading')).toBeInTheDocument();
    expect(screen.getByTestId('auto-match-privacy-line')).toHaveTextContent('"area":"Ayala Alabang"');

    // Keep searching in background closes modal without cancelling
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
    expect(screen.getByText('patient.autoMatch.wideningHeading')).toBeInTheDocument();

    // Realtime reports matched -> displays matched caregiver name and does NOT auto-redirect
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
      expect(screen.getByText(/Nurse Maria/)).toBeInTheDocument();
    });
    expect(navigateMock).not.toHaveBeenCalled();

    // Clicking View my requests navigates explicitly
    fireEvent.click(screen.getByTestId('auto-match-view-requests'));
    expect(navigateMock).toHaveBeenCalledWith('/patient/requests');
  });

  it('uses 2-step inline cancel confirmation mid-flight and rejects Sunday date input', async () => {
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

    // Step 1: clicking Cancel search reveals inline confirmation without calling RPC yet
    const cancelBtn = await screen.findByTestId('auto-match-cancel');
    fireEvent.click(cancelBtn);
    expect(matchingState.cancelMatchRequest).not.toHaveBeenCalled();
    expect(screen.getByTestId('auto-match-cancel-confirm-panel')).toBeInTheDocument();

    // Step 2: confirming cancels the search
    fireEvent.click(screen.getByTestId('auto-match-cancel-confirm'));

    await waitFor(() => {
      expect(matchingState.cancelMatchRequest).toHaveBeenCalledWith('mr-2');
      expect(screen.getByText('patient.autoMatch.cancelledHeading')).toBeInTheDocument();
    });

    // Return to form and verify inline Sunday custom date validation (aria-invalid + aria-describedby)
    fireEvent.click(screen.getByText('patient.autoMatch.tryAnotherTimeBtn'));
    fireEvent.click(await screen.findByText('patient.providers.moreDatesBtn'));
    const customDate = document.getElementById('auto-match-custom-date');
    fireEvent.change(customDate, { target: { value: '2030-01-20' } }); // Sunday
    expect(customDate).toHaveAttribute('aria-invalid', 'true');
    expect(customDate).toHaveAttribute('aria-describedby', 'auto-match-date-error');
    expect(screen.getByTestId('auto-match-date-error')).toHaveTextContent('patient.providers.sundayDateError');
  });

  it('pre-selects earliest open slot in 2-col nowrap grid, gates submit until ready, validates inline, and separates service fetch error from empty state', async () => {
    matchingState.getMatchableServices
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce([
        { service: 'Nursing Care', duration_minutes: 60, provider_count: 2 },
      ]);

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

    // Distinct error state with retry button (not empty state)
    expect(await screen.findByTestId('auto-match-services-error')).toBeInTheDocument();
    expect(screen.queryByTestId('auto-match-services-empty')).not.toBeInTheDocument();
    expect(screen.getByTestId('auto-match-submit')).toBeDisabled();

    // Retry recovers services
    fireEvent.click(screen.getByTestId('auto-match-services-retry'));
    expect(await screen.findByTestId('auto-match-service-trigger')).toHaveTextContent('Nursing Care');

    // Pick a guaranteed future Mon-Sat date so morning slots exist
    const datesListbox = screen.getByRole('listbox', { name: 'patient.providers.appointmentDatesAria' });
    fireEvent.click(within(datesListbox).getAllByRole('option')[1]);

    // 2-col slot grid with whitespace-nowrap and earliest open slot pre-selected (aria-pressed="true")
    const slotGrid = await screen.findByTestId('auto-match-slot-grid');
    expect(slotGrid.className).toContain('grid-cols-2');
    expect(slotGrid.className).not.toContain('sm:grid-cols-3');
    const slotButtons = within(slotGrid).getAllByRole('button');
    expect(slotButtons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(slotButtons[0].className).toContain('whitespace-nowrap');

    // CTA label differentiated from title, disabled until consent is checked
    const submitBtn = screen.getByTestId('auto-match-submit');
    expect(submitBtn).toHaveTextContent('patient.autoMatch.requestCaregiverBtn');
    expect(submitBtn).toBeDisabled();

    // Check then uncheck consent -> inline error with aria-invalid + aria-describedby
    const consentBox = screen.getByLabelText('patient.autoMatch.consentText');
    fireEvent.click(consentBox);
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(consentBox);
    expect(submitBtn).toBeDisabled();
    expect(consentBox).toHaveAttribute('aria-invalid', 'true');
    expect(consentBox).toHaveAttribute('aria-describedby', 'auto-match-consent-error auto-match-consent-scope');
    expect(screen.getByTestId('auto-match-consent-error')).toHaveTextContent('patient.providers.consentRequiredError');
    expect(screen.getByTestId('auto-match-consent-scope')).toHaveTextContent('patient.autoMatch.consentScopeNote');
    expect(screen.getByTestId('auto-match-emergency-reminder')).toHaveTextContent('patient.autoMatch.emergencyReminder');
  });
});
