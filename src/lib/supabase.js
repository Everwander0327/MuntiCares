import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://your-project.supabase.co';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'your-anon-key';

const SESSION_ONLY_KEY = 'mc_auth_session_only';

const isSessionOnly = () => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(SESSION_ONLY_KEY) === '1';
  } catch {
    return false;
  }
};

export const setAuthPersistence = (remember) => {
  if (typeof window === 'undefined') return;
  try {
    if (remember) {
      window.sessionStorage.removeItem(SESSION_ONLY_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_ONLY_KEY, '1');
    }
  } catch {
    // Ignore storage errors in restricted contexts.
  }
};

// Routes Supabase auth tokens to sessionStorage when "Remember me" is unchecked,
// or localStorage when checked.
export const authStorage = {
  getItem: (key) => {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    if (typeof window === 'undefined') return;
    try {
      if (isSessionOnly()) {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  },
  removeItem: (key) => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
      // GoTrue removes `<storageKey>-code-verifier` right before saving a session.
      if (!key.endsWith('-code-verifier') && !key.endsWith('-user')) {
        window.sessionStorage.removeItem(SESSION_ONLY_KEY);
      }
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  },
};

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { storage: authStorage },
});
