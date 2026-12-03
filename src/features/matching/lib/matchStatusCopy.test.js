import { describe, it, expect } from 'vitest';
import {
  getMatchStatusDescriptor,
  getElapsedTimeDescriptor,
} from './matchStatusCopy';

describe('matchStatusCopy', () => {
  it('derives radius-based status messages from dispatch_round and configured radiusSteps', () => {
    const steps = [3, 5, 10];

    expect(
      getMatchStatusDescriptor({ dispatchRound: 1, radiusSteps: steps, approximateArea: 'Cupang' })
    ).toEqual({
      key: 'patient.autoMatch.statusCheckingRadius',
      params: { radius: '3' },
    });

    expect(
      getMatchStatusDescriptor({ dispatchRound: 2, radiusSteps: steps, approximateArea: 'Cupang' })
    ).toEqual({
      key: 'patient.autoMatch.statusExpandedRadius',
      params: { prevRadius: '3', radius: '5' },
    });

    expect(
      getMatchStatusDescriptor({ dispatchRound: 3, radiusSteps: steps, approximateArea: 'Cupang' })
    ).toEqual({
      key: 'patient.autoMatch.statusExpandedRadius',
      params: { prevRadius: '5', radius: '10' },
    });

    // Clamps cleanly if dispatchRound exceeds configured step count
    expect(
      getMatchStatusDescriptor({ dispatchRound: 6, radiusSteps: steps, approximateArea: 'Cupang' })
    ).toEqual({
      key: 'patient.autoMatch.statusExpandedRadius',
      params: { prevRadius: '5', radius: '10' },
    });
  });

  it('derives honest non-km status messages from dispatch_round and radiusExpandedCount when no radiusSteps exist', () => {
    expect(
      getMatchStatusDescriptor({
        dispatchRound: 1,
        radiusExpandedCount: 0,
        radiusSteps: null,
        approximateArea: 'Cupang',
      })
    ).toEqual({
      key: 'patient.autoMatch.statusCheckingArea',
      params: { area: 'Cupang' },
    });

    expect(
      getMatchStatusDescriptor({
        dispatchRound: 2,
        radiusExpandedCount: 0,
        radiusSteps: null,
        approximateArea: 'Cupang',
      })
    ).toEqual({
      key: 'patient.autoMatch.statusCheckingNextRound',
      params: { round: 2, area: 'Cupang' },
    });

    expect(
      getMatchStatusDescriptor({
        dispatchRound: 1,
        radiusExpandedCount: 1,
        radiusSteps: null,
        approximateArea: 'Alabang',
      })
    ).toEqual({
      key: 'patient.autoMatch.statusWideningArea',
      params: { area: 'Alabang' },
    });

    expect(
      getMatchStatusDescriptor({
        dispatchRound: 3,
        radiusExpandedCount: 1,
        radiusSteps: null,
        approximateArea: 'Alabang',
      })
    ).toEqual({
      key: 'patient.autoMatch.statusWideningRound',
      params: { round: 3, area: 'Alabang' },
    });
  });

  it('formats elapsed time from created_at into plain-word descriptors', () => {
    const now = Date.parse('2030-01-15T10:05:00.000Z');

    expect(getElapsedTimeDescriptor('2030-01-15T10:04:58.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedJustNow',
      params: {},
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:04:18.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedSecondsAgo',
      params: { count: 42 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:04:00.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedOneMinuteAgo',
      params: { count: 1 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:03:00.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedMinutesAgo',
      params: { count: 2 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:03:59.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedOneMinuteOneSecondAgo',
      params: { secs: 1 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:03:45.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedOneMinuteSecondsAgo',
      params: { secs: 15 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:02:59.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedMinutesOneSecondAgo',
      params: { mins: 2, secs: 1 },
    });

    expect(getElapsedTimeDescriptor('2030-01-15T10:02:35.000Z', now)).toEqual({
      key: 'patient.autoMatch.startedMinutesSecondsAgo',
      params: { mins: 2, secs: 25 },
    });

    expect(getElapsedTimeDescriptor(null, now)).toEqual({
      key: 'patient.autoMatch.startedJustNow',
      params: {},
    });
  });
});
