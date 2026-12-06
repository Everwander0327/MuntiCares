import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStorage, setAuthPersistence } from './supabase';

const TOKEN_KEY = 'sb-test-auth-token';

const makeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
};

describe('authStorage remember-me persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorage());
    vi.stubGlobal('sessionStorage', makeStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores tokens in localStorage when remember is true', () => {
    setAuthPersistence(true);
    authStorage.setItem(TOKEN_KEY, 'tok-local');

    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('tok-local');
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(authStorage.getItem(TOKEN_KEY)).toBe('tok-local');
  });

  it('stores tokens in sessionStorage and clears localStorage when remember is false', () => {
    window.localStorage.setItem(TOKEN_KEY, 'stale-local');

    setAuthPersistence(false);
    authStorage.setItem(TOKEN_KEY, 'tok-session');

    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('tok-session');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(authStorage.getItem(TOKEN_KEY)).toBe('tok-session');

    // Subsequent token refresh in the same tab stays in sessionStorage.
    authStorage.setItem(TOKEN_KEY, 'tok-refreshed');
    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('tok-refreshed');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('keeps session-only mode when GoTrue clears the code verifier before saving a session', () => {
    setAuthPersistence(false);
    authStorage.removeItem(`${TOKEN_KEY}-code-verifier`);
    authStorage.setItem(TOKEN_KEY, 'tok-session');

    expect(window.sessionStorage.getItem(TOKEN_KEY)).toBe('tok-session');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('clears both storages and resets session-only mode on removeItem', () => {
    setAuthPersistence(false);
    authStorage.setItem(TOKEN_KEY, 'tok-session');
    authStorage.removeItem(TOKEN_KEY);

    expect(authStorage.getItem(TOKEN_KEY)).toBeNull();
    authStorage.setItem(TOKEN_KEY, 'tok-next');
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('tok-next');
  });
});
