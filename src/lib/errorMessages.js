import { normalizeLanguage, translate } from '@/i18n';

function resolveLang(lang) {
  if (lang === 'fil' || lang === 'tl') return 'tl';
  return normalizeLanguage(lang);
}

function extractParts(error) {
  if (error == null) {
    return { raw: '', lower: '', code: '', status: 0, name: '' };
  }
  if (typeof error === 'string') {
    const raw = error.trim();
    return { raw, lower: raw.toLowerCase(), code: '', status: 0, name: '' };
  }

  const rawCandidates = [
    error.message,
    error.error_description,
    typeof error.error === 'string' ? error.error : error.error?.message,
    error.msg,
    error.details,
  ];
  const raw = rawCandidates.find((v) => typeof v === 'string' && v.trim())?.trim() || '';
  const codeVal = error.code ?? error.error_code ?? error.sqlstate ?? error.reason ?? '';
  const code = typeof codeVal === 'number' ? String(codeVal) : String(codeVal || '').trim();
  const status = Number(error.status ?? error.statusCode ?? error.context?.status ?? 0) || 0;
  const name = String(error.name || '').trim();

  return { raw, lower: raw.toLowerCase(), code, status, name };
}

const CONTEXT_DEFAULT_KEYS = {
  auth: 'auth.errors.loginFailed',
  login: 'auth.errors.loginFailed',
  register: 'auth.errors.registrationFailed',
  reset: 'auth.errors.updatePasswordFailed',
  setup: 'auth.errors.setupFailed',
  google: 'auth.errors.googleFailed',
  booking: 'errors.generic.unexpected',
  tracking: 'errors.tracking.locationFailed',
  location: 'errors.tracking.locationFailed',
  storage: 'errors.storage.uploadFailed',
  upload: 'errors.storage.uploadFailed',
  call: 'errors.calls.connectRetry',
  media: 'errors.calls.mediaUnavailable',
  push: 'errors.push.updateFailed',
  records: 'errors.generic.unexpected',
  fhir: 'errors.fhir.genericValidation',
};

export function isEmailNotConfirmedError(error) {
  const { lower, code } = extractParts(error);
  const c = code.toLowerCase();
  return (
    c === 'email_not_confirmed' ||
    lower.includes('email not confirmed') ||
    lower.includes('confirm your email') ||
    lower.includes('verify your email')
  );
}

export function isSlotConflictError(error) {
  const { lower, code } = extractParts(error);
  const c = code.toUpperCase();
  return (
    c === '23P01' ||
    c === 'SLOT_CONFLICT' ||
    lower.includes('requests_active_slot_exclude') ||
    lower.includes('requests_slot_exclusive') ||
    lower.includes('slot_conflict') ||
    lower.includes('conflicts with another scheduled visit') ||
    lower.includes('time slot was just taken') ||
    lower.includes('slot is already booked') ||
    lower.includes('already booked')
  );
}

export function isActiveBookingConflictError(error) {
  const { lower } = extractParts(error);
  return (
    lower.includes('requests_one_live_per_pair') ||
    lower.includes('already have an active or ongoing booking') ||
    lower.includes('already have an active visit') ||
    lower.includes('already have a live booking')
  );
}

export function isSessionExpiredError(error) {
  const { lower, code, status } = extractParts(error);
  const c = code.toUpperCase();
  return (
    status === 401 ||
    c === 'PGRST301' ||
    c === 'SETUP_SESSION_EXPIRED' ||
    c === 'SESSION_NOT_FOUND' ||
    c === 'REFRESH_TOKEN_NOT_FOUND' ||
    c === 'UNAUTHORIZED' ||
    c === 'UNAUTHENTICATED' ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('auth session missing') ||
    lower.includes('session expired') ||
    lower.includes('session changed') ||
    lower.includes('token has expired') ||
    lower.includes('not authenticated') ||
    lower.includes('authentication required') ||
    lower.includes('sign in required') ||
    lower.includes('sign in again')
  );
}

export function isRateLimitError(error) {
  const { lower, code, status } = extractParts(error);
  const c = code.toLowerCase();
  return (
    status === 429 ||
    c === 'over_request_rate_limit' ||
    c === 'over_email_send_rate_limit' ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('too many attempts') ||
    lower.includes('only request this after') ||
    lower.includes('wait a minute and retry') ||
    lower.includes('wait and retry')
  );
}

const EXACT_AND_SUBSTRING_RULES = [
  // Auth & GoTrue
  { test: ({ lower, code }) => code.toLowerCase() === 'invalid_credentials' || lower.includes('invalid login credentials') || lower.includes('invalid email or password'), key: 'auth.errors.invalidCredentials' },
  { test: ({ lower, code }) => code.toLowerCase() === 'user_already_exists' || code.toLowerCase() === 'email_exists' || lower.includes('already registered') || lower.includes('users_email_key') || lower.includes('database error saving new user'), key: 'auth.errors.userAlreadyRegistered' },
  { test: ({ lower, code }) => code.toLowerCase() === 'same_password' || lower.includes('new password should be different'), key: 'auth.errors.samePassword' },
  { test: ({ lower }) => lower.includes('passwords do not match'), key: 'auth.errors.passwordMismatch' },
  { test: ({ lower }) => lower.includes('between 8 and 128'), key: 'auth.errors.setupPasswordLength' },
  { test: ({ lower, code }) => code.toLowerCase() === 'weak_password' || lower.includes('password should be at least') || lower.includes('password is too weak'), key: 'auth.errors.weakPassword' },
  { test: ({ lower, code }) => code.toLowerCase() === 'signup_disabled' || lower.includes('signups not allowed'), key: 'auth.errors.signupDisabled' },
  { test: ({ lower, code }) => code.toLowerCase() === 'user_banned' || lower.includes('user is banned') || lower.includes('account has been suspended') || lower.includes('account is suspended'), key: 'auth.errors.accountSuspended' },
  { test: ({ lower }) => lower.includes('invalid or expired code') || lower.includes('token has expired or is invalid'), key: 'auth.errors.setupCodeInvalid' },
  { test: ({ lower, code }) => code.toLowerCase() === 'otp_expired' || code.toLowerCase() === 'flow_state_expired' || code.toLowerCase() === 'flow_state_not_found' || lower.includes('reset link has expired'), key: 'auth.errors.resetLinkExpired' },
  { test: ({ lower }) => lower.includes('accept the privacy notice'), key: 'auth.errors.googlePrivacyRequired' },
  { test: ({ lower }) => lower.includes('unsupported provider') || lower.includes('provider is not enabled'), key: 'auth.errors.googleProviderUnavailable' },
  { test: ({ lower }) => lower.includes('choose patient or provider'), key: 'auth.errors.setupChooseRole' },
  { test: ({ lower }) => lower.includes('role has already been selected') || lower.includes('existing account roles cannot be changed'), key: 'auth.errors.setupRoleLocked' },
  { test: ({ lower }) => lower.includes('create your password before verifying') || lower.includes('password and verified email required'), key: 'auth.errors.setupPasswordNotSet' },
  { test: ({ lower }) => lower.includes('unable to set that password'), key: 'auth.errors.setupPasswordRejected' },
  { test: ({ lower }) => lower.includes('password saved. sign in again'), key: 'auth.errors.setupPasswordSavedReauth' },
  { test: ({ lower }) => lower.includes('unable to send a code right now'), key: 'auth.errors.setupSendCodeFailed' },
  { test: ({ lower }) => lower.includes('enter the 6-digit code') || lower.includes('enter the code from your email'), key: 'auth.errors.setupCodeFormat' },
  { test: ({ lower }) => lower.includes('account unavailable') || lower.includes('account is no longer available'), key: 'auth.errors.accountUnavailable' },
  { test: ({ lower }) => lower.includes('setup unavailable'), key: 'auth.errors.setupUnavailable' },

  // Booking & Request Triggers / RPCs
  { test: ({ lower }) => lower.includes('cannot book an appointment with yourself'), key: 'errors.booking.selfBooking' },
  { test: ({ lower }) => lower.includes('choose an eligible provider'), key: 'errors.booking.chooseOtherProvider' },
  { test: ({ lower }) => lower.includes('provider is not eligible for booking'), key: 'errors.booking.providerUnavailable' },
  { test: ({ lower }) => lower.includes('choose a service offered by this provider'), key: 'errors.booking.invalidService' },
  { test: ({ lower }) => lower.includes('duration does not match the selected service'), key: 'errors.booking.durationMismatch' },
  { test: ({ lower }) => lower.includes('invalid visit duration'), key: 'errors.booking.invalidDuration' },
  { test: ({ lower }) => lower.includes('monday to saturday booking date'), key: 'errors.booking.invalidDate' },
  { test: ({ lower }) => lower.includes('30-minute booking slot within 9:00 am to 5:00 pm'), key: 'errors.booking.invalidSlotHours' },
  { test: ({ lower }) => lower.includes('future booking time'), key: 'errors.booking.pastTimeSlot' },
  { test: ({ lower }) => lower.includes('provide a valid visit location'), key: 'errors.booking.invalidLocation' },
  { test: ({ lower }) => lower.includes('cannot create a booking on behalf of another user'), key: 'errors.booking.bookOnBehalf' },
  { test: ({ lower }) => lower.includes('booking did not return a request id'), key: 'errors.booking.missingRequestId' },
  { test: ({ lower }) => lower.includes('cannot be cancelled by the patient') || lower.includes('already') && lower.includes('cancelled by the patient'), key: 'errors.booking.cannotCancelUnderway' },
  { test: ({ lower }) => lower.includes('a patient can only cancel a visit'), key: 'errors.booking.onlyCancelAllowed' },
  { test: ({ lower }) => lower.includes('not a participant of that visit') || lower.includes('not an assigned party on this request'), key: 'errors.booking.notParticipant' },
  { test: ({ lower }) => lower.includes('only an admin may reassign a visit') || lower.includes('patient_id and provider_id are immutable'), key: 'errors.booking.participantsImmutable' },
  { test: ({ lower }) => lower.includes('destination coordinates may only be modified via tracking rpcs'), key: 'errors.booking.useMapControl' },
  { test: ({ lower }) => lower.includes('only be set via the mark_arrived rpc'), key: 'errors.booking.useArrivedButton' },
  { test: ({ lower }) => lower.includes('not allowed to move a visit from') || lower.includes('unauthorized status transition') || lower.includes('cannot alter visit status') || lower.includes('invalid transition from'), key: 'errors.booking.statusTransitionBlocked' },
  { test: ({ lower, code }) => code === 'unauthorized' && lower.includes('extend') || lower.includes('only the assigned provider can adjust visit duration'), key: 'errors.booking.extendUnauthorized' },
  { test: ({ lower, code }) => code === 'invalid_status' || lower.includes('duration can only be adjusted for active visits'), key: 'errors.booking.extendInvalidStatus' },
  { test: ({ lower, code }) => code === 'invalid_duration' || lower.includes('extended duration must be greater'), key: 'errors.booking.extendInvalidDuration' },
  { test: ({ lower, code }) => code === 'invalid_step' || lower.includes('30-minute increments'), key: 'errors.booking.extendInvalidStep' },
  { test: ({ lower, code }) => code === 'max_duration_exceeded' || lower.includes('maximum visit duration is 4 hours'), key: 'errors.booking.extendMaxExceeded' },
  { test: ({ lower, code }) => code === 'exceeds_working_hours' || lower.includes('exceeds provider clinic hours'), key: 'errors.booking.extendExceedsHours' },

  // Tracking, Arrival & Geolocation
  { test: ({ lower }) => lower.includes('only the patient can update the visit destination'), key: 'errors.tracking.onlyPatientDest' },
  { test: ({ lower }) => lower.includes('invalid destination coordinates'), key: 'errors.tracking.invalidCoords' },
  { test: ({ lower }) => lower.includes('visit is already closed'), key: 'errors.tracking.visitClosed' },
  { test: ({ lower, code }) => code === 'not_on_the_way' || lower.includes('only allowed while on the way'), key: 'errors.tracking.notOnTheWay' },
  { test: ({ lower, code }) => code === 'session_active_elsewhere' || lower.includes('active on another device'), key: 'errors.tracking.activeElsewhere' },
  { test: ({ lower }) => lower.includes('has no assigned provider'), key: 'errors.tracking.noAssignedProvider' },
  { test: ({ lower }) => lower.includes('session id is required'), key: 'errors.tracking.sessionIdRequired' },
  { test: ({ lower, code }) => code === 'request_not_found' || lower.includes('request not found') || lower.includes('visit request not found'), key: 'errors.tracking.visitNotFound' },
  { test: ({ lower }) => lower.includes('npm run dev:https') || lower.includes('live tracking requires https'), key: 'errors.tracking.httpsRequired' },
  { test: ({ lower }) => lower.includes('not support geolocation') || lower.includes('does not support geolocation'), key: 'errors.tracking.geoUnsupported' },
  { test: ({ lower }) => lower.includes('location access was denied') || lower.includes('user denied geolocation'), key: 'errors.tracking.permissionDenied' },
  { test: ({ lower }) => lower.includes('location is unavailable') || lower.includes('windows location service'), key: 'errors.tracking.positionUnavailable' },
  { test: ({ lower }) => lower.includes('location request timed out'), key: 'errors.tracking.locationTimeout' },

  // Consent, Medical Records, Documents & Profile
  { test: ({ lower }) => lower.includes('not granted access to write visit notes'), key: 'errors.records.visitNotesConsent' },
  { test: ({ lower }) => lower.includes('document access is not permitted') || lower.includes('document does not belong to this patient') || lower.includes('document access denied'), key: 'errors.records.documentAccessDenied' },
  { test: ({ lower }) => lower.includes('consent is required to export fhir'), key: 'errors.records.fhirConsentRequired' },
  { test: ({ lower }) => lower.includes('provider authentication required'), key: 'errors.records.fhirProviderOnly' },
  { test: ({ lower }) => lower.includes('invalid document details') || lower.includes('missing document details'), key: 'errors.records.documentLinkInvalid' },
  { test: ({ lower }) => lower.includes('document service unavailable') || lower.includes('document audit unavailable') || lower.includes('document link unavailable'), key: 'errors.records.documentUnavailable' },
  { test: ({ lower }) => lower.includes('patients_preferred_language_check'), key: 'errors.records.invalidLanguage' },
  { test: ({ lower }) => lower.includes('patients_access_needs_check'), key: 'errors.records.invalidAccessNeeds' },
  { test: ({ lower }) => lower.includes('providers_service_radius_check'), key: 'errors.records.invalidServiceRadius' },
  { test: ({ lower }) => lower.includes('medical_histories_blood_type_check'), key: 'errors.records.invalidBloodType' },
  { test: ({ lower }) => lower.includes('medical_histories_patient_id_key'), key: 'errors.records.historyUpdateConflict' },
  { test: ({ lower }) => lower.includes('changing user role is forbidden') || lower.includes('ban status is forbidden') || lower.includes('user id is immutable') || lower.includes('email must be updated'), key: 'errors.records.profileProtection' },

  // Chat, Calls & Edge Functions
  { test: ({ lower }) => lower.includes('can_chat_with') || lower.includes('call does not belong to this conversation') || lower.includes('chat message cannot be reassigned') || lower.includes('call participants cannot be reassigned'), key: 'errors.calls.chatNotAllowed' },
  { test: ({ code }) => code === 'call_not_found', key: 'errors.calls.callNotFound' },
  { test: ({ code }) => code === 'not_ringable', key: 'errors.calls.callNotRinging' },
  { test: ({ code }) => code === 'push_not_configured', key: 'errors.calls.pushNotConfigured' },
  { test: ({ code }) => code === 'push_provider_unavailable', key: 'errors.calls.pushWakeFailed' },
  { test: ({ lower }) => lower.includes('secure random ids are unavailable'), key: 'errors.calls.secureRandomUnavailable' },
  { test: ({ lower }) => lower.includes('connection unstable'), key: 'errors.calls.connectionUnstable' },
  { test: ({ lower }) => lower.includes('connection lost'), key: 'errors.calls.connectionLost' },
  { test: ({ lower }) => lower.includes('blocking peer-to-peer calls'), key: 'errors.calls.connectionFailed' },
  { test: ({ lower }) => lower.includes('you can listen but the other side cannot hear'), key: 'errors.calls.mediaReceiveOnly' },

  // Web Push
  { test: ({ lower }) => lower.includes('sign in to enable notifications'), key: 'errors.push.signInRequired' },
  { test: ({ lower }) => lower.includes('browser push is unavailable'), key: 'errors.push.unsupported' },
  { test: ({ lower }) => lower.includes('notifications are blocked'), key: 'errors.push.blocked' },
  { test: ({ lower }) => lower.includes('push notifications are not configured'), key: 'errors.push.notConfigured' },
  { test: ({ code, lower }) => code === 'invalid_subscription' || lower.includes('applicationserverkey') || lower.includes('push service error'), key: 'errors.push.invalidSubscription' },
  { test: ({ lower }) => lower.includes('could not disable browser notifications'), key: 'errors.push.disableFailed' },
  { test: ({ lower }) => lower.includes('notification setup timed out'), key: 'errors.push.timeout' },
  { test: ({ lower }) => lower.includes('could not save notification preference'), key: 'errors.push.savePreferenceFailed' },
  { test: ({ code, lower }) => code === 'notification_service_unavailable' || lower.includes('unable to reach notification service'), key: 'errors.push.serviceUnavailable' },
  { test: ({ code }) => code === 'invalid_action', key: 'errors.push.updateFailed' },
];

function matchStorageError({ status, lower }) {
  if (status === 413 || lower.includes('payload too large') || lower.includes('exceeded the maximum allowed size')) {
    return 'errors.storage.fileTooLarge';
  }
  if (status === 415 || lower.includes('mime type') || lower.includes('invalid file type')) {
    return 'errors.storage.unsupportedType';
  }
  if (lower.includes('bucket not found') || lower.includes('object not found')) {
    return 'errors.storage.fileNotFound';
  }
  return null;
}

function matchMediaOrPushDomException({ name, code, lower }, context) {
  const n = name.toLowerCase();
  const c = code.toLowerCase();
  const isMedia = context === 'call' || context === 'media' || lower.includes('microphone') || lower.includes('camera') || lower.includes('getusermedia');

  if (c === 'insecure_context' || lower.includes('camera/microphone requires a secure (https)')) {
    return 'errors.calls.mediaHttpsRequired';
  }
  if (context === 'push' && (n === 'notallowederror' || n === 'aborterror' || n === 'invalidstateerror' || n === 'invalidaccesserror' || n === 'securityerror')) {
    return n === 'notallowederror' ? 'errors.push.blocked' : 'errors.push.invalidSubscription';
  }
  if (isMedia) {
    if (n === 'notallowederror' || n === 'permissiondeniederror' || lower.includes('permission denied')) {
      return 'errors.calls.mediaPermissionDenied';
    }
    if (n === 'notfounderror' || n === 'devicesnotfounderror' || lower.includes('requested device not found')) {
      return 'errors.calls.mediaDeviceNotFound';
    }
    if (n === 'notreadableerror' || n === 'trackstarterror' || lower.includes('could not start video source')) {
      return 'errors.calls.mediaInUse';
    }
    if (n === 'overconstrainederror' || n === 'typeerror') {
      return 'errors.calls.mediaUnavailable';
    }
  }
  return null;
}

function matchGeolocationError(error, parts, context) {
  const isGeoLike =
    context === 'location' ||
    context === 'tracking' ||
    typeof error?.PERMISSION_DENIED === 'number' ||
    parts.lower.includes('geolocation');
  if (!isGeoLike) return null;
  if (parts.code === '1') return 'errors.tracking.permissionDenied';
  if (parts.code === '2') return 'errors.tracking.positionUnavailable';
  if (parts.code === '3') return 'errors.tracking.locationTimeout';
  return null;
}

function matchSqlStateOrPostgrest(parts, context) {
  const c = parts.code.toUpperCase();
  switch (c) {
    case '23P01':
      return 'errors.booking.slotTaken';
    case '23505':
      if (isActiveBookingConflictError(parts.raw)) return 'errors.booking.activeBookingExists';
      if (context === 'auth' || context === 'register') return 'auth.errors.userAlreadyRegistered';
      return 'errors.generic.duplicateRecord';
    case '23503':
      return 'errors.generic.relatedRecordMissing';
    case '23502':
      return 'errors.generic.missingRequiredField';
    case '23514':
      return 'errors.generic.constraintFailed';
    case '22P02':
    case '22007':
    case '22023':
    case '22000':
      return 'errors.generic.invalidInput';
    case '42501':
      if (context === 'storage' || context === 'upload') return 'errors.storage.uploadDenied';
      return 'errors.generic.permissionDenied';
    case '42P01':
    case 'PGRST202':
    case 'PGRST205':
      return 'errors.generic.serviceUnavailable';
    case 'P0002':
    case 'PGRST116':
      return 'errors.generic.notFound';
    default:
      return null;
  }
}

function matchNetworkOrServer({ lower, status, name }) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'errors.generic.offline';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('internet_disconnected') ||
    lower.includes('fetcherror')
  ) {
    return 'errors.generic.network';
  }
  if (
    status === 408 ||
    status === 504 ||
    name === 'AbortError' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return 'errors.generic.timeout';
  }
  if (status >= 500 || lower.includes('edge function returned a non-2xx')) {
    return 'errors.generic.serviceUnavailable';
  }
  return null;
}

/**
 * Maps any raw Supabase, GoTrue, Postgres, Edge Function, Storage, WebRTC,
 * Geolocation, Web Push, or JS Error into a safe, user-friendly localized string.
 * Never returns unrecognized raw `error.message` text.
 */
export function getFriendlyErrorMessage(
  error,
  { lang, context, fallback, fallbackKey } = {}
) {
  const resolvedLang = resolveLang(lang);
  const resolveFallback = () => {
    if (fallback) return fallback;
    const key = fallbackKey || CONTEXT_DEFAULT_KEYS[context] || 'errors.generic.unexpected';
    return translate(resolvedLang, key);
  };

  if (!error) return resolveFallback();

  const parts = extractParts(error);

  if (isEmailNotConfirmedError(error)) {
    return translate(resolvedLang, 'auth.errors.emailNotConfirmed');
  }
  if (isSlotConflictError(error)) {
    const key = parts.lower.includes('extend')
      ? 'errors.booking.extendConflict'
      : 'errors.booking.slotTaken';
    return translate(resolvedLang, key);
  }
  if (isActiveBookingConflictError(error)) {
    return translate(resolvedLang, 'errors.booking.activeBookingExists');
  }
  if (isRateLimitError(error)) {
    if (context === 'setup') return translate(resolvedLang, 'auth.errors.setupSendCodeFailed');
    const isAuthCtx = context === 'auth' || context === 'login' || context === 'register' || context === 'reset';
    return translate(resolvedLang, isAuthCtx ? 'auth.errors.rateLimit' : 'errors.generic.rateLimited');
  }
  if (isSessionExpiredError(error)) {
    if (context === 'setup') return translate(resolvedLang, 'auth.errors.setupSessionExpired');
    if (context === 'auth' || context === 'login' || context === 'reset') {
      return translate(resolvedLang, 'auth.errors.sessionExpired');
    }
    return translate(resolvedLang, 'errors.generic.sessionExpired');
  }

  for (const rule of EXACT_AND_SUBSTRING_RULES) {
    if (rule.test(parts)) {
      return translate(resolvedLang, rule.key);
    }
  }

  const domKey = matchMediaOrPushDomException(parts, context);
  if (domKey) return translate(resolvedLang, domKey);

  const geoKey = matchGeolocationError(error, parts, context);
  if (geoKey) return translate(resolvedLang, geoKey);

  const storageKey = matchStorageError(parts);
  if (storageKey) return translate(resolvedLang, storageKey);

  const sqlKey = matchSqlStateOrPostgrest(parts, context);
  if (sqlKey) return translate(resolvedLang, sqlKey);

  if (parts.lower.includes('row-level security')) {
    return translate(
      resolvedLang,
      context === 'storage' || context === 'upload'
        ? 'errors.storage.uploadDenied'
        : 'errors.generic.permissionDenied'
    );
  }

  const netKey = matchNetworkOrServer(parts);
  if (netKey) return translate(resolvedLang, netKey);

  if (parts.lower.includes('requires a secure (https)')) {
    return translate(resolvedLang, 'errors.generic.httpsRequired');
  }

  return resolveFallback();
}

export function parseAuthUrlError(search = '', hash = '', { lang, context } = {}) {
  const resolvedLang = resolveLang(lang);
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const error = query.get('error') || fragment.get('error') || '';
  const errorCode = query.get('error_code') || fragment.get('error_code') || '';
  const description = (query.get('error_description') || fragment.get('error_description') || '').toLowerCase();

  if (!error && !errorCode) return '';

  if (errorCode === 'otp_expired' || description.includes('expired') || description.includes('invalid')) {
    return translate(
      resolvedLang,
      context === 'reset' ? 'auth.errors.resetLinkExpired' : 'auth.errors.setupCodeInvalid'
    );
  }

  if (error === 'access_denied') {
    return translate(
      resolvedLang,
      context === 'reset' ? 'auth.errors.resetLinkExpired' : 'auth.errors.googleCancelled'
    );
  }

  return translate(
    resolvedLang,
    context === 'reset' ? 'auth.errors.resetLinkInvalid' : 'auth.errors.googleFailed'
  );
}

const FHIR_ISSUE_KEY_MAP = {
  'root-object': 'errors.fhir.rootObject',
  'bdl-resource-type': 'errors.fhir.bundleRequired',
  'bdl-type': 'errors.fhir.bundleType',
  'bdl-timestamp': 'errors.fhir.invalidTimestamp',
  'ele-1': 'errors.fhir.emptyElement',
  'bdl-empty': 'errors.fhir.emptyBundle',
  'bdl-entry': 'errors.fhir.invalidEntry',
  'bdl-3': 'errors.fhir.unexpectedRequest',
  'pat-required': 'errors.fhir.missingPatient',
  'bdl-ref-unresolved': 'errors.fhir.unresolvedRef',
  'bdl-10': 'errors.fhir.missingIdentifier',
  'bdl-10-ts': 'errors.fhir.missingTimestamp',
  'bdl-1': 'errors.fhir.missingComposition',
  'res-invalid': 'errors.fhir.invalidEntry',
  'res-type': 'errors.fhir.missingResourceType',
  'res-id': 'errors.fhir.invalidId',
  'pat-dob': 'errors.fhir.invalidBirthDate',
  'comp-date': 'errors.fhir.invalidTimestamp',
  'obs-date': 'errors.fhir.invalidTimestamp',
  'obs-val': 'errors.fhir.invalidNumber',
  'obs-comp-val': 'errors.fhir.invalidNumber',
  'doc-loinc-part': 'errors.fhir.invalidLoincPart',
};

const FHIR_REQUIRED_PREFIXES = ['comp-', 'obs-', 'cond-', 'ait-', 'med-', 'proc-', 'doc-', 'con-'];

const FHIR_WARNING_COPY = {
  'pat-name': {
    en: 'The patient record is missing a display name.',
    tl: 'Walang pangalan ang rekord ng pasyente.',
  },
  'obs-ucum': {
    en: 'Some vital sign units use non-standard labels.',
    tl: 'Gumagamit ng hindi karaniwang unit label ang ilang vital sign.',
  },
  'doc-signed-url': {
    en: 'An attachment link contains a temporary token and should not be included in portable exports.',
    tl: 'May pansamantalang token ang link ng dokumento at hindi dapat isama sa portable export.',
  },
  'bdl-ref-external': {
    en: 'A record links to an external entry outside this bundle.',
    tl: 'May rekord na nakaturo sa isang entry sa labas ng bundle na ito.',
  },
  'ips-type': {
    en: 'This summary uses a general clinical bundle format rather than an International Patient Summary header.',
    tl: 'Gumagamit ng karaniwang clinical bundle format ang buod na ito sa halip na International Patient Summary header.',
  },
  'ips-section': {
    en: 'A recommended summary section (allergies, medications, or conditions) is missing.',
    tl: 'May kulang na inirerekomendang seksyon ng buod (allergy, gamot, o kondisyon).',
  },
};

export function formatValidationError(err, lang = 'en') {
  const resolvedLang = resolveLang(lang);
  const code = typeof err === 'object' && err ? String(err.code || '').trim() : '';
  if (code && FHIR_ISSUE_KEY_MAP[code]) {
    return translate(resolvedLang, FHIR_ISSUE_KEY_MAP[code]);
  }
  if (code && FHIR_WARNING_COPY[code]) {
    return FHIR_WARNING_COPY[code][resolvedLang] || FHIR_WARNING_COPY[code].en;
  }
  if (code && FHIR_REQUIRED_PREFIXES.some((prefix) => code.startsWith(prefix))) {
    return translate(resolvedLang, 'errors.fhir.missingRequiredField');
  }
  return translate(resolvedLang, 'errors.fhir.genericValidation');
}
