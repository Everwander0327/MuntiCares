import { describe, it, expect } from 'vitest';
import {
  getFriendlyErrorMessage,
  isEmailNotConfirmedError,
  isSlotConflictError,
  isActiveBookingConflictError,
  isSessionExpiredError,
  isRateLimitError,
  parseAuthUrlError,
  formatValidationError,
} from './errorMessages';

describe('errorMessages', () => {
  describe('auth & GoTrue errors', () => {
    it('maps invalid login credentials in en and tl', () => {
      expect(getFriendlyErrorMessage({ message: 'Invalid login credentials' }, { lang: 'en', context: 'auth' })).toBe(
        'Invalid email or password.'
      );
      expect(getFriendlyErrorMessage({ message: 'Invalid login credentials' }, { lang: 'tl', context: 'auth' })).toBe(
        'Mali ang email o password.'
      );
    });

    it('detects email not confirmed', () => {
      const err = { code: 'email_not_confirmed', message: 'Email not confirmed' };
      expect(isEmailNotConfirmedError(err)).toBe(true);
      expect(getFriendlyErrorMessage(err, { lang: 'en' })).toContain('Confirm your email address first');
      expect(getFriendlyErrorMessage(err, { lang: 'tl' })).toContain('Kumpirmahin muna');
    });

    it('maps already registered, weak password, same password, and rate limits', () => {
      expect(getFriendlyErrorMessage({ message: 'User already registered' }, { lang: 'en' })).toContain('already exists');
      expect(getFriendlyErrorMessage({ code: 'weak_password', message: 'Password should be at least 6 characters' }, { lang: 'en' })).toContain('stronger password');
      expect(getFriendlyErrorMessage({ message: 'New password should be different from the old password.' }, { lang: 'tl' })).toContain('iba ang bagong password');

      const rateErr = { status: 429, message: 'For security purposes, you can only request this after 45 seconds.' };
      expect(isRateLimitError(rateErr)).toBe(true);
      expect(getFriendlyErrorMessage(rateErr, { lang: 'en', context: 'auth' })).toContain('Too many attempts');
      expect(getFriendlyErrorMessage(rateErr, { lang: 'tl', context: 'booking' })).toContain('Masyadong maraming request');
    });

    it('parses auth URL errors for OAuth and password reset links', () => {
      expect(parseAuthUrlError('?error=access_denied', '')).toContain('cancelled');
      expect(parseAuthUrlError('', '#error=server_error', { lang: 'tl' })).toContain('Hindi nakumpleto');
      expect(parseAuthUrlError('', '#error=access_denied&error_code=otp_expired', { lang: 'en', context: 'reset' })).toContain('expired');
      expect(parseAuthUrlError('', '#error=invalid_request', { lang: 'tl', context: 'reset' })).toContain('Hindi wasto');
      expect(parseAuthUrlError('', '')).toBe('');
    });
  });

  describe('Postgres SQLSTATE, triggers & RPCs', () => {
    it('detects slot conflicts (23P01 & RPC)', () => {
      const err = { code: '23P01', message: 'conflicting key value violates exclusion constraint "requests_active_slot_exclude"' };
      expect(isSlotConflictError(err)).toBe(true);
      expect(getFriendlyErrorMessage(err, { lang: 'en' })).toContain('just booked by someone else');
      expect(getFriendlyErrorMessage(err, { lang: 'tl' })).toContain('Kaka-book lang');
      expect(getFriendlyErrorMessage({ error: 'slot_conflict', message: 'Cannot extend duration: conflicts with another scheduled visit.' }, { lang: 'en' })).toContain('overlaps');
    });

    it('detects active booking conflict per pair without matching generic 23505', () => {
      const pairErr = { code: '23505', message: 'duplicate key value violates unique constraint "requests_one_live_per_pair"' };
      expect(isActiveBookingConflictError(pairErr)).toBe(true);
      expect(getFriendlyErrorMessage(pairErr, { lang: 'en' })).toContain('active booking');

      const generic23505 = { code: '23505', message: 'duplicate key value violates unique constraint "some_other_key"' };
      expect(isActiveBookingConflictError(generic23505)).toBe(false);
      expect(getFriendlyErrorMessage(generic23505, { lang: 'en' })).toBe('That record already exists.');
    });

    it('maps all common SQLSTATE and PostgREST codes', () => {
      expect(getFriendlyErrorMessage({ code: '23503' }, { lang: 'en' })).toContain('related record');
      expect(getFriendlyErrorMessage({ code: '23502' }, { lang: 'en' })).toContain('required fields');
      expect(getFriendlyErrorMessage({ code: '23514' }, { lang: 'en' })).toContain('not valid');
      expect(getFriendlyErrorMessage({ code: '22P02' }, { lang: 'en' })).toContain('look invalid');
      expect(getFriendlyErrorMessage({ code: '22007' }, { lang: 'tl' })).toContain('maling detalye');
      expect(getFriendlyErrorMessage({ code: '22023', message: 'Choose a valid Monday to Saturday booking date' }, { lang: 'en' })).toContain('Monday through Saturday');
      expect(getFriendlyErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }, { lang: 'en' })).toContain("don't have permission");
      expect(getFriendlyErrorMessage({ code: 'PGRST116' }, { lang: 'en' })).toContain("couldn't find");
      expect(getFriendlyErrorMessage({ code: 'PGRST205' }, { lang: 'en' })).toContain('temporarily unavailable');
      expect(isSessionExpiredError({ code: 'PGRST301', message: 'JWT expired' })).toBe(true);
      expect(getFriendlyErrorMessage({ code: 'PGRST301', message: 'JWT expired' }, { lang: 'en' })).toContain('session expired');
    });

    it('maps consent, document, tracking, and booking RPC messages', () => {
      expect(getFriendlyErrorMessage({ code: '42501', message: 'The patient has not granted access to write visit notes' }, { lang: 'en' })).toContain('Visit Notes');
      expect(getFriendlyErrorMessage({ code: '42501', message: 'Active patient consent is required to export FHIR records' }, { lang: 'tl' })).toContain('aktibong pahintulot');
      expect(getFriendlyErrorMessage({ error: 'session_active_elsewhere', message: 'Tracking is active on another device.' }, { lang: 'en' })).toContain('another device');
      expect(getFriendlyErrorMessage({ code: '22000', message: 'This visit is already closed' }, { lang: 'en' })).toContain('no longer be changed');
    });
  });

  describe('Edge Functions, Storage, Network, WebRTC, Push & Geolocation', () => {
    it('maps Edge Function and Storage errors', () => {
      expect(getFriendlyErrorMessage({ code: 'call_not_found' }, { lang: 'en' })).toContain('call could not be found');
      expect(getFriendlyErrorMessage({ code: 'invalid_subscription' }, { lang: 'en' })).toContain('push notification subscription');
      expect(getFriendlyErrorMessage({ status: 413, message: 'Payload too large' }, { lang: 'en' })).toContain('too large');
      expect(getFriendlyErrorMessage({ status: 415, message: 'Invalid mime type' }, { lang: 'tl' })).toContain('Hindi suportado');
      expect(getFriendlyErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }, { lang: 'en', context: 'storage' })).toContain('upload this file');
    });

    it('maps Geolocation, WebRTC, and Web Push DOMExceptions without leaking dev commands', () => {
      const devLeak = new Error('Live tracking requires HTTPS. If on phone/LAN, restart with "npm run dev:https" or use localhost.');
      const geoMsg = getFriendlyErrorMessage(devLeak, { lang: 'en', context: 'location' });
      expect(geoMsg).not.toContain('npm run dev:https');
      expect(geoMsg).toContain('HTTPS');

      expect(getFriendlyErrorMessage({ code: 1, message: 'User denied Geolocation' }, { lang: 'en', context: 'location' })).toContain('denied');
      expect(getFriendlyErrorMessage({ code: 3, message: 'Timeout' }, { lang: 'tl', context: 'tracking' })).toContain('time out');

      expect(getFriendlyErrorMessage({ name: 'NotAllowedError', message: 'Permission denied' }, { lang: 'en', context: 'media' })).toContain('Camera or microphone permission');
      expect(getFriendlyErrorMessage({ name: 'NotFoundError', message: 'Requested device not found' }, { lang: 'en', context: 'call' })).toContain('No microphone or camera');
      expect(getFriendlyErrorMessage({ name: 'AbortError', message: 'Registration failed - push service error' }, { lang: 'en', context: 'push' })).toContain('push notification subscription');
    });

    it('maps network and timeout errors', () => {
      expect(getFriendlyErrorMessage(new TypeError('Failed to fetch'), { lang: 'en' })).toContain('internet connection');
      expect(getFriendlyErrorMessage({ status: 504, message: 'Gateway Timeout' }, { lang: 'tl' })).toContain('Masyadong matagal');
    });
  });

  describe('technical leak suppression & FHIR validation formatting', () => {
    it('never leaks unrecognized technical error messages', () => {
      const technicalErrors = [
        new Error('TypeError: Cannot read properties of undefined (reading "patient_id")'),
        new Error('Supabase Auth GoTrueApiError: unexpected failure in public.users_auth_user_id_fkey'),
        { code: 'XX000', message: 'ERROR: relation "public.tracking_sessions" does not exist at character 42' },
        { message: 'Edge Function returned a non-2xx status code' },
      ];

      for (const err of technicalErrors) {
        const out = getFriendlyErrorMessage(err, { lang: 'en' });
        expect(out).not.toContain('TypeError');
        expect(out).not.toContain('Supabase');
        expect(out).not.toContain('GoTrue');
        expect(out).not.toContain('public.');
        expect(out).not.toContain('tracking_sessions');
        expect(out).not.toContain('non-2xx');
      }

      expect(getFriendlyErrorMessage(new Error('weird internal crash'), { lang: 'en', fallback: 'Custom safe fallback' })).toBe(
        'Custom safe fallback'
      );
    });

    it('formats FHIR validation issues in plain language without regex leaks', () => {
      const resIdIssue = { code: 'res-id', path: 'Bundle.entry[0].resource.id', message: 'Invalid FHIR id "bad id". Must match [A-Za-z0-9-.]{1,64}.' };
      const formatted = formatValidationError(resIdIssue, 'en');
      expect(formatted).not.toContain('[A-Za-z0-9');
      expect(formatted).toContain('64 characters');
      expect(formatValidationError({ code: 'comp-author', path: 'Bundle.entry[0].resource.author' }, 'tl')).toContain('kulang');
      expect(formatValidationError({ code: 'obs-ucum', path: 'Bundle.entry[0].resource.valueQuantity.system' }, 'en')).not.toContain('unitsofmeasure');
      expect(formatValidationError({ code: 'unknown-code' }, 'en')).toContain('formatting issue');
    });
  });
});
