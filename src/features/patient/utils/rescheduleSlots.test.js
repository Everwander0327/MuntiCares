import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizeSlotHHMM,
  excludeCurrentBookingSlot,
  fetchRescheduleBusySlots,
} from './rescheduleSlots';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, from } }));

describe('rescheduleSlots', () => {
  beforeEach(() => vi.resetAllMocks());

  it('normalizes H:MM, HH:MM, and HH:MM:SS values to HH:MM', () => {
    expect(normalizeSlotHHMM('9:00')).toBe('09:00');
    expect(normalizeSlotHHMM('09:30:00')).toBe('09:30');
    expect(normalizeSlotHHMM('14:00:00')).toBe('14:00');
    expect(normalizeSlotHHMM('')).toBe('');
  });

  it('excludes only the current booking on the same date while keeping other patients busy slots', () => {
    const busy = [
      { time: '09:00:00', duration_minutes: 60 },
      { time: '11:00:00', duration_minutes: 30 },
    ];
    expect(
      excludeCurrentBookingSlot(busy, {
        currentDate: '2030-01-15',
        currentTime: '09:00',
        targetDate: '2030-01-15',
      })
    ).toEqual([{ time: '11:00:00', duration_minutes: 30 }]);
  });

  it('keeps all busy slots when rescheduling to a different date', () => {
    const busy = [{ time: '09:00:00', duration_minutes: 60 }];
    expect(
      excludeCurrentBookingSlot(busy, {
        currentDate: '2030-01-15',
        currentTime: '09:00',
        targetDate: '2030-01-16',
      })
    ).toEqual(busy);
  });

  it('reads availability via get_provider_busy_booking_slots RPC without querying requests directly', async () => {
    rpc.mockResolvedValue({
      data: [
        { time: '09:00:00', duration_minutes: 60 },
        { time: '10:30:00', duration_minutes: 60 },
      ],
      error: null,
    });

    const result = await fetchRescheduleBusySlots({
      providerId: 'prov-1',
      targetDate: '2030-01-15',
      currentDate: '2030-01-15',
      currentTime: '09:00:00',
    });

    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_provider_busy_booking_slots', {
      p_provider_id: 'prov-1',
      p_date: '2030-01-15',
    });
    expect(from).not.toHaveBeenCalled();
    expect(result).toEqual([{ time: '10:30:00', duration_minutes: 60 }]);
  });

  it('propagates RPC errors instead of treating the day as open', async () => {
    const err = { code: '42501', message: 'Authentication required' };
    rpc.mockResolvedValue({ data: null, error: err });

    await expect(
      fetchRescheduleBusySlots({
        providerId: 'prov-1',
        targetDate: '2030-01-15',
        currentDate: '2030-01-16',
        currentTime: '09:00',
      })
    ).rejects.toBe(err);
    expect(from).not.toHaveBeenCalled();
  });
});
