import { getStoredLanguage } from '@/i18n';
import { getFriendlyErrorMessage } from '@/lib/errorMessages';

function createLocationError(rawError, codeOverride) {
  const message = getFriendlyErrorMessage(rawError, {
    lang: getStoredLanguage(),
    context: 'location',
    fallbackKey: 'errors.tracking.locationFailed',
  });
  const error = new Error(message);
  if (codeOverride !== undefined) {
    error.code = codeOverride;
  } else if (rawError?.code !== undefined) {
    error.code = rawError.code;
  }
  return error;
}

// Browser location tracking requires an open, visible page.
export async function startLocationWatch(onFix, onError) {
  if (!('geolocation' in navigator)) {
    onError?.(createLocationError('This browser does not support geolocation.', 'GEO_UNSUPPORTED'));
    return async () => {};
  }
  if (!window.isSecureContext) {
    onError?.(createLocationError('Live tracking requires HTTPS.', 'HTTPS_REQUIRED'));
    return async () => {};
  }

  let wakeLock = null;
  const acquireWakeLock = async () => {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch { /* not critical */ }
  };
  const onVisibility = () => { if (document.visibilityState === 'visible') acquireWakeLock(); };
  await acquireWakeLock();
  document.addEventListener('visibilitychange', onVisibility);

  const handlePos = (pos) => {
    onFix({
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      heading: pos.coords.heading,
      speed: pos.coords.speed,
      timestamp: pos.timestamp,
    });
  };

  // Immediate initial fix: try high accuracy first, then fallback to fast Wi-Fi/network fix
  navigator.geolocation.getCurrentPosition(
    handlePos,
    () => {
      navigator.geolocation.getCurrentPosition(
        handlePos,
        () => { /* watchPosition will handle persistent errors */ },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 30000 }
      );
    },
    { enableHighAccuracy: true, timeout: 5000, maximumAge: 10000 }
  );

  let watchId = null;
  let usingFallback = false;

  const startWatch = (highAccuracy) => {
    watchId = navigator.geolocation.watchPosition(
      handlePos,
      (err) => {
        // If high-accuracy GPS times out or fails indoors/on laptop, seamlessly fallback to Wi-Fi/Network positioning
        if (highAccuracy && !usingFallback && (err.code === 2 || err.code === 3)) {
          usingFallback = true;
          if (watchId != null) navigator.geolocation.clearWatch(watchId);
          startWatch(false);
          return;
        }
        onError?.(createLocationError(err));
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: highAccuracy ? 2000 : 10000,
        timeout: highAccuracy ? 12000 : 20000,
      }
    );
  };

  startWatch(true);

  return async () => {
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    document.removeEventListener('visibilitychange', onVisibility);
    try { await wakeLock?.release(); } catch { /* ignore */ }
  };
}
