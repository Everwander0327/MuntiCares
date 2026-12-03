import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getFriendlyErrorMessage } from '@/lib/errorMessages';
import { BrandLoader } from '@/shared/ui';

const ProtectedRoute = ({ allowedRole }) => {
  const { user, authInitialized, profileError, retryProfile, logout } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const [retrying, setRetrying] = useState(false);

  const spinner = (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 bg-surface-page px-4">
      <BrandLoader size={64} label="Loading your MuntiCares portal" />
      <p className="text-sm font-medium text-tertiary">{t('common.actions.loading')}</p>
    </div>
  );

  // Wait for auth to initialize to prevent flicker / incorrect redirects
  if (!authInitialized) {
    return spinner;
  }

  if (!user) {
    // Not logged in, redirect to login page preserving destination
    const target = location.pathname + location.search;
    return <Navigate to={`/login?redirect=${encodeURIComponent(target)}`} state={{ from: location }} replace />;
  }

  // The role is confirmed from public.users, not client metadata. Until that read
  // returns, redirecting would send a provider to /patient/… and a patient to /null/.
  if (!user.role) {
    if (profileError) {
      const handleRetry = async () => {
        setRetrying(true);
        try {
          await retryProfile?.();
        } finally {
          setRetrying(false);
        }
      };
      return (
        <div className="min-h-[100dvh] flex items-center justify-center bg-surface-page px-4 py-8">
          <div role="alert" className="neu-flat w-full max-w-md rounded-3xl border border-surface-border bg-surface-shell p-6 sm:p-8 text-center space-y-4">
            <h1 className="font-display text-xl font-extrabold text-ink dark:text-txt-darkPrimary">
              {t('common.error.title')}
            </h1>
            <p className="text-sm text-tertiary leading-relaxed">
              {t('errors.generic.network')}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleRetry}
                disabled={retrying}
                className="neu-btn-primary flex-1 min-h-11 rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-60 cursor-pointer"
              >
                {retrying ? t('common.actions.loading') : t('common.actions.retry')}
              </button>
              <button
                type="button"
                onClick={() => logout?.()}
                className="neu-btn flex-1 min-h-11 rounded-xl px-4 py-2.5 text-sm font-bold text-tertiary cursor-pointer"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      );
    }
    return spinner;
  }

  if (user?.is_banned) {
    return (
      <Navigate
        to="/login"
        state={{ error: getFriendlyErrorMessage({ code: 'user_banned' }, { context: 'auth' }) }}
        replace
      />
    );
  }

  if (user.setup_pending) return <Navigate to="/login" replace />;

  // Support allowedRole as string or array
  const allowed = Array.isArray(allowedRole) ? allowedRole : [allowedRole];
  if (allowed[0] && !allowed.includes(user.role)) {
    // If they try to access a route they shouldn't, send them to their own dashboard
    return <Navigate to={`/${user.role}/dashboard`} replace />;
  }

  // Role matches, allow access to the nested routes
  return <Outlet />;
};

export default ProtectedRoute;
