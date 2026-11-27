import { describe, it, expect } from 'vitest';
import {
  isSundayDate,
  isBookableDate,
  getNextBookableDateKey,
  getBookableDateOptions,
} from './localDate';

describe('Mon-Sat booking date helpers', () => {
  it('identifies Sunday dates as non-bookable and Mon-Sat as bookable', () => {
    // 2026-11-29 is a Sunday; 2026-11-28 is Saturday; 2026-11-30 is Monday
    expect(isSundayDate('2026-11-29')).toBe(true);
    expect(isBookableDate('2026-11-29')).toBe(false);

    expect(isSundayDate('2026-11-28')).toBe(false);
    expect(isBookableDate('2026-11-28')).toBe(true);

    expect(isSundayDate('2026-11-30')).toBe(false);
    expect(isBookableDate('2026-11-30')).toBe(true);
  });

  it('computes the next bookable Mon-Sat date skipping Sundays and closed today', () => {
    // Saturday 10:00 AM -> same Saturday
    expect(getNextBookableDateKey(new Date(2026, 10, 28, 10, 0), 17)).toBe('2026-11-28');
    // Saturday 5:00 PM -> skips Sunday Nov 29 -> Monday Nov 30
    expect(getNextBookableDateKey(new Date(2026, 10, 28, 17, 0), 17)).toBe('2026-11-30');
    // Sunday 9:00 AM -> Monday Nov 30
    expect(getNextBookableDateKey(new Date(2026, 10, 29, 9, 0), 17)).toBe('2026-11-30');
    // Monday 6:00 PM -> Tuesday Dec 1
    expect(getNextBookableDateKey(new Date(2026, 10, 30, 18, 0), 17)).toBe('2026-12-01');
  });

  it('generates requested count of Mon-Sat options with no Sundays', () => {
    // Friday Nov 27, 2026 10:00 AM -> Fri 27, Sat 28, (skip Sun 29), Mon 30, Tue 1, Wed 2, Thu 3
    const options = getBookableDateOptions({
      now: new Date(2026, 10, 27, 10, 0),
      count: 6,
      closingHour: 17,
      locale: 'en-US',
    });

    expect(options).toHaveLength(6);
    expect(options.map(o => o.key)).toEqual([
      '2026-11-27',
      '2026-11-28',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(options.every(o => !isSundayDate(o.key))).toBe(true);
    expect(options[0].isToday).toBe(true);
    expect(options[1].isTomorrow).toBe(true);
    expect(options[2].isTomorrow).toBe(false);
  });

  it('skips today past closing hour and skips Sunday immediately after Saturday', () => {
    // Saturday Nov 28, 2026 17:30 -> starts Monday Nov 30
    const options = getBookableDateOptions({
      now: new Date(2026, 10, 28, 17, 30),
      count: 5,
      closingHour: 17,
      locale: 'en-US',
    });

    expect(options.map(o => o.key)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(options[0].isToday).toBe(false);
    expect(options[0].isTomorrow).toBe(false);
  });
});
