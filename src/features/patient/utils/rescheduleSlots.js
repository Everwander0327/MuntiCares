import { getProviderBusyBookingSlots } from '@/features/patient/services/booking';

export function normalizeSlotHHMM(timeStr) {
  const trimmed = String(timeStr || '').trim();
  if (!trimmed) return '';
  const match = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (!match) return trimmed.slice(0, 5);
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

/**
 * Excludes the appointment currently being rescheduled when viewing its own date.
 * Because requests_active_slot_exclude guarantees no two active bookings for a
 * provider overlap on the same date, matching start HH:MM uniquely identifies it.
 */
export function excludeCurrentBookingSlot(busySlots, { currentDate, currentTime, targetDate } = {}) {
  const list = Array.isArray(busySlots) ? busySlots : [];
  if (!targetDate || !currentDate || targetDate !== currentDate) return list;

  const normalizedCurrent = normalizeSlotHHMM(currentTime);
  if (!normalizedCurrent) return list;

  let removed = false;
  return list.filter((slot) => {
    if (!removed && normalizeSlotHHMM(slot?.time) === normalizedCurrent) {
      removed = true;
      return false;
    }
    return true;
  });
}

export async function fetchRescheduleBusySlots({
  providerId,
  targetDate,
  currentDate,
  currentTime,
}) {
  const busySlots = await getProviderBusyBookingSlots({
    providerId,
    date: targetDate,
  });
  return excludeCurrentBookingSlot(busySlots, {
    currentDate,
    currentTime,
    targetDate,
  });
}
