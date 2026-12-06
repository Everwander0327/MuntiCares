import AccountSetup from '../components/AccountSetup';
import GoogleSignIn from '../components/GoogleSignIn';
import { getFriendlyErrorMessage, isEmailNotConfirmedError, parseAuthUrlError } from '@/lib/errorMessages';
import { useLanguage } from '@/contexts/LanguageContext';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { IMAGES } from '@/lib/images';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import { motion, useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import confetti from 'canvas-confetti';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'react-hot-toast';
import { FormInput, FormCheckbox, BrandLogo, BrandLoader, SlidingGlassPill } from '@/shared/ui';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const FLUID = [0.32, 0.72, 0, 1];
const POST_LOGIN_LOADER_MS = 3600;

function resolveAuthDestination(userRole, redirectTarget) {
  if (redirectTarget && (userRole === 'patient' || !redirectTarget.startsWith('/patient') || userRole === 'admin')) {
    return redirectTarget;
  }
  if (userRole === 'patient') return '/patient/dashboard';
  if (userRole === 'provider') return '/provider/dashboard';
  if (userRole === 'admin') return '/admin/dashboard';
  return '/';
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'At least 6 characters').max(16, 'Maximum 16 characters'),
  remember: z.boolean().optional(),
});

const registerSchema = z.object({
  fullName: z.string().min(2, 'Enter your full name').regex(/^[a-zA-Z\s'-]+$/, 'Letters only'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'At least 6 characters').max(16, 'Maximum 16 characters'),
  confirmPassword: z.string().max(16, 'Maximum 16 characters'),
  privacyAccepted: z.literal(true, { message: 'Please accept the privacy notice to continue.' }),
}).refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

const getPasswordStrength = (password) => {
  let score = 0;
  if (!password) return 0;
  if (password.length >= 6) score++;
  if (password.length >= 10) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return score;
};

const strengthLabels = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
const strengthColors = ['', 'bg-red-400', 'bg-orange-400', 'bg-yellow-400', 'bg-lime-400', 'bg-green-400'];

const PasswordToggle = ({ show, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    className="-mr-2 flex h-11 w-11 items-center justify-center rounded-xl text-tertiary transition-colors hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
    tabIndex={-1}
    aria-label={show ? 'Hide password' : 'Show password'}
  >
    {show ? <EyeSlash className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
  </button>
);

const AuthPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const redirectTarget = searchParams.get('redirect') || location.state?.from?.pathname;

  const { user, login, register, setPassword, profileError, retryProfile, logout } = useAuth();
  const { language, t } = useLanguage();
  const [signupEmail, setSignupEmail] = useState(null);
  const [mode, setMode] = useState(location.pathname === '/register' ? 'register' : 'login');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [shake, setShake] = useState(false);
  const [error, setError] = useState(
    () =>
      (location.state?.error
        ? getFriendlyErrorMessage(location.state.error, { lang: language, context: 'auth' })
        : '') ||
      parseAuthUrlError(window.location.search, window.location.hash, { lang: language })
  );
  const [loading, setLoading] = useState(false);
  const [postLoginDest, setPostLoginDest] = useState(null);
  const [retryingProfile, setRetryingProfile] = useState(false);
  const [pendingSetPassword, setPendingSetPassword] = useState(null);
  const prefersReducedMotion = useReducedMotion();
  const isSubmittingLoginRef = useRef(false);
  const pageRef = useRef(null);
  const bgRef = useRef(null);

  const loginForm = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', remember: true },
  });

  const registerForm = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '', privacyAccepted: false },
  });

  const setPasswordForm = useForm({
    resolver: zodResolver(z.object({ password: z.string().min(6, 'At least 6 characters').max(16, 'Maximum 16 characters') })),
    defaultValues: { password: '' },
  });

  const watchPassword = registerForm.watch('password');

  useEffect(() => {
    setMode(location.pathname === '/register' ? 'register' : 'login');
    const urlError = parseAuthUrlError(location.search, location.hash, { lang: language });
    if (location.state?.error) {
      setError(getFriendlyErrorMessage(location.state.error, { lang: language, context: 'auth' }));
    } else if (urlError) {
      setError(urlError);
    }
  }, [location.pathname, location.search, location.hash, location.state?.error, language]);

  useEffect(() => {
    if (user?.role && !user.setup_pending && !isSubmittingLoginRef.current && !postLoginDest) {
      navigate(resolveAuthDestination(user.role, redirectTarget), { replace: true });
    }
  }, [user, navigate, redirectTarget, postLoginDest]);

  useEffect(() => {
    if (!postLoginDest) return;
    const delayMs = prefersReducedMotion ? 250 : POST_LOGIN_LOADER_MS;
    const timer = setTimeout(() => {
      isSubmittingLoginRef.current = false;
      navigate(postLoginDest, { replace: true });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [postLoginDest, navigate, prefersReducedMotion]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (mode === 'login') {
        loginForm.setFocus('email');
      } else if (mode === 'register') {
        registerForm.setFocus('fullName');
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [mode]);

  useGSAP(
    () => {
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const ctx = gsap.context(() => {
        if (bgRef.current) {
          gsap.fromTo(
            bgRef.current,
            { scale: isMobile ? 1.0 : 1.05, opacity: 0.7 },
            {
              scale: 1.0,
              opacity: 1,
              duration: isMobile ? 0.8 : 1.4,
              ease: 'power2.out',
            }
          );
        }
      }, pageRef);
      return () => ctx.revert();
    },
    { scope: pageRef }
  );

  const handleLogin = async (data) => {
    setError('');
    setLoading(true);
    isSubmittingLoginRef.current = true;
    try {
      const res = await login({ email: data.email, password: data.password, remember: data.remember ?? true });
      if (res?.requiresPasswordSet) {
        isSubmittingLoginRef.current = false;
        setPendingSetPassword(res.email);
        toast('First-time login: please set your password.');
        return;
      }
      if (res?.setup_pending || !res?.role) {
        isSubmittingLoginRef.current = false;
        return;
      }
      toast.success('Signed in successfully!');
      setPostLoginDest(resolveAuthDestination(res.role, redirectTarget));
    } catch (err) {
      isSubmittingLoginRef.current = false;
      const message = getFriendlyErrorMessage(err, { lang: language, context: 'login' });
      if (isEmailNotConfirmedError(err)) setSignupEmail(data.email.trim().toLowerCase());
      setError(message);
      toast.error(message);
      setShake(true);
      setTimeout(() => setShake(false), 500);
    } finally {
      setLoading(false);
    }
  };

  const handleSetPassword = async (data) => {
    setError('');
    setLoading(true);
    try {
      await setPassword({ email: pendingSetPassword, password: data.password });
      toast.success('Password set! You can now sign in.');
      setPendingSetPassword(null);
    } catch (err) {
      const message = getFriendlyErrorMessage(err, { lang: language, context: 'reset' });
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (data) => {
    setError('');
    setLoading(true);
    try {
      const result = await register({
        email: data.email,
        password: data.password,
        fullName: data.fullName,
        role: 'patient',
        privacyAcceptedAt: new Date().toISOString(),
      });
      confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
      if (result?.needsConfirmation) {
        setSignupEmail(data.email.trim().toLowerCase());
        toast.success('Check your email for the verification code.');
      } else {
        toast.success('Account created! You can now sign in.');
      }
      setMode('login');
      setError('');
    } catch (err) {
      const message = getFriendlyErrorMessage(err, { lang: language, context: 'register' });
      setError(message);
      toast.error(message);
      setShake(true);
      setTimeout(() => setShake(false), 500);
    } finally {
      setLoading(false);
    }
  };

  const strength = getPasswordStrength(watchPassword);

  const formContent = (isLogin) => {
    if (pendingSetPassword) {
      return (
        <motion.div
          key="set-password"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.35, ease: FLUID }}
          className="space-y-4"
        >
          <div className="text-center mb-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Set Your Password</h3>
            <p className="text-xs text-tertiary mt-1">
              First-time login for <span className="font-semibold text-slate-700 dark:text-slate-300">{pendingSetPassword}</span>
            </p>
          </div>
          <form className="space-y-3" onSubmit={setPasswordForm.handleSubmit(handleSetPassword)}>
            <FormInput
              label="New Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              maxLength={16}
              placeholder="••••••••"
              className="!py-2.5"
              error={setPasswordForm.formState.errors.password?.message}
              rightElement={<PasswordToggle show={showPassword} onToggle={() => setShowPassword(!showPassword)} />}
              {...setPasswordForm.register('password')}
            />
            {error && (
              <div className="bg-danger/10 text-danger dark:text-danger-dark p-3 rounded-xl text-xs font-medium text-center ring-1 ring-red-500/20">{error}</div>
            )}
            <button
              type="submit"
              disabled={loading}
              className={`neu-btn-primary w-full py-3.5 rounded-xl text-sm font-bold text-white shadow-md cursor-pointer ${loading ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              {loading ? 'Setting password...' : 'Set Password'}
            </button>
            <button
              type="button"
              onClick={() => { setPendingSetPassword(null); setError(''); }}
              className="w-full text-xs text-tertiary hover:text-slate-600 dark:hover:text-slate-300 font-medium transition-colors"
            >
              Use a different account
            </button>
          </form>
        </motion.div>
      );
    }

    if (isLogin) {
      return (
        <motion.div
          key="login"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: FLUID }}
        >
          <form className="space-y-3.5" onSubmit={loginForm.handleSubmit(handleLogin)}>
            <FormInput
              label="Email Address"
              type="email"
              autoComplete="email"
              placeholder="juan.delacruz@example.com"
              className="!py-2.5"
              error={loginForm.formState.errors.email?.message}
              {...loginForm.register('email')}
            />

            <FormInput
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              maxLength={16}
              placeholder="••••••••"
              className="!py-2.5"
              error={loginForm.formState.errors.password?.message}
              rightElement={<PasswordToggle show={showPassword} onToggle={() => setShowPassword(!showPassword)} />}
              {...loginForm.register('password')}
            />

            <div className="min-h-[2.5rem] flex items-center justify-between text-xs">
              <FormCheckbox label="Remember me" labelClassName="text-slate-800 dark:text-slate-200" {...loginForm.register('remember')} />
              <button
                type="button"
                onClick={() => navigate('/reset-password')}
                className="text-xs text-link font-bold hover:underline transition-all cursor-pointer"
              >
                Forgot Password?
              </button>
            </div>

            {error && (
              <div className="bg-danger/10 text-danger dark:text-danger-dark p-3 rounded-xl text-xs font-medium text-center ring-1 ring-red-500/20">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`neu-btn-primary w-full py-3 rounded-xl text-sm font-bold text-white shadow-md cursor-pointer active:scale-[0.99] transition-all ${loading ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </motion.div>
      );
    }

    return (
      <motion.div
        key="register"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: FLUID }}
      >
        <form className="space-y-3.5" onSubmit={registerForm.handleSubmit(handleRegister)}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <FormInput
              label="Full Name"
              autoComplete="name"
              placeholder="Juan Dela Cruz"
              className="!py-2.5"
              error={registerForm.formState.errors.fullName?.message}
              {...registerForm.register('fullName')}
            />
            <FormInput
              label="Email Address"
              type="email"
              autoComplete="email"
              placeholder="juan@example.com"
              className="!py-2.5"
              error={registerForm.formState.errors.email?.message}
              {...registerForm.register('email')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <FormInput
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              maxLength={16}
              placeholder="••••••••"
              className="!py-2.5"
              error={registerForm.formState.errors.password?.message}
              rightElement={<PasswordToggle show={showPassword} onToggle={() => setShowPassword(!showPassword)} />}
              {...registerForm.register('password')}
            />
            <FormInput
              label="Confirm Password"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              maxLength={16}
              placeholder="••••••••"
              className="!py-2.5"
              error={registerForm.formState.errors.confirmPassword?.message}
              rightElement={<PasswordToggle show={showConfirmPassword} onToggle={() => setShowConfirmPassword(!showConfirmPassword)} />}
              {...registerForm.register('confirmPassword')}
            />
          </div>

          <div className="min-h-[2.5rem] flex flex-col justify-center">
            {watchPassword ? (
              <div>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className={`h-1 flex-1 rounded-full transition-all duration-700 ease-fluid ${i <= strength ? strengthColors[strength] : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                    />
                  ))}
                </div>
                <p className={`text-xs font-medium text-right mt-1 ${strength <= 2 ? 'text-red-400' : strength <= 3 ? 'text-yellow-400' : 'text-green-400'
                  }`}>
                  {strengthLabels[strength]}
                </p>
              </div>
            ) : (
              <p className="text-xs text-tertiary">
                Use 6&ndash;16 characters with a mix of letters and numbers.
              </p>
            )}
          </div>

          {error && (
            <div className="bg-danger/10 text-danger dark:text-danger-dark p-3 rounded-xl text-xs font-medium text-center ring-1 ring-red-500/20">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`neu-btn-primary w-full py-3 rounded-xl text-sm font-bold text-white shadow-md cursor-pointer active:scale-[0.99] transition-all ${loading ? 'opacity-70 cursor-not-allowed' : ''}`}
          >
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>
      </motion.div>
    );
  };

  const showSetup = Boolean(signupEmail || user?.setup_pending);

  if (!showSetup && user && !user.role && profileError) {
    const handleRetryProfile = async () => {
      setRetryingProfile(true);
      try {
        await retryProfile?.();
      } finally {
        setRetryingProfile(false);
      }
    };
    return (
      <div className="fixed inset-0 z-50 min-h-[100dvh] w-full flex items-center justify-center bg-surface-page px-4 py-8">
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
              onClick={handleRetryProfile}
              disabled={retryingProfile}
              className="neu-btn-primary flex-1 min-h-11 rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-60 cursor-pointer"
            >
              {retryingProfile ? t('common.actions.loading') : t('common.actions.retry')}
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

  if (!showSetup && (postLoginDest || (user && (!user.role || !user.setup_pending)))) {
    return (
      <div className="fixed inset-0 z-50 min-h-[100dvh] w-full flex flex-col items-center justify-center bg-surface-page px-4 text-center">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: FLUID }}
          className="flex flex-col items-center gap-4 max-w-sm"
        >
          <BrandLoader size={84} loop={!postLoginDest} label="Opening your MuntiCares portal" />
          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-ink dark:text-txt-darkPrimary tracking-tight">
              Opening your portal
            </h1>
            <p className="text-sm text-tertiary">
              Signed in &mdash; preparing your home care dashboard.
            </p>
          </div>
        </motion.div>
      </div>
    );
  }


  return (
    <div ref={pageRef} className="min-h-[100dvh] w-full flex flex-col justify-center">
      {/* 50/50 Desktop Split-Screen Architecture */}
      <div className="w-full flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-[100dvh]">
        
        {/* Left Column: Landing Page Hero Section Content (Theme-Aware, Vertically Centered, Desktop Only) */}
        <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden bg-secondary text-slate-900 dark:bg-slate-950 dark:text-white px-8 pb-8 sm:px-12 sm:pb-12 lg:px-16 lg:pb-16 pt-[calc(6rem+env(safe-area-inset-top,0px))] flex-col justify-center border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800 transition-colors duration-200">
          {/* Cinematic backdrop with theme-aware wash (Exact Hero Section Background) */}
          <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden="true">
            <div ref={bgRef} className="h-full w-full">
              <img
                src={IMAGES.landing.heroWash}
                alt=""
                className="h-full w-full object-cover opacity-60 contrast-105 saturate-110 dark:grayscale dark:mix-blend-luminosity dark:opacity-90 dark:contrast-125"
                loading="eager"
              />
            </div>
            <div className="absolute inset-0 bg-gradient-to-b from-secondary/70 via-white/60 to-white/85 dark:from-slate-950/85 dark:via-slate-950/75 dark:to-slate-900" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(2,6,23,0.06)_75%)] dark:bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(2,6,23,0.55)_75%)]" />
          </div>

          {/* Hero Section Content (Vertically Centered) */}
          <div className="relative z-10 space-y-4 max-w-xl">
            <div className="inline-flex items-center gap-2.5">
              <BrandLogo className="w-8 h-8 shrink-0 drop-shadow-sm" decorative />
              <span className="text-xs sm:text-sm font-extrabold uppercase tracking-widest text-link">
                MuntiCares
              </span>
            </div>
            <p className="font-display font-black text-3xl sm:text-4xl lg:text-5xl text-slate-900 dark:text-white tracking-tight leading-[1.12]">
              Quality home care <br />right at your{' '}
              <span className="text-link">
                doorstep
              </span>
            </p>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 font-medium leading-relaxed max-w-md">
              Connecting Muntinlupa City residents with trusted, verified home care providers &mdash; fast, secure, and patient-first.
            </p>
          </div>
        </div>

        {/* Right Column: Clean Authentication Form */}
        <div className="col-span-1 lg:col-span-6 bg-secondary dark:bg-slate-950 flex items-center justify-center px-4 pb-6 pt-[calc(5.25rem+env(safe-area-inset-top,0px))] sm:px-8 sm:pb-8 sm:pt-[calc(6rem+env(safe-area-inset-top,0px))] lg:px-12 lg:pb-12">
          <div className="w-full max-w-md mx-auto space-y-4 sm:space-y-5">
            
            {showSetup ? <AccountSetup embedded key={signupEmail || user?.id} signupEmail={signupEmail || undefined} onVerified={() => setSignupEmail(null)} onBack={() => setSignupEmail(null)} /> : <>
            {/* Top Switcher: Clean Segment Control */}
            {!pendingSetPassword && (
              <div className="neu-inset flex p-1.5 rounded-2xl gap-1">
                {[
                  { id: 'login', label: 'Login' },
                  { id: 'register', label: 'Register' },
                ].map((tab) => {
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => { setMode(tab.id); setError(''); }}
                      className={`relative flex-1 py-2 rounded-xl text-xs sm:text-sm transition-colors cursor-pointer ${
                        active
                          ? 'text-link font-extrabold'
                          : 'text-tertiary font-bold hover:text-txt-primary dark:hover:text-txt-darkPrimary'
                      }`}
                    >
                      {active && <SlidingGlassPill layoutId="auth-mode-pill" />}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Form Container Card */}
            <motion.div
              className={`rounded-2xl sm:rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5 sm:p-7 shadow-xl flex flex-col sm:min-h-[37.5rem] ${
                shake ? 'animate-shake' : ''
              }`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: FLUID }}
            >
              <div className="mb-4">
                <h1 className="font-display font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white tracking-tight">
                  {mode === 'login' ? 'Welcome back' : 'Create an Account'}
                </h1>
                <p className="text-xs sm:text-sm text-tertiary mt-0.5 truncate">
                  {mode === 'login'
                    ? 'Sign in to access your healthcare portal.'
                    : 'Register to connect with verified home care.'}
                </p>
              </div>

              <div className="flex-1">
                {formContent(mode === 'login')}
              </div>

              <div className="mt-auto">
                {!pendingSetPassword && (
                  <GoogleSignIn
                    disabled={loading}
                    privacyAccepted={mode === 'register' ? registerForm.watch('privacyAccepted') : undefined}
                    consentSlot={
                      mode === 'register' ? (
                        <div>
                          <label htmlFor="register-privacy" className="flex cursor-pointer items-start gap-2.5 rounded-lg text-xs leading-snug text-txt-secondary dark:text-txt-darkSecondary">
                            <input
                              id="register-privacy"
                              type="checkbox"
                              aria-invalid={Boolean(registerForm.formState.errors.privacyAccepted)}
                              aria-describedby={
                                registerForm.formState.errors.privacyAccepted ? 'register-privacy-error' : undefined
                              }
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-surface-border accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                              {...registerForm.register('privacyAccepted')}
                            />
                            <span>
                              I agree to MuntiCares storing my details under the{' '}
                              <a href="/privacy" target="_blank" rel="noreferrer" className="font-medium text-link underline decoration-current/40 underline-offset-2 hover:decoration-current">Privacy Notice</a>
                              {' '}and{' '}
                              <a href="/terms" target="_blank" rel="noreferrer" className="font-medium text-link underline decoration-current/40 underline-offset-2 hover:decoration-current">Terms of Service</a>.
                            </span>
                          </label>
                          {registerForm.formState.errors.privacyAccepted && (
                            <p id="register-privacy-error" className="mt-1 text-xs font-medium text-danger dark:text-danger-dark">
                              {registerForm.formState.errors.privacyAccepted.message}
                            </p>
                          )}
                        </div>
                      ) : null
                    }
                  />
                )}

                {!pendingSetPassword && (
                  <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800/80 text-center">
                    <button
                      type="button"
                      onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
                      className="text-xs sm:text-sm font-bold text-link hover:underline transition-colors cursor-pointer"
                    >
                      {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
            </>}
          </div>
        </div>

      </div>
    </div>
  );
};

export default AuthPage;
