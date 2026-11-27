/*
 * Booking slots are stored as local wall-clock (`date` + `time`), so parsing them as
 * UTC moves every appointment one day earlier before 08:00. These helpers read and
 * write those values in the device's own calendar, which is the Asia/Manila clock the
 * product spec uses (no DST).
 */

export function parseLocalDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  if (!match) return new Date(text);
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
}

export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : parseLocalDate(date);
  if (!d || Number.isNaN(d.getTime())) return '';
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

/** True when the local calendar date falls on a Sunday (clinic closed). */
export function isSundayDate(date) {
  const d = date instanceof Date ? date : parseLocalDate(date);
  if (!d || Number.isNaN(d.getTime())) return false;
  return d.getDay() === 0;
}

/** True when the local calendar date is Monday through Saturday. */
export function isBookableDate(date) {
  const d = date instanceof Date ? date : parseLocalDate(date);
  if (!d || Number.isNaN(d.getTime())) return false;
  const day = d.getDay();
  return day >= 1 && day <= 6;
}

/** Earliest Mon-Sat local date key on or after `now`, skipping today past closingHour. */
export function getNextBookableDateKey(now = new Date(), closingHour = 17) {
  const base = now instanceof Date ? new Date(now) : parseLocalDate(now);
  if (!base || Number.isNaN(base.getTime())) return '';
  const startOffset = base.getHours() >= closingHour ? 1 : 0;
  for (let offset = startOffset; offset < startOffset + 14; offset += 1) {
    const candidate = new Date(base);
    candidate.setDate(base.getDate() + offset);
    if (candidate.getDay() !== 0) {
      return toLocalDateKey(candidate);
    }
  }
  return '';
}

/**
 * Generates upcoming Mon-Sat booking date chip options (skipping Sundays and
 * skipping today once clinic closingHour is reached).
 */
export function getBookableDateOptions({
  now = new Date(),
  count = 6,
  closingHour = 17,
  locale = 'en-US',
  labels = {},
} = {}) {
  const base = now instanceof Date ? new Date(now) : parseLocalDate(now);
  if (!base || Number.isNaN(base.getTime())) return [];
  const currentHour = base.getHours();
  const list = [];

  for (let i = 0; list.length < count && i < count + 14; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const isToday = i === 0;
    const isTomorrow = i === 1;

    if (isToday && currentHour >= closingHour) continue;
    if (d.getDay() === 0) continue;

    const key = toLocalDateKey(d);
    const weekdayShort = d.toLocaleDateString(locale, { weekday: 'short' });
    const monthShort = d.toLocaleDateString(locale, { month: 'short' });
    const dayNum = d.getDate();
    const fullDate = d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
    const todayShort = labels.today || 'Today';
    const tomorrowShort = labels.tomorrow || 'Tmrw';
    const label = isToday
      ? (labels.todayDateLabel ? labels.todayDateLabel(`${monthShort} ${dayNum}`) : `Today, ${monthShort} ${dayNum}`)
      : isTomorrow
        ? (labels.tomorrowDateLabel ? labels.tomorrowDateLabel(fullDate) : `Tomorrow, ${fullDate}`)
        : fullDate;

    list.push({
      key,
      label,
      isToday,
      isTomorrow,
      dayShort: isToday ? todayShort : isTomorrow ? tomorrowShort : weekdayShort,
      weekdayShort,
      monthShort,
      dayNum,
      fullDate,
    });
  }

  return list;
}

/** "08:00" / "8:00" / "08:00:00" -> minutes past midnight, or null when unparseable. */
export function slotMinutes(time) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export const SLOT_DURATION_MINUTES = 30;

/**
 * Two bookings collide when their [start, start + duration) windows overlap on the same date.
 * Duration parameters are in minutes and default to 30 for backward compatibility.
 */
export function slotsOverlap(
  dateA,
  timeA,
  dateB,
  timeB,
  durationA = SLOT_DURATION_MINUTES,
  durationB = SLOT_DURATION_MINUTES
) {
  if (toLocalDateKey(parseLocalDate(dateA)) !== toLocalDateKey(parseLocalDate(dateB))) return false;
  const a = slotMinutes(timeA);
  const b = slotMinutes(timeB);
  if (a === null || b === null) return false;
  const durA = Number(durationA) || SLOT_DURATION_MINUTES;
  const durB = Number(durationB) || SLOT_DURATION_MINUTES;
  return a < b + durB && b < a + durA;
}

/**
 * Formats a start time and duration into a clean time range string.
 * Example: ("10:00", 60) -> "10:00 – 11:00 AM"
 * Example: ("09:30", 30) -> "9:30 AM"
 */
export function formatSlotLabel(timeStr, durationMinutes = 30) {
  const m = slotMinutes(timeStr);
  if (m === null) return timeStr;
  const startH = Math.floor(m / 60);
  const startMin = m % 60;
  const startPeriod = startH >= 12 ? 'PM' : 'AM';
  const displayStartH = startH % 12 === 0 ? 12 : startH % 12;
  const startFormatted = `${displayStartH}:${String(startMin).padStart(2, '0')}`;

  if (durationMinutes <= 30) {
    return `${startFormatted} ${startPeriod}`;
  }

  const endM = m + durationMinutes;
  const endH = Math.floor(endM / 60);
  const endMin = endM % 60;
  const endPeriod = endH >= 12 ? 'PM' : 'AM';
  const displayEndH = endH % 12 === 0 ? 12 : endH % 12;
  const endFormatted = `${displayEndH}:${String(endMin).padStart(2, '0')}`;

  // If periods match, format cleanly as "10:00 – 11:00 AM"
  if (startPeriod === endPeriod) {
    return `${startFormatted} – ${endFormatted} ${endPeriod}`;
  }
  return `${startFormatted} ${startPeriod} – ${endFormatted} ${endPeriod}`;
}
