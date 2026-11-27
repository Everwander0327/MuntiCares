import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import CancelRescheduleModal from './CancelRescheduleModal';

const toastMock = vi.hoisted(() => {
  const fn = vi.fn();
  fn.error = vi.fn();
  fn.success = vi.fn();
  return fn;
});

const supabaseMock = vi.hoisted(() => {
  const rpc = vi.fn();
  const select = vi.fn();
  const updateSelect = vi.fn().mockResolvedValue({ data: [{ id: 'req-1' }], error: null });
  const update = vi.fn(() => ({
    eq: vi.fn(() => ({
      in: vi.fn(() => ({
        select: updateSelect,
      })),
    })),
  }));
  const from = vi.fn(() => ({ select, update }));
  return { rpc, select, update, updateSelect, from };
});

vi.mock('react-hot-toast', () => ({ default: toastMock }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: supabaseMock.rpc,
    from: supabaseMock.from,
  },
}));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key) => key,
    language: 'en',
    isTagalog: false,
    translateService: (s) => s,
  }),
}));

const sampleRequest = {
  id: 'req-1',
  providerId: 'prov-1',
  providerName: 'Nurse Maria',
  service: 'Nursing Care',
  durationMinutes: 60,
  date: '2030-01-15', // Tuesday
  time: '09:00:00',
  originalNotes: '',
};

describe('CancelRescheduleModal slot availability via RPC', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('loads busy slots via get_provider_busy_booking_slots, excludes own slot, and blocks other patients slots', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: [
        { time: '09:00:00', duration_minutes: 60 }, // own current booking
        { time: '11:00:00', duration_minutes: 60 }, // another patient's booking
      ],
      error: null,
    });

    render(
      <CancelRescheduleModal
        isOpen={true}
        onClose={vi.fn()}
        request={sampleRequest}
        onActionComplete={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('patient.cancelReschedule.pickNewTimeBtn'));

    await waitFor(() => {
      expect(supabaseMock.rpc).toHaveBeenCalledWith('get_provider_busy_booking_slots', {
        p_provider_id: 'prov-1',
        p_date: '2030-01-15',
      });
    });

    // Must never query public.requests directly for availability
    expect(supabaseMock.select).not.toHaveBeenCalled();

    // 9:30 AM (60 min -> 9:30-10:30) is selectable because own 9:00-10:00 slot is excluded
    const slot930 = await screen.findByRole('button', { name: /9:30 AM/i });
    expect(slot930).not.toBeDisabled();

    // 10:30 AM (60 min -> 10:30-11:30) overlaps another patient's 11:00-12:00 slot -> disabled
    const slot1030 = screen.getByRole('button', { name: /10:30 AM/i });
    expect(slot1030).toBeDisabled();

    // 11:00 AM is directly taken by another patient -> disabled
    const slot1100 = screen.getByRole('button', { name: /11:00 AM/i });
    expect(slot1100).toBeDisabled();

    // Reschedule to 9:30 AM -> pre-submit check also uses RPC, not requests.select
    fireEvent.click(slot930);
    fireEvent.click(screen.getByRole('button', { name: /patient\.cancelReschedule\.confirmTimeBtn/i }));

    await waitFor(() => {
      expect(supabaseMock.rpc).toHaveBeenCalledTimes(2);
      expect(supabaseMock.update).toHaveBeenCalledTimes(1);
    });
    expect(supabaseMock.select).not.toHaveBeenCalled();
  });

  it('rejects Sunday selection in custom date picker without querying availability', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [], error: null });

    render(
      <CancelRescheduleModal
        isOpen={true}
        onClose={vi.fn()}
        request={sampleRequest}
        onActionComplete={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('patient.cancelReschedule.pickNewTimeBtn'));
    await waitFor(() => expect(supabaseMock.rpc).toHaveBeenCalledTimes(1));

    const moreDatesBtn = await screen.findByRole('button', { name: /patient\.cancelReschedule\.moreDates/i });
    fireEvent.click(moreDatesBtn);
    const dateInput = await waitFor(() => {
      const el = document.querySelector('input[type="date"]');
      expect(el).not.toBeNull();
      return el;
    });
    // 2030-01-20 is a Sunday
    fireEvent.change(dateInput, { target: { value: '2030-01-20' } });

    expect(toastMock.error).toHaveBeenCalledWith('patient.providers.sundayDateError');
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1);
  });
});
