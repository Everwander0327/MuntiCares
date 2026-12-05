import React, { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { NotificationBell, MobileNavItem, ProfilePopover, GlobalSearch, clearSearchCache } from '@/shared/navigation';
import { BrandLogo, LiquidGlassSurface } from '@/shared/ui';
import { WeeklyUpdatesModal } from '@/shared/feedback';
import { useTheme } from '@/contexts/ThemeContext';
import {
  SEVEN_DAYS_MS,
  splitWeeklyUpdatesForRole,
  hasUnseenWeeklyUpdates,
  dismissWeeklyUpdates,
} from '@/features/admin/utils/recentEvents';
import { supabase } from '@/lib/supabase';
import {
  SquaresFour,
  MagnifyingGlass,
  FileText,
  Users,
  Briefcase,
  Bell,
  CalendarDots,
  ChatCircle,
  Megaphone,
  User,
  ShieldCheck,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePresence } from '@/contexts/PresenceContext';
import { useProviderOnlineStatus } from '@/features/matching/hooks/useProviderOnlineStatus';
import { ProviderPresenceBadge } from '@/features/matching/components/ProviderOnlineToggle';
import { liveUserRowToAction } from './liveUserSync';
import toast from 'react-hot-toast';

const DashboardLayoutContext = createContext(false);

const SidebarPortalTooltip = ({ tooltip, label }) =>
  createPortal(
    <AnimatePresence>
      {tooltip && (
        <span style={tooltip} className="fixed z-popover -translate-y-1/2 pointer-events-none">
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, x: -6, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -4, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="block whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
          >
            {label}
          </motion.span>
        </span>
      )}
    </AnimatePresence>,
    document.body
  );

const formatBadgeCount = (count) => {
  if (count > 99) return '99+';
  return String(count).padStart(2, '0');
};

const SidebarItem = ({ icon, label, to, active, onClick, badge, badgeTone = 'primary', collapsed }) => {
  const [tooltip, setTooltip] = useState(null);
  useEffect(() => {
    if (!collapsed) setTooltip(null);
  }, [collapsed]);
  const showTooltip = (event) => {
    if (!collapsed || !window.matchMedia('(min-width: 1024px)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTooltip({ left: rect.right + 10, top: rect.top + rect.height / 2 });
  };
  const badgeToneClass =
    badgeTone === 'warning'
      ? 'bg-warning text-white dark:bg-warning-dark dark:text-ink'
      : 'bg-primary text-on-primary';

  return (<>
  <Link
    to={to}
    onClick={(event) => { setTooltip(null); onClick?.(event); }}
    aria-label={label}
    aria-current={active ? 'page' : undefined}
    onMouseEnter={showTooltip}
    onMouseLeave={() => setTooltip(null)}
    onFocus={showTooltip}
    onBlur={() => setTooltip(null)}
    onKeyDown={(event) => { if (event.key === 'Escape') setTooltip(null); }}
    className={`group flex items-center gap-3 min-h-[2.5rem] px-[0.6875rem] py-2 rounded-xl relative overflow-hidden transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
      active
        ? 'text-link font-bold'
        : 'text-txt-secondary dark:text-txt-darkSecondary hover:text-txt-primary dark:hover:text-txt-darkPrimary hover:bg-ink/[0.045] dark:hover:bg-white/[0.07]'
    }`}
  >
    {active && (
      <motion.span
        layoutId="sidebar-active-tint"
        transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
        aria-hidden="true"
        className="mc-liquid-glass-active-pill absolute inset-0 rounded-xl pointer-events-none"
      />
    )}
    <span className="relative z-10 flex items-center justify-center shrink-0">
      {React.cloneElement(icon, {
        className: 'w-[1.125rem] h-[1.125rem] shrink-0 transition-transform duration-150 ease-fluid group-hover:scale-105 group-active:scale-95',
        weight: active ? 'fill' : 'regular',
        'aria-hidden': true,
      })}
      {badge > 0 && (
        <span
          aria-hidden="true"
          className={`hidden lg:flex absolute -top-1.5 -right-2 min-w-[1rem] h-[1rem] rounded-md items-center justify-center text-[0.625rem] font-extrabold px-1 shadow-sm tabular-nums pointer-events-none transition-[opacity,transform] duration-200 ease-fluid motion-reduce:transition-none ${badgeToneClass} ${
            collapsed ? 'opacity-100 scale-100 delay-100' : 'opacity-0 scale-75'
          }`}
        >
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </span>
    <span
      className={`relative z-10 flex items-center gap-2 min-w-[9rem] flex-1 transition-[opacity,visibility] duration-200 ease-fluid motion-reduce:transition-none ${
        collapsed ? 'lg:opacity-0 lg:invisible lg:pointer-events-none' : 'lg:opacity-100 lg:visible'
      }`}
    >
      <span className={`text-[0.8125rem] flex-1 min-w-0 truncate ${active ? 'font-bold' : 'font-semibold'}`}>{label}</span>
      {badge > 0 && (
        <span className={`min-w-[1.5rem] h-[1.375rem] rounded-md flex items-center justify-center text-[0.6875rem] font-extrabold px-1.5 shrink-0 tabular-nums ${badgeToneClass}`}>
          {formatBadgeCount(badge)}
        </span>
      )}
    </span>
  </Link>
  {collapsed && <SidebarPortalTooltip tooltip={tooltip} label={label} />}
  </>);
};

const DashboardLayout = ({ children, role = 'patient' }) => {
  const isInsidePersistentLayout = useContext(DashboardLayoutContext);

  // If already inside the Persistent Dashboard Shell, just pass through the children
  // so existing page components don't duplicate the shell or re-mount layout.
  if (isInsidePersistentLayout) {
    return <>{children || <Outlet />}</>;
  }

  return (
    <DashboardLayoutContext.Provider value={true}>
      <DashboardShell role={role}>
        {children || <Outlet />}
      </DashboardShell>
    </DashboardLayoutContext.Provider>
  );
};

const DashboardShell = ({ children, role = 'patient' }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [unreadMsgCount, setUnreadMsgCount] = useState(0);
  const [profileTooltip, setProfileTooltip] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { t, formatDate, translateRole } = useLanguage();
  const { user: authUser, logout, updateUser } = useAuth();
  const presence = usePresence();
  const [currentUserProfile, setCurrentUserProfile] = useState(() => authUser);
  const channelRef = useRef(null);
  const latestAuthUserRef = useRef(authUser);
  latestAuthUserRef.current = authUser;

  const [patientProfileReady, setPatientProfileReady] = useState(
    role !== 'patient' && role !== 'provider'
  );
  const [weeklyModalOpen, setWeeklyModalOpen] = useState(false);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyUpdates, setWeeklyUpdates] = useState({ events: [], announcements: [], allItems: [] });
  const autoCheckedUserRef = useRef(null);

  useEffect(() => {
    if (role !== 'patient' && role !== 'provider') {
      setPatientProfileReady(true);
      return;
    }
    if (!authUser?.id) return;

    if (role === 'patient') {
      supabase
        .from('patients')
        .select('is_profile_complete')
        .eq('user_id', authUser.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (!error && (!data || !data.is_profile_complete)) {
            navigate('/patient/onboarding', { replace: true });
          } else {
            setPatientProfileReady(true);
          }
        });
      return;
    }

    let deferred = false;
    try {
      deferred = Boolean(
        window.sessionStorage.getItem(`mc_provider_onboarding_deferred:${authUser.id}`)
      );
    } catch {
      deferred = false;
    }

    supabase
      .from('providers')
      .select('is_profile_complete')
      .eq('user_id', authUser.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error && (!data || !data.is_profile_complete) && !deferred) {
          navigate('/provider/onboarding', { replace: true });
        } else {
          setPatientProfileReady(true);
        }
      });
  }, [role, authUser?.id, navigate]);

  // Keep local user profile fresh and subscribe to Supabase users changes
  useEffect(() => {
    setCurrentUserProfile(authUser);
  }, [authUser]);

  useEffect(() => {
    if (!authUser?.id) return;

    // A realtime UPDATE that lands while the fetch below is still in flight is newer
    // than the row that fetch resolves with, so the fetch must not merge over it.
    let sawRealtimeUpdate = false;
    // This effect re-runs while an earlier fetch is still in flight; a superseded run
    // must not write to the profile either.
    let active = true;

    const fetchLiveUser = async () => {
      const { data, error } = await supabase
        .from('users')
        .select('full_name, avatar_url, role, is_banned')
        .eq('id', authUser.id)
        .maybeSingle();

      if (!active) return;
      if (error) {
        toast.error(t('nav.profileRefreshError'));
        return;
      }
      if (sawRealtimeUpdate) return;

      if (data) {
        const action = liveUserRowToAction(data);
        if (action.signOut) {
          clearSearchCache();
          await logout();
          navigate('/login', { replace: true });
          return;
        }
        setCurrentUserProfile(prev => ({ ...prev, ...data }));
        if (data.avatar_url !== latestAuthUserRef.current?.avatar_url || data.full_name !== latestAuthUserRef.current?.full_name) {
          updateUser?.(data);
        }
      }
    };

    fetchLiveUser();

    // Subscribe to postgres changes for the current user's profile
    const userChannel = supabase
      .channel(`live-user-${authUser.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${authUser.id}` }, payload => {
        if (payload?.new) {
          sawRealtimeUpdate = true;
          const action = liveUserRowToAction(payload.new);
          if (action.signOut) {
            clearSearchCache();
            logout();
            navigate('/login', { replace: true });
            return;
          }
          setCurrentUserProfile(prev => ({ ...prev, ...payload.new }));
          updateUser?.({
            full_name: payload.new.full_name,
            avatar_url: payload.new.avatar_url,
          });
        }
      })
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(userChannel);
    };
  }, [authUser?.id, updateUser, logout, navigate, t]);

  const toggleDesktopCollapse = () => {
    setProfileTooltip(null);
    setIsDesktopCollapsed((collapsed) => !collapsed);
  };

  const patientLinks = [
    { icon: <SquaresFour />, label: t('nav.patient.dashboard'), shortLabel: t('nav.patient.dashboardShort'), primary: true, to: '/patient/dashboard', group: 'main', mobile: true },
    { icon: <MagnifyingGlass />, label: t('nav.patient.providers'), shortLabel: t('nav.patient.providersShort'), to: '/patient/providers', group: 'main', mobile: true },
    { icon: <FileText />, label: t('nav.patient.requests'), shortLabel: t('nav.patient.requestsShort'), badgeKey: 'requests', badgeTone: 'warning', to: '/patient/requests', group: 'main', mobile: true },
    { icon: <ChatCircle />, label: t('nav.patient.messages'), shortLabel: t('nav.patient.messagesShort'), badgeKey: 'messages', badgeTone: 'primary', to: '/patient/messages', group: 'main', mobile: true },
    { icon: <ShieldCheck />, label: t('nav.patient.consent'), shortLabel: t('nav.patient.consent'), to: '/patient/consent', group: 'account', mobile: false },
    { icon: <User />, label: t('nav.patient.profile'), shortLabel: t('nav.patient.profileShort'), to: '/patient/profile', group: 'account', mobile: true },
    { icon: <SlidersHorizontal />, label: t('nav.patient.settings'), shortLabel: t('nav.patient.settings'), to: '/patient/settings', group: 'account', mobile: false },
  ];

  const providerLinks = [
    { icon: <SquaresFour />, label: t('nav.provider.dashboard'), shortLabel: t('nav.provider.dashboardShort'), primary: true, to: '/provider/dashboard', group: 'main', mobile: true },
    { icon: <Bell />, label: t('nav.provider.requests'), shortLabel: t('nav.provider.requestsShort'), badgeKey: 'requests', badgeTone: 'warning', to: '/provider/requests', group: 'main', mobile: true },
    { icon: <Users />, label: t('nav.provider.patients'), shortLabel: t('nav.provider.patientsShort'), to: '/provider/patients', group: 'main', mobile: true },
    { icon: <CalendarDots />, label: t('nav.provider.schedule'), shortLabel: t('nav.provider.scheduleShort'), to: '/provider/schedule', group: 'main', mobile: true },
    { icon: <ChatCircle />, label: t('nav.provider.messages'), shortLabel: t('nav.provider.messagesShort'), badgeKey: 'messages', badgeTone: 'primary', to: '/provider/messages', group: 'main', mobile: true },
    { icon: <User />, label: t('nav.provider.profile'), shortLabel: t('nav.provider.profile'), to: '/provider/profile', group: 'account', mobile: false },
    { icon: <SlidersHorizontal />, label: t('nav.provider.settings'), shortLabel: t('nav.provider.settings'), to: '/provider/settings', group: 'account', mobile: false },
  ];

  const adminLinks = [
    { icon: <SquaresFour />, label: t('nav.admin.dashboard'), shortLabel: t('nav.admin.dashboardShort'), primary: true, to: '/admin/dashboard', group: 'main', mobile: true },
    { icon: <Users />, label: t('nav.admin.patients'), shortLabel: t('nav.admin.patientsShort'), to: '/admin/patients', group: 'main', mobile: true },
    { icon: <Briefcase />, label: t('nav.admin.providers'), shortLabel: t('nav.admin.providersShort'), to: '/admin/providers', group: 'main', mobile: true },
    { icon: <FileText />, label: t('nav.admin.requests'), shortLabel: t('nav.admin.requestsShort'), badgeKey: 'requests', badgeTone: 'warning', to: '/admin/requests', group: 'main', mobile: true },
    { icon: <Megaphone />, label: t('nav.admin.announcements'), shortLabel: t('nav.admin.announcementsShort'), to: '/admin/announcements', group: 'main', mobile: true },
    { icon: <User />, label: t('nav.admin.profile'), shortLabel: t('nav.admin.profile'), to: '/admin/profile', group: 'account', mobile: false },
    { icon: <SlidersHorizontal />, label: t('nav.admin.settings'), shortLabel: t('nav.admin.settings'), to: '/admin/settings', group: 'account', mobile: false },
  ];

  // Use the actual logged in user data, fallback to dummy info if not available
  const currentRole = currentUserProfile?.role || role;
  const providerOnline = useProviderOnlineStatus({ enabled: currentRole === 'provider' });
  const hasPresenceStatus = currentRole === 'provider' || currentRole === 'patient';
  const currentOnline =
    currentRole === 'provider'
      ? providerOnline.isOnline
      : presence
      ? presence.isSelfOnline
      : true;
  const links = currentRole === 'patient' ? patientLinks : currentRole === 'provider' ? providerLinks : adminLinks;
  const mainLinks = links.filter(l => l.group !== 'account');
  const accountLinks = links.filter(l => l.group === 'account');
  const secondaryGroupLabel =
    currentRole === 'provider'
      ? t('nav.sidebar.providerSpace')
      : currentRole === 'admin'
      ? t('nav.sidebar.adminSpace')
      : t('nav.sidebar.patientSpace');

  const getInitials = (name) => {
    if (!name) return 'U';
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
  };

  const userInfo = {
    patient: { name: 'Juan Dela Cruz', initials: 'JD', badge: translateRole('patient') },
    provider: { name: 'Maria Santos', initials: 'MS', badge: translateRole('provider') },
    admin: { name: 'Admin User', initials: 'AD', badge: translateRole('admin') },
  };

  const { reducedMotion } = useTheme();

  const fetchWeeklyUpdates = useCallback(async ({ autoOpen = false } = {}) => {
    if (!authUser?.id || currentRole === 'admin') return;
    setWeeklyLoading(true);
    try {
      const cutoffIso = new Date(Date.now() - SEVEN_DAYS_MS).toISOString();
      const { data, error } = await supabase
        .from('announcements')
        .select('*')
        .gte('created_at', cutoffIso)
        .order('created_at', { ascending: false })
        .limit(30);

      if (error || !data) {
        setWeeklyUpdates({ events: [], announcements: [], allItems: [] });
        return;
      }

      const split = splitWeeklyUpdatesForRole(data, currentRole);
      setWeeklyUpdates(split);

      if (autoOpen && hasUnseenWeeklyUpdates(split.allItems, authUser.id)) {
        setWeeklyModalOpen(true);
      }
    } catch {
      // ignore non-critical weekly digest failure
    } finally {
      setWeeklyLoading(false);
    }
  }, [authUser?.id, currentRole]);

  useEffect(() => {
    if (!authUser?.id) {
      autoCheckedUserRef.current = null;
      return;
    }
    if (currentRole === 'admin' || !patientProfileReady) return;
    if (autoCheckedUserRef.current !== authUser.id) {
      autoCheckedUserRef.current = authUser.id;
      fetchWeeklyUpdates({ autoOpen: true });
    }
  }, [authUser?.id, currentRole, patientProfileReady, fetchWeeklyUpdates]);

  useEffect(() => {
    if (!authUser?.id || currentRole === 'admin') return undefined;

    const handleOpenRequest = () => {
      setWeeklyModalOpen(true);
      fetchWeeklyUpdates({ autoOpen: false });
    };
    window.addEventListener('munticares-open-weekly-updates', handleOpenRequest);

    const channel = supabase
      .channel(`weekly-updates-${currentRole}-${authUser.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'announcements' },
        () => {
          fetchWeeklyUpdates({ autoOpen: true });
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('munticares-open-weekly-updates', handleOpenRequest);
      supabase.removeChannel(channel);
    };
  }, [authUser?.id, currentRole, fetchWeeklyUpdates]);

  const user = {
    name: currentUserProfile?.full_name || userInfo[currentRole]?.name,
    email: currentUserProfile?.email || authUser?.email || '',
    initials: getInitials(currentUserProfile?.full_name) || userInfo[currentRole]?.initials,
    badge: currentUserProfile?.role ? currentUserProfile.role.charAt(0).toUpperCase() + currentUserProfile.role.slice(1) : userInfo[currentRole]?.badge,
    avatar_url: currentUserProfile?.avatar_url || '',
  };

  const fetchCounts = useCallback(async () => {
    if (!authUser) return;
    let pendingQuery = supabase
      .from('requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Pending');
    if (authUser.role !== 'admin') {
      pendingQuery = pendingQuery.eq(authUser.role === 'patient' ? 'patient_id' : 'provider_id', authUser.id);
    }
    const pendingRes = await pendingQuery;
    if (!pendingRes.error) setPendingCount(pendingRes.count || 0);

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: msgData, error: msgError } = await supabase
      .from('messages')
      .select('id, is_read')
      .eq('receiver_id', authUser.id)
      .eq('is_read', false)
      .gte('created_at', yesterday);
    if (!msgError) {
      let readIds = new Set();
      try {
        readIds = new Set(JSON.parse(localStorage.getItem(`read_msgs_${authUser.id}`) || '[]'));
      } catch {}
      const unreadCount = (msgData || []).filter(m => !m.is_read && !readIds.has(m.id)).length;
      setUnreadMsgCount(unreadCount);
    }
  }, [authUser]);

  useEffect(() => {
    fetchCounts();

    if (!authUser) return;

    if (!channelRef.current) {
      channelRef.current = supabase.channel(`layout-counts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    }
    const reqFilter = authUser.role === 'admin'
      ? { event: '*', schema: 'public', table: 'requests' }
      : { event: '*', schema: 'public', table: 'requests', filter: `${authUser.role === 'patient' ? 'patient_id' : 'provider_id'}=eq.${authUser.id}` };
    channelRef.current
      .on('postgres_changes', reqFilter, () => fetchCounts())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `receiver_id=eq.${authUser.id}` }, () => fetchCounts())
      .subscribe();

    const onMessagesRead = () => fetchCounts();
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') fetchCounts(); };
    const onWindowFocus = () => fetchCounts();
    window.addEventListener('messages-read', onMessagesRead);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWindowFocus);

    // Counts also arrive over realtime; this backstop only covers dropped sockets.
    const pollInterval = setInterval(fetchCounts, 15000);

    return () => {
      clearInterval(pollInterval);
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      window.removeEventListener('messages-read', onMessagesRead);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [authUser, fetchCounts]);

  // Hide mobile bottom nav only while typing on a mobile virtual keyboard; keep top bar & bottom nav visible while scrolling
  const [isMobileNavVisible, setIsMobileNavVisible] = useState(true);

  useEffect(() => {
    setIsMobileNavVisible(true);
  }, [location.pathname]);

  useEffect(() => {
    const handleFocusIn = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) {
        setIsMobileNavVisible(false);
      }
    };

    const handleFocusOut = () => {
      setIsMobileNavVisible(true);
    };

    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);

    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const buildMobileLinks = (allLinks) => {
    const mobileEligible = allLinks.filter((l) => l.mobile !== false);
    const primaryIndex = mobileEligible.findIndex(l => l.primary);
    if (primaryIndex === -1) return mobileEligible;
    const primary = mobileEligible[primaryIndex];
    const others = mobileEligible.filter((_, i) => i !== primaryIndex);
    const result = [];
    let idx = 0;
    const maxSlots = Math.min(6, others.length + 1);
    for (let i = 0; i < maxSlots; i++) {
      if (i === 2) {
        result.push(primary);
      } else if (idx < others.length) {
        result.push(others[idx]);
        idx++;
      }
    }
    return result;
  };

  const getBadgeForLink = (link) => {
    if (link.badgeKey === 'requests') return pendingCount;
    if (link.badgeKey === 'messages') return unreadMsgCount;
    return 0;
  };

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <div className="h-[100dvh] bg-surface-page flex overflow-hidden">
        {/* Mobile Sidebar Overlay */}
        <AnimatePresence>
          {isSidebarOpen && (
            <motion.div 
              className="fixed inset-0 bg-slate-900/50 dark:bg-black/50 z-40 lg:hidden backdrop-blur-sm"
              onClick={() => setIsSidebarOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
          )}
        </AnimatePresence>

        {/* Desktop sidebar retains an icon rail when collapsed; icons stay pinned to the rail axis so only width and labels animate. */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-[15rem] ${
            isDesktopCollapsed ? 'lg:w-[4.25rem]' : 'lg:w-[15rem]'
          } ${
            reducedMotion
              ? 'transition-none'
              : 'transition-[width,transform] duration-300 ease-fluid motion-reduce:transition-none'
          } transform ${
            isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:relative lg:h-full lg:translate-x-0 p-2.5 lg:py-3 lg:pl-3 lg:pr-0 overflow-hidden lg:overflow-visible shrink-0 select-none`}
        >
          <div className="relative h-full w-full flex flex-col rounded-[1.5rem] overflow-hidden transform-gpu">
            <LiquidGlassSurface variant="sidebar" />
            {/* Brand Header Row - aligned with floating top bar height */}
            <div className="relative z-10 flex items-center h-[3.5rem] sm:h-[4rem] px-3 border-b border-ink/[0.07] dark:border-white/[0.09] shrink-0 overflow-hidden">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={toggleDesktopCollapse}
                  className="mc-liquid-glass-btn hidden lg:flex w-8 h-8 rounded-xl items-center justify-center text-link cursor-pointer active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  title={t(isDesktopCollapsed ? 'nav.sidebar.expand' : 'nav.sidebar.collapse')}
                  aria-label={t(isDesktopCollapsed ? 'nav.sidebar.expand' : 'nav.sidebar.collapse')}
                  aria-expanded={!isDesktopCollapsed}
                >
                  <BrandLogo variant="glyph" className="w-[1.125rem] h-[1.125rem] text-link" decorative />
                </button>
                <Link
                  to={`/${currentRole}/dashboard`}
                  className={`flex items-center gap-2 shrink-0 whitespace-nowrap transition-[opacity,visibility] duration-200 ease-fluid motion-reduce:transition-none ${
                    isDesktopCollapsed ? 'lg:opacity-0 lg:invisible lg:pointer-events-none' : 'lg:opacity-100 lg:visible'
                  }`}
                >
                  <span className="mc-liquid-glass-btn flex lg:hidden w-8 h-8 rounded-xl items-center justify-center text-link shrink-0">
                    <BrandLogo variant="glyph" className="w-[1.125rem] h-[1.125rem] text-link" decorative />
                  </span>
                  <span className="text-[1.0625rem] font-display font-extrabold text-txt-primary dark:text-txt-darkPrimary tracking-tight">
                    MuntiCares
                  </span>
                </Link>
              </div>
            </div>

            {/* Scrollable Grouped Navigation */}
            <div className="relative z-10 flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto overflow-x-hidden space-y-5 py-3 px-2">
                <div>
                  <p
                    className={`text-[0.625rem] font-extrabold text-tertiary uppercase tracking-widest px-3 whitespace-nowrap overflow-hidden transition-[max-height,opacity,margin] duration-300 ease-fluid motion-reduce:transition-none ${
                      isDesktopCollapsed
                        ? 'max-h-5 mb-1.5 opacity-100 lg:max-h-0 lg:mb-0 lg:opacity-0'
                        : 'max-h-5 mb-1.5 opacity-100'
                    }`}
                  >
                    {t('nav.sidebar.mainMenu')}
                  </p>
                  <nav className="space-y-0.5" aria-label={t('nav.sidebar.mainMenu')}>
                    {mainLinks.map((link) => (
                      <SidebarItem
                        key={link.to}
                        icon={link.icon}
                        label={link.label}
                        to={link.to}
                        active={location.pathname === link.to || location.pathname.startsWith(link.to + '/')}
                        onClick={() => setIsSidebarOpen(false)}
                        badge={getBadgeForLink(link)}
                        badgeTone={link.badgeTone}
                        collapsed={isDesktopCollapsed}
                      />
                    ))}
                  </nav>
                </div>

                {accountLinks.length > 0 && (
                  <div>
                    <div className="relative h-4 mb-1.5 flex items-center">
                      <p
                        className={`text-[0.625rem] font-extrabold text-tertiary uppercase tracking-widest px-3 whitespace-nowrap transition-[opacity,visibility] duration-200 ease-fluid motion-reduce:transition-none ${
                          isDesktopCollapsed ? 'lg:opacity-0 lg:invisible' : 'lg:opacity-100 lg:visible'
                        }`}
                      >
                        {secondaryGroupLabel}
                      </p>
                      <div
                        aria-hidden="true"
                        className={`hidden lg:block absolute inset-x-1 top-0 border-t border-ink/[0.07] dark:border-white/[0.09] transition-opacity duration-200 ease-fluid motion-reduce:transition-none ${
                          isDesktopCollapsed ? 'opacity-100 delay-75' : 'opacity-0'
                        }`}
                      />
                    </div>
                    <nav className="space-y-0.5" aria-label={secondaryGroupLabel}>
                      {accountLinks.map((link) => (
                        <SidebarItem
                          key={link.to}
                          icon={link.icon}
                          label={link.label}
                          to={link.to}
                          active={location.pathname === link.to || location.pathname.startsWith(link.to + '/')}
                          onClick={() => setIsSidebarOpen(false)}
                          badge={getBadgeForLink(link)}
                          badgeTone={link.badgeTone}
                          collapsed={isDesktopCollapsed}
                        />
                      ))}
                    </nav>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom User Profile Footer */}
            <div className="relative z-10 shrink-0 border-t border-ink/[0.07] dark:border-white/[0.09] py-2.5 px-2">
              <Link
                to={`/${currentRole}/profile`}
                onClick={() => {
                  setProfileTooltip(null);
                  setIsSidebarOpen(false);
                }}
                aria-label={`${user.name} — ${t('nav.sidebar.viewProfile')}`}
                onMouseEnter={(event) => {
                  if (!isDesktopCollapsed || !window.matchMedia('(min-width: 1024px)').matches) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setProfileTooltip({ left: rect.right + 10, top: rect.top + rect.height / 2 });
                }}
                onMouseLeave={() => setProfileTooltip(null)}
                onFocus={(event) => {
                  if (!isDesktopCollapsed || !window.matchMedia('(min-width: 1024px)').matches) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setProfileTooltip({ left: rect.right + 10, top: rect.top + rect.height / 2 });
                }}
                onBlur={() => setProfileTooltip(null)}
                onKeyDown={(event) => { if (event.key === 'Escape') setProfileTooltip(null); }}
                className="group flex items-center gap-2.5 p-0.5 rounded-xl transition-colors duration-150 hover:bg-ink/[0.045] dark:hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <div className="relative w-9 h-9 shrink-0">
                  <div className="w-full h-full rounded-full bg-primary/12 dark:bg-primary-400/18 flex items-center justify-center text-link font-black overflow-hidden ring-1 ring-slate-200/80 dark:ring-white/15">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt="" className="w-full h-full object-cover block" />
                    ) : (
                      <span className="text-xs font-black">{user.initials}</span>
                    )}
                  </div>
                  {hasPresenceStatus ? (
                    <ProviderPresenceBadge
                      online={currentOnline}
                      size="xs"
                      className="absolute -bottom-0.5 -right-0.5 ring-2 ring-surface-shell dark:ring-surface-dark"
                    />
                  ) : (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-surface-shell dark:ring-surface-dark"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <div
                  className={`min-w-[9rem] flex-1 overflow-hidden transition-[opacity,visibility] duration-200 ease-fluid motion-reduce:transition-none ${
                    isDesktopCollapsed ? 'lg:opacity-0 lg:invisible lg:pointer-events-none' : 'lg:opacity-100 lg:visible'
                  }`}
                >
                  <p className="text-[0.8125rem] font-bold text-txt-primary dark:text-txt-darkPrimary truncate leading-tight">
                    {user.name}
                  </p>
                  <p className="text-[0.6875rem] font-medium text-tertiary truncate leading-tight mt-0.5">
                    {translateRole(currentRole) || user.badge}
                  </p>
                </div>
              </Link>
              {isDesktopCollapsed && (
                <SidebarPortalTooltip
                  tooltip={profileTooltip}
                  label={`${user.name} · ${translateRole(currentRole) || user.badge}`}
                />
              )}
            </div>
          </div>
        </aside>

        {/* Main Content Column - Sticky Full-Width Top Bar + Open Scrollable Canvas (Option 1) */}
        <div className="flex-1 flex flex-col min-w-0 h-[100dvh] overflow-hidden relative">
          {/* Upper Panel Header - Persistent Floating Liquid Glass Bar */}
          <header
            className="absolute top-[calc(0.625rem+env(safe-area-inset-top,0px))] sm:top-[calc(0.75rem+env(safe-area-inset-top,0px))] left-3 right-3 sm:left-5 sm:right-5 lg:left-6 lg:right-6 h-[3.5rem] sm:h-[4rem] rounded-2xl sm:rounded-[1.25rem] flex items-center justify-between px-3.5 sm:px-5 z-40"
          >
            <LiquidGlassSurface variant="topbar" />
            <div className="relative z-10 flex items-center gap-2.5 sm:gap-3.5 min-w-0">
              <div className="min-w-0">
                <p className="text-sm sm:text-base md:text-lg font-display font-black text-txt-primary dark:text-txt-darkPrimary truncate max-w-[11rem] xs:max-w-[14rem] sm:max-w-none leading-tight">
                  {user.name
                    ? t('nav.header.welcomeNamed', { name: user.name.split(' ')[0] })
                    : t('nav.header.welcome')}
                </p>
                <p className="text-[0.6875rem] sm:text-xs text-txt-secondary dark:text-txt-darkSecondary font-medium truncate">
                  {formatDate(new Date(), { weekday: 'short', month: 'short', day: 'numeric' })}
                </p>
              </div>
            </div>

            {/* Center Working Search / Command Bar */}
            <GlobalSearch
              currentRole={currentRole}
              links={links}
              authUser={authUser}
              onNavigate={(to) => navigate(to)}
              onLogout={async () => {
                clearSearchCache();
                await logout();
                navigate('/login');
              }}
            />

            <div className="relative z-20 flex items-center gap-2 sm:gap-3 shrink-0">
              <NotificationBell />
              <ProfilePopover
                user={user}
                currentRole={currentRole}
                onLogout={async () => {
                  clearSearchCache();
                  await logout();
                  navigate('/login');
                }}
              />
            </div>
          </header>

          {/* Main content gains space when the sidebar collapses to its icon rail. */}
          {(() => {
            const isMessagesPage = location.pathname.includes('/messages');
            return (
              <main
                className={`flex-1 w-full max-w-full flex flex-col ${
                  isMessagesPage
                    ? 'pt-[calc(4.625rem+env(safe-area-inset-top,0px))] sm:pt-[calc(5.25rem+env(safe-area-inset-top,0px))] px-2 sm:px-3 lg:px-3.5 pb-2 sm:pb-3 lg:pb-3.5 overflow-hidden'
                    : 'pt-[calc(4.875rem+env(safe-area-inset-top,0px))] sm:pt-[calc(5.75rem+env(safe-area-inset-top,0px))] px-3.5 sm:px-6 lg:px-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:pb-24 lg:pb-10 overflow-y-auto overflow-x-hidden'
                }`}
              >
                <div className="w-full max-w-full flex-1 flex flex-col h-full min-h-0">
                  {children || <Outlet />}
                </div>
              </main>
            );
          })()}
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <div 
        id="mobile-bottom-nav" 
        style={{
          transform: isMobileNavVisible ? 'translateY(0)' : 'translateY(120%)',
          opacity: isMobileNavVisible ? 1 : 0,
          transition: 'transform 280ms cubic-bezier(0.32, 0.72, 0, 1), opacity 240ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
        className="fixed bottom-0 left-0 right-0 z-50 lg:hidden will-change-transform px-0 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pointer-events-none"
      >
        <nav
          className="mc-bottom-nav"
          style={{ pointerEvents: isMobileNavVisible ? 'auto' : 'none' }}
          aria-label={t('nav.mobile.ariaMain')}
        >
          <LiquidGlassSurface variant="dock" />
          {(() => {
            const mobileLinks = buildMobileLinks(links);
            return mobileLinks.map((link, i) => (
              <MobileNavItem 
                key={link.to}
                icon={link.icon}
                label={link.shortLabel || link.label}
                to={link.to}
                active={location.pathname === link.to || location.pathname.startsWith(link.to + '/')}
                badge={getBadgeForLink(link)}
                prominent={i === 2}
              />
            ));
          })()}
        </nav>
      </div>
      {currentRole !== 'admin' && (
        <WeeklyUpdatesModal
          open={weeklyModalOpen}
          onOpenChange={setWeeklyModalOpen}
          events={weeklyUpdates.events}
          announcements={weeklyUpdates.announcements}
          loading={weeklyLoading}
          onNavigate={(path) => navigate(path)}
          onDontShowAgain={() => {
            dismissWeeklyUpdates(weeklyUpdates.allItems, authUser?.id);
          }}
        />
      )}
    </MotionConfig>
  );
};

export default DashboardLayout;
