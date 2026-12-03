import { normalizeRadiusSteps } from './blockMapGeometry';

function formatRadiusKm(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
}

/**
 * Derives the patient-facing live status message key + interpolation params
 * strictly from real match_request fields (and optional real radiusSteps).
 * Never invents km values when radiusSteps are absent.
 */
export function getMatchStatusDescriptor({
  dispatchRound = 1,
  radiusExpandedCount = 0,
  radiusSteps = null,
  approximateArea = 'Muntinlupa City',
} = {}) {
  const area = approximateArea || 'Muntinlupa City';
  const round = Number.isFinite(Number(dispatchRound)) && Number(dispatchRound) > 0
    ? Math.floor(Number(dispatchRound))
    : 1;
  const expandedCount = Number.isFinite(Number(radiusExpandedCount))
    ? Math.max(0, Math.floor(Number(radiusExpandedCount)))
    : 0;

  const steps = normalizeRadiusSteps(radiusSteps);
  if (steps) {
    const stepIndex = Math.min(round - 1, steps.length - 1);
    if (stepIndex === 0) {
      return {
        key: 'patient.autoMatch.statusCheckingRadius',
        params: { radius: formatRadiusKm(steps[0]) },
      };
    }
    return {
      key: 'patient.autoMatch.statusExpandedRadius',
      params: {
        prevRadius: formatRadiusKm(steps[stepIndex - 1]),
        radius: formatRadiusKm(steps[stepIndex]),
      },
    };
  }

  if (expandedCount > 0) {
    if (round > 1) {
      return {
        key: 'patient.autoMatch.statusWideningRound',
        params: { round, area },
      };
    }
    return {
      key: 'patient.autoMatch.statusWideningArea',
      params: { area },
    };
  }

  if (round > 1) {
    return {
      key: 'patient.autoMatch.statusCheckingNextRound',
      params: { round, area },
    };
  }

  return {
    key: 'patient.autoMatch.statusCheckingArea',
    params: { area },
  };
}

/**
 * Formats elapsed time since `createdAt` into plain-word i18n descriptors
 * (e.g. "Started just now", "Started 42 seconds ago", "Started 2 minutes ago").
 */
export function getElapsedTimeDescriptor(createdAt, nowMs = Date.now()) {
  const startedMs = createdAt ? Date.parse(createdAt) : NaN;
  const totalSeconds = Number.isNaN(startedMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - startedMs) / 1000));

  if (totalSeconds < 5) {
    return { key: 'patient.autoMatch.startedJustNow', params: {} };
  }

  if (totalSeconds < 60) {
    return {
      key: 'patient.autoMatch.startedSecondsAgo',
      params: { count: totalSeconds },
    };
  }

  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;

  if (secs === 0) {
    return {
      key: mins === 1
        ? 'patient.autoMatch.startedOneMinuteAgo'
        : 'patient.autoMatch.startedMinutesAgo',
      params: { count: mins },
    };
  }

  if (mins === 1) {
    return {
      key: secs === 1
        ? 'patient.autoMatch.startedOneMinuteOneSecondAgo'
        : 'patient.autoMatch.startedOneMinuteSecondsAgo',
      params: { secs },
    };
  }

  return {
    key: secs === 1
      ? 'patient.autoMatch.startedMinutesOneSecondAgo'
      : 'patient.autoMatch.startedMinutesSecondsAgo',
    params: { mins, secs },
  };
}
