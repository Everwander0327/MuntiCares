import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { toLocalDateKey } from '@/lib/localDate';

const mocks = vi.hoisted(() => ({
  requestsRows: [],
  requestsUpdateSpy: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  user: { id: 'provider-1', role: 'provider', full_name: 'Dr. Maria Santos' },
}));

vi.mock('@/layouts/DashboardLayout', () => ({
  default: ({ children }) => <div data-testid="layout">{children}</div>,
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user }),
}));

vi.mock('../lib/useProviderVerification', () => ({
  useProviderVerification: () => ({
    loading: false,
    isApproved: true,
    isProfileComplete: true,
    professionalIdStatus: 'verified',
  }),
}));

vi.mock('../components/ProviderVerificationBanner', () => ({
  default: () => null,
}));

vi.mock('../components/PatientRecordModal', () => ({
  default: ({ isOpen, patientName }) =>
    isOpen ? <div data-testid="patient-record-modal">{patientName}</div> : null,
}));

vi.mock('../components/CompleteVisitNotesModal', () => ({
  default: ({ isOpen, visit, onClose, onCompleted }) =>
    isOpen && visit ? (
      <div data-testid="complete-visit-notes-modal">
        <span data-testid="modal-visit-id">{visit.id}</span>
        <span data-testid="modal-patient-name">{visit.patientName}</span>
        <span data-testid="modal-service">{visit.service}</span>
        <span data-testid="modal-status">{visit.status}</span>
        <button
          type="button"
          onClick={() => {
            onCompleted?.(visit.id);
            onClose?.();
          }}
        >
          Confirm Mock Complete
        </button>
        <button type="button" onClick={onClose}>
          Cancel Mock
        </button>
      </div>
    ) : null,
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: (...args) => mocks.toastSuccess(...args),
    error: (...args) => mocks.toastError(...args),
  },
}));

vi.mock('@/lib/supabase', () => {
  const makeSelectChain = (table) => {
    const resolveData = () => {
      if (table === 'requests') {
        return Promise.resolve({ data: mocks.requestsRows, error: null });
      }
      if (table === 'patients') {
        return Promise.resolve({
          data: [{ user_id: 'patient-1', address: 'Alabang, Muntinlupa City' }],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    };

    const chain = {
      eq: () => chain,
      in: () => chain,
      neq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => resolveData().then((r) => ({ data: r.data?.[0] || null, error: null })),
      then: (onFulfilled, onRejected) => resolveData().then(onFulfilled, onRejected),
    };
    return chain;
  };

  return {
    supabase: {
      from: vi.fn((table) => ({
        select: () => makeSelectChain(table),
        update: (payload) => {
          mocks.requestsUpdateSpy(table, payload);
          const chain = {
            eq: () => chain,
            in: () => chain,
            select: () => Promise.resolve({ data: [{ id: 'visit-arrived' }], error: null }),
          };
          return chain;
        },
      })),
      channel: vi.fn(() => ({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnThis(),
      })),
      removeChannel: vi.fn(),
    },
  };
});

import ProviderSchedule from './Schedule';
import ProviderRequests from './Requests';
import ProviderPatients from './Patients';

const todayKey = toLocalDateKey(new Date());

const arrivedRequestRow = {
  id: 'visit-arrived',
  patient_id: 'patient-1',
  service: 'Wound Dressing',
  date: todayKey,
  time: '10:00:00',
  duration_minutes: 60,
  notes: 'Check bandage',
  status: 'Arrived',
  created_at: '2026-12-01T00:00:00Z',
  patient: { full_name: 'Juan Dela Cruz', avatar_url: '' },
};

const acceptedRequestRow = {
  id: 'visit-accepted',
  patient_id: 'patient-2',
  service: 'Nursing Care',
  date: todayKey,
  time: '14:00:00',
  duration_minutes: 60,
  notes: '',
  status: 'Accepted',
  created_at: '2026-12-01T00:00:00Z',
  patient: { full_name: 'Elena Reyes', avatar_url: '' },
};

function renderPage(ui) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </LanguageProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requestsRows = [arrivedRequestRow];
});

afterEach(() => {
  cleanup();
});

describe('Pre-completion visit notes gate across provider pages', () => {
  it('Schedule.jsx opens CompleteVisitNotesModal before completion and does not auto-open PatientRecordModal', async () => {
    renderPage(<ProviderSchedule />);

    const completeBtn = await screen.findByRole('button', { name: /Complete Visit/i });
    fireEvent.click(completeBtn);

    expect(screen.getByTestId('complete-visit-notes-modal')).toBeInTheDocument();
    expect(screen.getByTestId('modal-visit-id')).toHaveTextContent('visit-arrived');
    expect(screen.getByTestId('modal-patient-name')).toHaveTextContent('Juan Dela Cruz');
    expect(screen.getByTestId('modal-service')).toHaveTextContent('Wound Dressing');
    expect(screen.getByTestId('modal-status')).toHaveTextContent('Arrived');
    expect(mocks.requestsUpdateSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Mock Complete' }));

    await waitFor(() => {
      expect(screen.queryByTestId('complete-visit-notes-modal')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Complete Visit/i })).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('patient-record-modal')).not.toBeInTheDocument();
    expect(screen.getByText(/^Completed$/i)).toBeInTheDocument();
  });

  it('Requests.jsx opens CompleteVisitNotesModal and leaves visit Arrived when canceled', async () => {
    renderPage(<ProviderRequests />);

    const completeBtn = await screen.findByRole('button', { name: /Complete Visit/i });
    fireEvent.click(completeBtn);

    expect(screen.getByTestId('complete-visit-notes-modal')).toBeInTheDocument();
    expect(screen.getByTestId('modal-visit-id')).toHaveTextContent('visit-arrived');
    expect(mocks.requestsUpdateSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Mock' }));
    expect(screen.queryByTestId('complete-visit-notes-modal')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Complete Visit/i })).toBeInTheDocument();
  });

  it('Patients.jsx opens CompleteVisitNotesModal for Arrived visits without window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage(<ProviderPatients />);

    const completeBtn = await screen.findByRole('button', { name: /^Complete$/i });
    fireEvent.click(completeBtn);

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('complete-visit-notes-modal')).toBeInTheDocument();
    expect(screen.getByTestId('modal-visit-id')).toHaveTextContent('visit-arrived');
    expect(mocks.requestsUpdateSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Mock Complete' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Complete$/i })).not.toBeInTheDocument();
    });

    confirmSpy.mockRestore();
  });

  it('Patients.jsx shows cannotCompleteHere toast and does not open modal for Accepted visits', async () => {
    mocks.requestsRows = [acceptedRequestRow];
    renderPage(<ProviderPatients />);

    const completeBtn = await screen.findByRole('button', { name: /^Complete$/i });
    fireEvent.click(completeBtn);

    expect(mocks.toastError).toHaveBeenCalledWith(
      'This visit is not on the way or arrived, so it cannot be completed here.'
    );
    expect(screen.queryByTestId('complete-visit-notes-modal')).not.toBeInTheDocument();
    expect(mocks.requestsUpdateSpy).not.toHaveBeenCalled();
  });
});
