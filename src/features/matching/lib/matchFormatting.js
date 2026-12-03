import { parseLocalDate, slotMinutes } from '@/lib/localDate';

/**
 * Formats a start time and duration into plain-word range copy without dashes or middle dots.
 * Example: ("09:00:00", 60, "to") -> "9:00 to 10:00 AM"
 * Example: ("11:30:00", 60, "to") -> "11:30 AM to 12:30 PM"
 */
export function formatPlainTimeWindow(timeStr, durationMinutes = 30, toWord = 'to') {
  const startTotal = slotMinutes(timeStr);
  if (startTotal === null) return String(timeStr || '');

  const duration = Number(durationMinutes) > 0 ? Number(durationMinutes) : 30;
  const endTotal = startTotal + duration;

  const formatClock = (totalMinutes) => {
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return {
      clock: `${displayH}:${String(m).padStart(2, '0')}`,
      period,
    };
  };

  const start = formatClock(startTotal);
  const end = formatClock(endTotal);

  if (start.period === end.period) {
    return `${start.clock} ${toWord} ${end.clock} ${end.period}`;
  }
  return `${start.clock} ${start.period} ${toWord} ${end.clock} ${end.period}`;
}

/**
 * Formats a visit date + time window into plain language.
 * Example: "Saturday, Nov 28, 9:00 to 10:00 AM"
 */
export function formatMatchWhen(visitDate, visitTime, durationMinutes = 30, locale = 'en-US', toWord = 'to') {
  const parsed = parseLocalDate(visitDate);
  const datePart = parsed
    ? parsed.toLocaleDateString(locale, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      })
    : String(visitDate || '');

  const timePart = visitTime ? formatPlainTimeWindow(visitTime, durationMinutes, toWord) : '';
  if (datePart && timePart) return `${datePart}, ${timePart}`;
  return datePart || timePart;
}

/**
 * Formats an offer's privacy-safe area and distance without ever rendering "~0.0 km".
 * Distances under 0.5 km use "same barangay" wording.
 */
export function formatOfferLocation(approximateArea, distanceKm, t) {
  const area = approximateArea || t('provider.matching.defaultArea');
  const numericKm =
    distanceKm != null && distanceKm !== '' && Number.isFinite(Number(distanceKm))
      ? Number(distanceKm)
      : null;

  if (numericKm === null) return area;
  if (numericKm < 0.5) {
    return t('provider.matching.whereSameBarangay', { area });
  }
  return t('provider.matching.whereDistanceAway', {
    area,
    km: numericKm.toFixed(1),
  });
}
