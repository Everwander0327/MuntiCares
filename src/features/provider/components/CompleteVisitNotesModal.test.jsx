import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({
  fetchConsentGrant: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  medicalHistoryMaybeSingle: vi.fn(),
  visitNotesInsert: vi.fn(),
  requestsUpdate: vi.fn(),
  storageUpload: vi.fn(),
  user: { id: 'provider-1', role: 'provider', full_name: 'Dr. Maria Santos' },
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: mocks.user }),
}));

vi.mock('../lib/consent', () => ({
  fetchConsentGrant: (...args) => mocks.fetchConsentGrant(...args),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: (...args) => mocks.toastSuccess(...args),
    error: (...args) => mocks.toastError(...args),
  },
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: vi.fn(() => ({
        upload: (...args) => mocks.storageUpload(...args),
      })),
    },
    from: vi.fn((table) => {
      if (table === 'medical_histories') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(() => mocks.medicalHistoryMaybeSingle()),
            })),
          })),
        };
      }
      if (table === 'visit_notes') {
        return {
          insert: (...args) => {
            const resultPromise = mocks.visitNotesInsert(...args);
            return {
              select: vi.fn(() => ({
                single: vi.fn(() => resultPromise),
              })),
              then: (onFulfilled, onRejected) => resultPromise.then(onFulfilled, onRejected),
            };
          },
        };
      }
      if (table === 'requests') {
        return {
          update: (payload) => {
            const eqCalls = [];
            const chain = {
              eq: (col, val) => {
                eqCalls.push([col, val]);
                return chain;
              },
              select: (cols) => mocks.requestsUpdate(payload, eqCalls, cols),
            };
            return chain;
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  },
}));

import CompleteVisitNotesModal from './CompleteVisitNotesModal';

const baseVisit = {
  id: 'visit-1',
  patientId: 'patient-1',
  patientName: 'Juan Dela Cruz',
  patientAvatar: '',
  service: 'Wound Dressing',
  rawDate: '2026-12-01',
  timeLabel: '10:00 AM - 11:00 AM',
  status: 'Arrived',
};

function renderModal(props = {}) {
  return render(
    <LanguageProvider>
      <CompleteVisitNotesModal
        isOpen
        onClose={vi.fn()}
        onCompleted={vi.fn()}
        visit={baseVisit}
        {...props}
      />
    </LanguageProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  if (typeof window?.localStorage?.clear === 'function') {
    window.localStorage.clear();
  }
  mocks.fetchConsentGrant.mockResolvedValue({
    is_enabled: true,
    permissions: { medical_history: true, documents: true, visit_notes: true },
  });
  mocks.medicalHistoryMaybeSingle.mockResolvedValue({
    data: [{ allergies: 'Penicillin', chronic_conditions: 'Hypertension' }],
    error: null,
  });
  mocks.visitNotesInsert.mockResolvedValue({
    data: { id: 'note-1' },
    error: null,
  });
  mocks.requestsUpdate.mockResolvedValue({
    data: [{ id: 'visit-1' }],
    error: null,
  });
  mocks.storageUpload.mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  document.body.className = '';
});

describe('CompleteVisitNotesModal', () => {
  it('renders zero SVG icons and no close/X button inside the dialog', async () => {
    renderModal();

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(screen.getByLabelText(/Clinical Assessment/i)).toBeInTheDocument();
    });

    expect(dialog.querySelectorAll('svg').length).toBe(0);
    expect(screen.queryByRole('button', { name: /^Close$/i })).not.toBeInTheDocument();
    expect(screen.queryByText('×')).not.toBeInTheDocument();
  });

  it('pre-selects the booked service (including custom services) and renders consented medical context', async () => {
    renderModal({
      visit: { ...baseVisit, service: 'Post-Op Suture Removal' },
    });

    const serviceToggle = await screen.findByRole('button', { name: 'Post-Op Suture Removal' });
    expect(serviceToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Penicillin')).toBeInTheDocument();
    expect(screen.getByText('Hypertension')).toBeInTheDocument();
  });

  it('requires clinical assessment notes before submitting when consent is granted', async () => {
    const onCompleted = vi.fn();
    renderModal({ onCompleted });

    const submitBtn = await screen.findByRole('button', { name: /Save Note & Complete Visit/i });
    fireEvent.click(submitBtn);

    const textarea = screen.getByLabelText(/Clinical Assessment/i);
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Enter clinical assessment notes/i)).toBeInTheDocument();
    expect(mocks.visitNotesInsert).not.toHaveBeenCalled();
    expect(mocks.requestsUpdate).not.toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('saves visit_notes first, then updates requests status to Completed, then notifies callbacks', async () => {
    const callOrder = [];
    mocks.visitNotesInsert.mockImplementation(async (rows) => {
      callOrder.push(['insert', rows]);
      return { data: { id: 'note-42' }, error: null };
    });
    mocks.requestsUpdate.mockImplementation(async (payload, eqCalls) => {
      callOrder.push(['update', payload, eqCalls]);
      return { data: [{ id: 'visit-1' }], error: null };
    });

    const onCompleted = vi.fn();
    const onClose = vi.fn();
    renderModal({ onCompleted, onClose });

    const bpInput = await screen.findByLabelText(/^BP\b/i);
    const tempInput = screen.getByLabelText(/Temp/i);
    const painInput = screen.getByLabelText(/Pain/i);
    const textarea = screen.getByLabelText(/Clinical Assessment/i);

    fireEvent.change(bpInput, { target: { value: '120/80' } });
    fireEvent.change(tempInput, { target: { value: '36.6' } });
    fireEvent.change(painInput, { target: { value: '2' } });
    fireEvent.change(textarea, { target: { value: 'Dressing changed cleanly; wound healing well.' } });

    fireEvent.click(screen.getByRole('button', { name: /Save Note & Complete Visit/i }));

    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledWith('visit-1');
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    expect(callOrder[0][0]).toBe('insert');
    expect(callOrder[0][1][0]).toMatchObject({
      patient_id: 'patient-1',
      provider_id: 'provider-1',
      vitals_bp: '120/80',
      vitals_temp: '36.6',
      pain_scale: 2,
      services_rendered: 'Wound Dressing',
      notes: 'Dressing changed cleanly; wound healing well.',
    });
    expect(callOrder[1]).toEqual([
      'update',
      { status: 'Completed' },
      [
        ['id', 'visit-1'],
        ['status', 'Arrived'],
      ],
    ]);
  });

  it('leaves visit untouched when canceled', async () => {
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    renderModal({ onClose, onCompleted });

    const cancelBtn = await screen.findByRole('button', { name: /^Cancel$/i });
    fireEvent.click(cancelBtn);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCompleted).not.toHaveBeenCalled();
    expect(mocks.visitNotesInsert).not.toHaveBeenCalled();
    expect(mocks.requestsUpdate).not.toHaveBeenCalled();
  });

  it('retries completion without inserting a duplicate note when requests update fails after note save', async () => {
    mocks.requestsUpdate
      .mockResolvedValueOnce({ data: null, error: { message: 'Temporary network error' } })
      .mockResolvedValueOnce({ data: [{ id: 'visit-1' }], error: null });

    const onCompleted = vi.fn();
    const onClose = vi.fn();
    renderModal({ onCompleted, onClose });

    const textarea = await screen.findByLabelText(/Clinical Assessment/i);
    fireEvent.change(textarea, { target: { value: 'Vitals stable after procedure.' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Note & Complete Visit/i }));

    const retryBtn = await screen.findByRole('button', { name: /Retry Completion/i });
    expect(screen.getByText(/Your clinical note was saved/i)).toBeInTheDocument();
    expect(mocks.visitNotesInsert).toHaveBeenCalledTimes(1);
    expect(onCompleted).not.toHaveBeenCalled();

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledWith('visit-1');
    });
    expect(mocks.visitNotesInsert).toHaveBeenCalledTimes(1);
    expect(mocks.requestsUpdate).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('reports status-changed error and does not complete when concurrent status guard matches zero rows', async () => {
    mocks.requestsUpdate.mockResolvedValueOnce({ data: [], error: null });

    const onCompleted = vi.fn();
    renderModal({ onCompleted });

    const textarea = await screen.findByLabelText(/Clinical Assessment/i);
    fireEvent.change(textarea, { target: { value: 'Session documented.' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Note & Complete Visit/i }));

    expect(await screen.findByText(/status was changed elsewhere/i)).toBeInTheDocument();
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('allows completing without a note when patient revoked visit_notes consent', async () => {
    mocks.fetchConsentGrant.mockResolvedValue({
      is_enabled: true,
      permissions: { medical_history: false, documents: false, visit_notes: false },
    });

    const onCompleted = vi.fn();
    const onClose = vi.fn();
    renderModal({ onCompleted, onClose });

    const fallbackBtn = await screen.findByRole('button', { name: /Complete Visit Without Note/i });
    expect(screen.queryByLabelText(/Clinical Assessment/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Clinical notes sharing is turned off/i)).toBeInTheDocument();

    fireEvent.click(fallbackBtn);

    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledWith('visit-1');
    });
    expect(mocks.visitNotesInsert).not.toHaveBeenCalled();
    expect(mocks.requestsUpdate).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a retryable access error rather than revoked consent when fetchConsentGrant fails', async () => {
    mocks.fetchConsentGrant
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        is_enabled: true,
        permissions: { medical_history: false, documents: false, visit_notes: true },
      });

    renderModal();

    const retryLoadBtn = await screen.findByRole('button', { name: /Try Again/i });
    expect(screen.getByText(/Could not verify patient access/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Complete Visit Without Note/i })).not.toBeInTheDocument();

    fireEvent.click(retryLoadBtn);

    expect(await screen.findByLabelText(/Clinical Assessment/i)).toBeInTheDocument();
  });

  it('rejects attachments larger than 2 MB and supports plain-text removal for valid files', async () => {
    renderModal();

    await screen.findByLabelText(/Clinical Assessment/i);
    const fileInput = document.getElementById('complete-visit-attachment');
    expect(fileInput).toBeTruthy();

    const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 10)], 'huge.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(mocks.toastError).toHaveBeenCalledWith('File must be smaller than 2 MB.');

    const validFile = new File(['ok'], 'wound-check.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    expect(screen.getByText('wound-check.png')).toBeInTheDocument();
    const removeBtn = screen.getByRole('button', { name: /^Remove$/i });
    fireEvent.click(removeBtn);
    expect(screen.queryByText('wound-check.png')).not.toBeInTheDocument();
  });

  it('resets state cleanly when closed and reopened for a different visit', async () => {
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    const { rerender } = render(
      <LanguageProvider>
        <CompleteVisitNotesModal
          isOpen
          onClose={onClose}
          onCompleted={onCompleted}
          visit={baseVisit}
        />
      </LanguageProvider>
    );

    const textarea = await screen.findByLabelText(/Clinical Assessment/i);
    fireEvent.change(textarea, { target: { value: 'Notes for Patient A' } });
    expect(textarea).toHaveValue('Notes for Patient A');

    rerender(
      <LanguageProvider>
        <CompleteVisitNotesModal
          isOpen={false}
          onClose={onClose}
          onCompleted={onCompleted}
          visit={null}
        />
      </LanguageProvider>
    );

    const secondVisit = {
      ...baseVisit,
      id: 'visit-2',
      patientId: 'patient-2',
      patientName: 'Elena Reyes',
      service: 'Physical Therapy',
    };

    rerender(
      <LanguageProvider>
        <CompleteVisitNotesModal
          isOpen
          onClose={onClose}
          onCompleted={onCompleted}
          visit={secondVisit}
        />
      </LanguageProvider>
    );

    const freshTextarea = await screen.findByLabelText(/Clinical Assessment/i);
    expect(freshTextarea).toHaveValue('');
    const dialog = screen.getByRole('dialog');
    const ptToggle = within(dialog).getByRole('button', { name: 'Physical Therapy' });
    expect(ptToggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('ignores stale consent/history responses when switching visits mid-flight', async () => {
    let resolveVisitA;
    const visitAConsent = new Promise((resolve) => {
      resolveVisitA = resolve;
    });

    mocks.fetchConsentGrant
      .mockImplementationOnce(() => visitAConsent)
      .mockResolvedValueOnce({
        is_enabled: true,
        permissions: { medical_history: true, documents: false, visit_notes: true },
      });

    mocks.medicalHistoryMaybeSingle.mockResolvedValueOnce({
      data: [{ allergies: 'Sulfa drugs', chronic_conditions: 'Asthma' }],
      error: null,
    });

    const { rerender } = render(
      <LanguageProvider>
        <CompleteVisitNotesModal
          isOpen
          onClose={vi.fn()}
          onCompleted={vi.fn()}
          visit={baseVisit}
        />
      </LanguageProvider>
    );

    const visitB = {
      ...baseVisit,
      id: 'visit-b',
      patientId: 'patient-b',
      patientName: 'Elena Reyes',
      service: 'Nursing Care',
    };

    rerender(
      <LanguageProvider>
        <CompleteVisitNotesModal
          isOpen
          onClose={vi.fn()}
          onCompleted={vi.fn()}
          visit={visitB}
        />
      </LanguageProvider>
    );

    expect(await screen.findByText('Sulfa drugs')).toBeInTheDocument();

    // Now resolve Visit A's stale request with revoked consent — must NOT overwrite Visit B!
    resolveVisitA({
      is_enabled: false,
      permissions: { medical_history: false, documents: false, visit_notes: false },
    });

    await waitFor(() => {
      expect(screen.getByText('Sulfa drugs')).toBeInTheDocument();
      expect(screen.getByLabelText(/Clinical Assessment/i)).toBeInTheDocument();
    });
  });

  it('shows access error instead of hanging indefinitely if visit.patientId is missing', async () => {
    renderModal({
      visit: { ...baseVisit, patientId: '' },
    });

    expect(await screen.findByText(/Could not verify patient access/i)).toBeInTheDocument();
  });

  it('shows an explicit error rather than "None reported" when medical_histories fetch fails', async () => {
    mocks.medicalHistoryMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'Temporary database error' },
    });

    renderModal();

    expect(await screen.findByText(/Could not load medical history/i)).toBeInTheDocument();
    expect(screen.queryByText(/^None reported$/i)).not.toBeInTheDocument();
  });

  it('exposes file upload as a keyboard-focusable button and renders Remove with >=44px touch target', async () => {
    renderModal();

    const chooseBtn = await screen.findByRole('button', { name: /Choose File/i });
    expect(chooseBtn.tagName).toBe('BUTTON');

    const fileInput = document.getElementById('complete-visit-attachment');
    const validFile = new File(['ok'], 'checkup.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    const removeBtn = screen.getByRole('button', { name: /^Remove$/i });
    expect(removeBtn.className).toContain('min-h-[2.75rem]');
  });

  it('shows note-saved recovery copy (not saveFailed) if requests update throws after note insert', async () => {
    mocks.requestsUpdate.mockRejectedValueOnce(new Error('Socket reset'));

    renderModal();

    const textarea = await screen.findByLabelText(/Clinical Assessment/i);
    fireEvent.change(textarea, { target: { value: 'Wound cleaned and redressed.' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Note & Complete Visit/i }));

    expect(await screen.findByText(/Your clinical note was saved/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry Completion/i })).toBeInTheDocument();
  });

  it('validates pain_scale range (0-10) before submitting under noValidate', async () => {
    renderModal();

    const painInput = await screen.findByLabelText(/Pain/i);
    const textarea = screen.getByLabelText(/Clinical Assessment/i);
    fireEvent.change(painInput, { target: { value: '15' } });
    fireEvent.change(textarea, { target: { value: 'Patient reported pain.' } });

    fireEvent.click(screen.getByRole('button', { name: /Save Note & Complete Visit/i }));

    expect(painInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Pain score must be a whole number from 0 to 10/i)).toBeInTheDocument();
    expect(mocks.visitNotesInsert).not.toHaveBeenCalled();
    expect(mocks.requestsUpdate).not.toHaveBeenCalled();
  });
});
