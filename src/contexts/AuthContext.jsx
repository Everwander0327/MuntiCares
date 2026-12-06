import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase, setAuthPersistence } from '../lib/supabase';
import { clearPushToken } from '@/lib/pushNotifications';
import { buildAuthUser } from './authProfile';
import { buildAuthRedirect } from '@/lib/authRedirect';
import { getFriendlyErrorMessage, isEmailNotConfirmedError } from '@/lib/errorMessages';

const defaultAuthValue = {
  user: null,
  authInitialized: false,
  profileError: false,
  retryProfile: async () => null,
  login: async () => {},
  register: async () => {},
  setPassword: async () => {},
  logout: () => {},
  updateUser: () => {},
};

const AuthContext = createContext(defaultAuthValue);

export const useAuth = () => useContext(AuthContext) || defaultAuthValue;

const safeSignOut = async () => {
  if (!supabase?.auth?.signOut) return;
  try {
    const res = await supabase.auth.signOut();
    if (res?.error) {
      await supabase.auth.signOut({ scope: 'local' });
    }
  } catch (err) {
    console.warn('[auth] Error signing out:', err);
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore secondary local cleanup failure.
    }
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [profileError, setProfileError] = useState(false);
  const sessionRef = useRef(null);
  const inFlightProfileRef = useRef({ id: null, promise: null });

  const fetchUserProfile = useCallback(async (authUser, { force = false } = {}) => {
    if (!authUser?.id) return null;
    if (!force && inFlightProfileRef.current.id === authUser.id && inFlightProfileRef.current.promise) {
      return inFlightProfileRef.current.promise;
    }

    const request = (async () => {
      try {
        const [
          { data: profile, error },
          { data: setupReady, error: setupError },
          { data: passwordSet },
          { data: roleSelected },
        ] = await Promise.all([
          supabase
            .from('users')
            .select('id, email, full_name, role, avatar_url, is_banned')
            .eq('id', authUser.id)
            .maybeSingle(),
          supabase.rpc('account_setup_ready'),
          supabase.rpc('account_setup_password_set'),
          supabase.rpc('account_role_selected'),
        ]);

        if (error) {
          console.warn('[auth] Failed to fetch user profile:', error.message);
          setProfileError(true);
          // Keep role unknown so ProtectedRoute/AuthPage show a retry/spinner instead of
          // redirecting a provider into the patient dashboard on a transient outage.
          return buildAuthUser(authUser, null, true);
        }

        if (profile?.is_banned) {
          setProfileError(false);
          await safeSignOut();
          return null;
        }

        // The auth identity survives an admin "permanent delete" that only removed the
        // public.users row. Fail closed: sign out rather than synthesizing a patient.
        if (!profile) {
          console.warn('[auth] No user profile found; signing out.');
          setProfileError(false);
          await safeSignOut();
          return null;
        }

        if (setupError) {
          console.warn('[auth] Failed to check account setup state:', setupError.message);
          setProfileError(true);
          return buildAuthUser(authUser, null, true);
        }

        // Role comes from the database only. auth.users.user_metadata is writable by
        // the account owner through supabase.auth.updateUser(), so trusting it lets
        // anyone grant themselves provider or admin UI.
        setProfileError(false);
        return {
          ...buildAuthUser(authUser, profile),
          setup_pending: setupReady !== true,
          setup_password_set: passwordSet === true,
          setup_role_selected: roleSelected === true,
        };
      } catch (e) {
        console.warn('[auth] Exception fetching profile:', e);
        setProfileError(true);
        return buildAuthUser(authUser, null, true);
      }
    })();

    inFlightProfileRef.current = { id: authUser.id, promise: request };
    try {
      return await request;
    } finally {
      if (inFlightProfileRef.current.promise === request) {
        inFlightProfileRef.current = { id: null, promise: null };
      }
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    // Use onAuthStateChange as the single source of truth for session lifecycle.
    // Defer any database queries with setTimeout(..., 0) to avoid Supabase GoTrue lock deadlocks.
    let subscription = null;
    if (supabase?.auth?.onAuthStateChange) {
      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (!isMounted) return;

        sessionRef.current = session;

        if (session?.user) {
          // Render continuity while the profile query runs. The role stays unknown
          // until public.users confirms it — user_metadata.role is client-writable.
          const quickUser = {
            id: session.user.id,
            email: session.user.email,
            role: null,
            full_name: session.user.user_metadata?.full_name || '',
            avatar_url: session.user.user_metadata?.avatar_url || '',
            is_banned: false,
          };
          setUser((prev) => (prev?.id === session.user.id ? prev : quickUser));
          setAuthInitialized(true);

          const sessionAtFetch = session;
          setTimeout(async () => {
            if (!isMounted) return;
            // The session may have changed (sign-out / different account) while the
            // profile query was in flight. Dropping the stale result prevents a
            // previous user's profile from being committed over the current session.
            if (sessionRef.current?.user?.id !== sessionAtFetch.user.id) return;
            const profile = await fetchUserProfile(session.user);
            if (!isMounted) return;
            if (sessionRef.current?.user?.id !== sessionAtFetch.user.id) return;
            // null means the account is banned and has just been signed out.
            // Never let a transient background error clobber an already-confirmed profile.
            setUser((prev) => {
              if (profile && !profile.role && prev?.id === profile.id && prev?.role) return prev;
              return profile || null;
            });
          }, 0);
        } else {
          setProfileError(false);
          setUser(null);
          setAuthInitialized(true);
        }
      });
      subscription = authListener?.subscription;
    } else {
      setAuthInitialized(true);
    }

    return () => {
      isMounted = false;
      subscription?.unsubscribe?.();
    };
  }, [fetchUserProfile]);

  const login = useCallback(async ({ email, password, remember = true }) => {
    if (!supabase?.auth?.signInWithPassword) {
      throw new Error(getFriendlyErrorMessage(null, { fallbackKey: 'auth.errors.serviceUnavailable' }));
    }

    setAuthPersistence(Boolean(remember));
    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (error) {
      setAuthPersistence(true);
      const code = isEmailNotConfirmedError(error) ? 'email_not_confirmed' : error.code;
      throw Object.assign(new Error(getFriendlyErrorMessage(error, { context: 'login' })), { code });
    }

    sessionRef.current = data.session || sessionRef.current;
    const profile = await fetchUserProfile(data.user);
    if (!profile) {
      throw new Error(getFriendlyErrorMessage(null, { fallbackKey: 'auth.errors.accountUnavailable' }));
    }
    setUser(profile);
    return profile;
  }, [fetchUserProfile]);

  const register = useCallback(async ({ email, password, fullName, role, privacyAcceptedAt }) => {
    if (!supabase?.auth?.signUp) {
      throw new Error(getFriendlyErrorMessage(null, { fallbackKey: 'auth.errors.serviceUnavailable' }));
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        emailRedirectTo: buildAuthRedirect('/login'),
        data: {
          full_name: fullName,
          role: role || 'patient',
          privacy_accepted_at: privacyAcceptedAt || null,
        },
      },
    });

    if (error) {
      throw Object.assign(new Error(getFriendlyErrorMessage(error, { context: 'register' })), { code: error.code });
    }

    // With email confirmation enabled Supabase returns a user with no identities for an
    // address that is already registered instead of an error, to avoid leaking which
    // addresses exist. The caller shows "check your email" for both cases.
    return {
      user: data.user,
      needsConfirmation: !data.session,
    };
  }, []);

  const setPassword = useCallback(async ({ password }) => {
    if (!supabase?.auth?.updateUser) {
      throw new Error(getFriendlyErrorMessage(null, { fallbackKey: 'auth.errors.serviceUnavailable' }));
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      throw Object.assign(new Error(getFriendlyErrorMessage(error, { context: 'reset' })), { code: error.code });
    }
  }, []);

  const logout = useCallback(async () => {
    // Drop this device from the push registry while the session can still authorise it,
    // otherwise a signed-out handset keeps ringing for someone else's consultations.
    await clearPushToken();
    setProfileError(false);
    setUser(null);
    // Onboarding drafts hold contact details and medical notes; they must not
    // survive on a shared device after sign-out.
    try {
      Object.keys(window.localStorage)
        .filter(
          (key) =>
            key.startsWith('mc_onboarding_draft') ||
            key.startsWith('mc_provider_onboarding_draft')
        )
        .forEach((key) => window.localStorage.removeItem(key));
      Object.keys(window.sessionStorage)
        .filter((key) => key.startsWith('mc_provider_onboarding_deferred'))
        .forEach((key) => window.sessionStorage.removeItem(key));
    } catch (err) {
      console.warn('[auth] Could not clear onboarding drafts:', err);
    }
    await safeSignOut();
  }, []);

  const refreshUser = useCallback(async () => {
    const { data: { user: current }, error } = await supabase.auth.getUser();
    if (error || !current) {
      throw Object.assign(
        new Error(getFriendlyErrorMessage(error || 'session_expired', { context: 'auth', fallbackKey: 'auth.errors.sessionExpired' })),
        { code: 'session_expired' }
      );
    }
    const profile = await fetchUserProfile(current, { force: true });
    if (sessionRef.current?.user?.id === current.id) setUser(profile);
    return profile;
  }, [fetchUserProfile]);

  const retryProfile = useCallback(async () => {
    const authUser = sessionRef.current?.user;
    if (!authUser) {
      return refreshUser().catch(() => null);
    }
    const profile = await fetchUserProfile(authUser, { force: true });
    if (sessionRef.current?.user?.id === authUser.id) {
      setUser(profile || null);
    }
    return profile;
  }, [fetchUserProfile, refreshUser]);

  const updateUser = useCallback((updates) => {
    setUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, ...updates };
      return updated;
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('munticares-user-updated'));
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, register, setPassword, logout, updateUser, refreshUser, retryProfile, profileError, authInitialized }}>
      {children}
    </AuthContext.Provider>
  );
};
