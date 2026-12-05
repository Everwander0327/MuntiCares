import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight } from '@phosphor-icons/react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import { BrandLogo, LiquidGlassSurface } from '@/shared/ui';

const Navbar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  const isActive = (path) => location.pathname === path;

  useBodyScrollLock(isMenuOpen);

  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname]);

  const scrollToFooter = (e) => {
    if (e) e.preventDefault();
    setIsMenuOpen(false);
    requestAnimationFrame(() => {
      const footer = document.querySelector('footer');
      if (footer) footer.scrollIntoView({ behavior: 'smooth' });
      else navigate('/#footer');
    });
  };

  return (
    <>
      {/* Floating Liquid Glass Header */}
      <header className="fixed top-0 left-0 right-0 z-chrome w-full px-3 sm:px-6 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pointer-events-none">
        <div className="pointer-events-auto relative max-w-6xl mx-auto px-3.5 sm:px-5 h-14 sm:h-[3.875rem] rounded-2xl sm:rounded-[1.375rem] flex items-center justify-between transition-colors duration-200">
          <LiquidGlassSurface variant="topbar" />
          {/* MuntiCares Brand Mark */}
          <Link to="/" className="relative z-10 flex items-center gap-2.5 group shrink-0" aria-label="MuntiCares home">
            <motion.div
              className="flex items-center justify-center w-9 h-9"
              whileHover={{ scale: 1.05 }}
              transition={{ type: 'spring', stiffness: 300, damping: 20 }}
            >
              <BrandLogo className="w-9 h-9 drop-shadow-sm" decorative />
            </motion.div>
            <span className="font-display text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight group-hover:text-link dark:group-hover:text-primary-400 transition-colors">
              MuntiCares
            </span>
          </Link>

          {/* Conditional Navigation & Actions */}
          {isAuthPage ? (
            /* Auth Pages State (/login, /register): Clean Minimal Header */
            <div className="relative z-10 flex items-center gap-3 sm:gap-4">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-link dark:hover:text-primary-400 transition-colors px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-900"
              >
                <span>&larr;</span> Back to Home
              </Link>
            </div>
          ) : (
            /* Landing & Public Pages: Full Navigation Links & Actions */
            <>
              {/* Desktop Nav Links */}
              <nav className="relative z-10 hidden md:flex items-center gap-8 text-sm font-semibold">
                <Link
                  to="/"
                  className={`transition-colors duration-150 ${
                    isActive('/')
                      ? 'text-link dark:text-primary-400 font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Home
                </Link>
                <Link
                  to="/patient/providers"
                  className={`transition-colors duration-150 ${
                    isActive('/patient/providers')
                      ? 'text-link dark:text-primary-400 font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Find Providers
                </Link>
                <button
                  type="button"
                  onClick={scrollToFooter}
                  className="cursor-pointer text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors duration-150"
                >
                  About
                </button>
              </nav>

              {/* Desktop Actions */}
              <div className="relative z-10 hidden md:flex items-center gap-3">
                {user ? (
                  <Link
                    to={`/${user.role}/dashboard`}
                    className="neu-btn-primary inline-flex items-center gap-2 text-white px-4 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-all"
                  >
                    Dashboard
                    <ArrowUpRight weight="bold" className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/login"
                      className="inline-flex items-center justify-center font-bold text-xs sm:text-sm text-slate-700 dark:text-slate-200 hover:text-link dark:hover:text-primary-400 px-3.5 py-2 rounded-xl transition-colors"
                    >
                      Login
                    </Link>
                    <Link
                      to="/register"
                      className="neu-btn-primary inline-flex items-center gap-1.5 text-white px-4 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-all"
                    >
                      Get Started
                    </Link>
                  </>
                )}
              </div>

              {/* Mobile Hamburger Button */}
              <div className="relative z-10 md:hidden flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsMenuOpen((v) => !v)}
                  className={`mc-liquid-glass-btn relative w-10 h-10 rounded-xl flex items-center justify-center text-slate-800 dark:text-slate-100 hover:text-link cursor-pointer active:scale-95 ${
                    isMenuOpen ? 'mc-liquid-glass-btn--active text-link' : ''
                  }`}
                  aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
                  aria-expanded={isMenuOpen}
                >
                  <div className="w-5 h-5 flex flex-col justify-center items-center gap-1">
                    <span className={`block h-0.5 w-5 bg-current rounded-full transition-transform duration-300 ${isMenuOpen ? 'rotate-45 translate-y-1.5' : ''}`} />
                    <span className={`block h-0.5 w-5 bg-current rounded-full transition-opacity duration-200 ${isMenuOpen ? 'opacity-0' : 'opacity-100'}`} />
                    <span className={`block h-0.5 w-5 bg-current rounded-full transition-transform duration-300 ${isMenuOpen ? '-rotate-45 -translate-y-1.5' : ''}`} />
                  </div>
                </button>
              </div>
            </>
          )}

        </div>
      </header>

      {/* Compact Mobile Dropdown (Under Floating Header) */}
      <AnimatePresence>
        {isMenuOpen && !isAuthPage && (
          <motion.div
            className="mc-liquid-glass-popover fixed inset-x-3 sm:inset-x-6 top-[calc(4.625rem+env(safe-area-inset-top,0px))] sm:top-[calc(5rem+env(safe-area-inset-top,0px))] max-h-[calc(100dvh-5.375rem-env(safe-area-inset-top,0px))] sm:max-h-[calc(100dvh-5.75rem-env(safe-area-inset-top,0px))] rounded-2xl z-30 md:hidden transform-gpu overflow-y-auto"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="flex flex-col gap-1 px-4 py-3.5">
              <Link
                to="/"
                onClick={() => setIsMenuOpen(false)}
                className={`w-full py-2.5 px-3.5 rounded-xl font-display text-base font-bold transition-all ${
                  isActive('/')
                    ? 'bg-primary/10 text-link font-black'
                    : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                Home
              </Link>
              <Link
                to="/patient/providers"
                onClick={() => setIsMenuOpen(false)}
                className={`w-full py-2.5 px-3.5 rounded-xl font-display text-base font-bold transition-all ${
                  isActive('/patient/providers')
                    ? 'bg-primary/10 text-link font-black'
                    : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                Find Providers
              </Link>
              <button
                type="button"
                onClick={scrollToFooter}
                className="w-full py-2.5 px-3.5 rounded-xl font-display text-base font-bold text-left text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 transition-all cursor-pointer"
              >
                About
              </button>

              <div className="pt-3 mt-1.5 border-t border-slate-200 dark:border-slate-800">
                {user ? (
                  <Link
                    to={`/${user.role}/dashboard`}
                    onClick={() => setIsMenuOpen(false)}
                    className="neu-btn-primary flex items-center justify-center gap-2 py-2.5 min-h-[2.75rem] rounded-xl text-white font-bold text-sm shadow-md cursor-pointer"
                  >
                    Dashboard
                    <ArrowUpRight weight="bold" className="w-4 h-4" />
                  </Link>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to="/login"
                      onClick={() => setIsMenuOpen(false)}
                      className="flex items-center justify-center py-2.5 min-h-[2.75rem] rounded-xl font-bold text-sm text-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-all cursor-pointer border border-slate-200 dark:border-slate-800"
                    >
                      Login
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => setIsMenuOpen(false)}
                      className="neu-btn-primary flex items-center justify-center gap-2 py-2.5 min-h-[2.75rem] rounded-xl text-white font-bold text-sm shadow-md cursor-pointer"
                    >
                      Get Started
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default Navbar;
