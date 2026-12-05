import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import DashboardLayout from '@/layouts/DashboardLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/lib/supabase';
import { initialsAvatar } from '@/lib/avatar';
import { ChatCircle, MagnifyingGlass, X } from '@phosphor-icons/react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChatWindow, ConversationList } from '@/features/chat';
import { useLocation, useNavigate } from 'react-router-dom';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';

const ProviderMessages = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const location = useLocation();
  const navigate = useNavigate();

  const [view, setView] = useState('list');
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [isDesktop, setIsDesktop] = useState(() => 
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [currentUserData, setCurrentUserData] = useState(() =>
    user
      ? {
          id: user.id,
          name: user.full_name || t('provider.messages.defaultProvider'),
          email: user.email,
          avatar_url: user.avatar_url || '',
        }
      : null
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [autoStartVideo, setAutoStartVideo] = useState(false);
  const [autoStartCall, setAutoStartCall] = useState(null);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!user) return;
    setCurrentUserData((prev) =>
      prev?.id === user.id
        ? prev
        : {
            id: user.id,
            name: user.full_name || tRef.current('provider.messages.defaultProvider'),
            email: user.email,
            avatar_url: user.avatar_url || '',
          }
    );
    supabase
      .from('users')
      .select('full_name, email, avatar_url')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {
        if (!data) return;
        setCurrentUserData((prev) => {
          const next = {
            id: user.id,
            name: data.full_name || user.full_name || tRef.current('provider.messages.defaultProvider'),
            email: data.email || user.email,
            avatar_url: data.avatar_url || user.avatar_url || '',
          };
          if (
            prev &&
            prev.id === next.id &&
            prev.name === next.name &&
            prev.email === next.email &&
            prev.avatar_url === next.avatar_url
          ) {
            return prev;
          }
          return next;
        });
      });
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const targetId = params.get('provider') || params.get('partner') || params.get('user');
    if (targetId && currentUserData) {
      const partnerName = params.get('name') || undefined;
      const initialName = partnerName || tRef.current('provider.messages.defaultPatient');
      setSelectedPartner({
        id: targetId,
        name: initialName,
        photoUrl: initialsAvatar(initialName, { background: 'E1F3EA', color: '2C7A55' }),
      });
      supabase
        .from('users')
        .select('full_name, avatar_url')
        .eq('id', targetId)
        .single()
        .then(({ data: partData }) => {
          const resolvedName = partData?.full_name || partnerName || tRef.current('provider.messages.defaultPatient');
          setSelectedPartner({
            id: targetId,
            name: resolvedName,
            photoUrl:
              partData?.avatar_url ||
              initialsAvatar(resolvedName, { background: 'E1F3EA', color: '2C7A55' }),
          });
        })
        .catch(() => {
          setSelectedPartner({
            id: targetId,
            name: initialName,
            photoUrl: initialsAvatar(initialName, { background: 'E1F3EA', color: '2C7A55' }),
          });
        });

      setView('chat');
      const startCallParam = params.get('startCall');
      const startVideoParam = params.get('startVideo');
      const tsParam = params.get('ts');
      const callIdParam = params.get('call');
      if (startCallParam) {
        setAutoStartCall({ active: true, type: startCallParam, ts: tsParam || Date.now(), callId: callIdParam || null });
        if (startCallParam === 'video') setAutoStartVideo(true);
      } else if (startVideoParam === '1') {
        setAutoStartCall({ active: true, type: 'video', ts: tsParam || Date.now(), callId: callIdParam || null });
        setAutoStartVideo(true);
      }
      navigate(location.pathname, { replace: true });
    }
  }, [location.search, currentUserData, location.pathname, navigate]);

  useBodyScrollLock(view === 'chat' && !isDesktop);

  const handleAutoStartCallConsumed = useCallback(() => {
    setAutoStartVideo(false);
    setAutoStartCall(null);
  }, []);

  const handleSelect = (partner) => {
    setSelectedPartner(partner);
    setView('chat');
    setAutoStartVideo(false);
    setAutoStartCall(null);
  };

  const handleBack = () => {
    setView('list');
    setSelectedPartner(null);
    setAutoStartVideo(false);
    setAutoStartCall(null);
  };

  return (
    <>
      <DashboardLayout role="provider">
        {/* ================= UNIFIED MESSENGER CONTAINER (OPTION 1: FOCUSED CLINICAL INBOX) ================= */}
        <div className="flex-1 neu-flat rounded-2xl overflow-hidden flex flex-col lg:flex-row h-full max-h-full min-h-0 border border-slate-200/80 dark:border-white/10 shadow-sm w-full">
          {/* Threads List Pane (Full width on mobile, 320px-360px on desktop) */}
          <div className="w-full lg:w-80 xl:w-[22.5rem] border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/10 flex flex-col h-full bg-surface-shell/40 shrink-0 select-text">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h1 className="font-display font-black text-xl sm:text-2xl text-slate-900 dark:text-white leading-tight">
                    {t('provider.messages.title')}
                  </h1>
                  <span className="text-2xs font-extrabold uppercase tracking-wider text-link block">
                    {t('provider.messages.subtitle')}
                  </span>
                </div>
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  aria-label={t('provider.messages.searchAria')}
                  placeholder={t('provider.messages.searchPlaceholder')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full neu-inset rounded-xl pl-9 pr-8 h-10 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:outline-none placeholder:text-tertiary"
                />
                <MagnifyingGlass className="w-4 h-4 text-primary absolute left-3 z-10 pointer-events-none shrink-0" />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 z-10 text-tertiary hover:text-danger p-1 rounded-lg cursor-pointer"
                    title={t('provider.messages.clearSearch')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 min-h-0">
              <ConversationList
                user={user}
                onSelect={handleSelect}
                searchTerm={searchTerm}
                selectedId={selectedPartner?.id}
              />
            </div>
          </div>

          {/* Desktop Right Chat Pane: Only rendered on desktop to prevent duplicate chat subscriptions */}
          <div className="hidden lg:flex flex-1 flex-col h-full min-w-0 bg-white dark:bg-slate-800/50">
            {isDesktop && (
              selectedPartner && currentUserData ? (
                <ChatWindow
                  key={selectedPartner.id}
                  currentUser={currentUserData}
                  otherUser={selectedPartner}
                  autoStartVideo={autoStartVideo}
                  autoStartCall={autoStartCall}
                  onAutoStartCallConsumed={handleAutoStartCallConsumed}
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-tertiary">
                  <div className="neu-flat w-14 h-14 rounded-2xl flex items-center justify-center mb-3 text-link">
                    <ChatCircle className="w-7 h-7" />
                  </div>
                  <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">{t('provider.messages.emptyTitle')}</h3>
                  <p className="text-xs text-tertiary mt-1 max-w-xs">
                    {t('provider.messages.emptyBody')}
                  </p>
                </div>
              )
            )}
          </div>
        </div>
      </DashboardLayout>

      {/* Mobile-Only Portal: Only rendered when NOT desktop to prevent duplicate chat subscriptions */}
      {!isDesktop && createPortal(
        <AnimatePresence>
          {view === 'chat' && currentUserData && selectedPartner?.id && (
            <motion.div
              initial={{ opacity: 0, scale: 0.99 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-0 z-[60] bg-surface-shell flex flex-col w-screen h-[100dvh] max-h-[100dvh] overflow-hidden"
            >
              <ChatWindow
                key={selectedPartner.id}
                currentUser={currentUserData}
                otherUser={selectedPartner}
                onBack={handleBack}
                autoStartVideo={autoStartVideo}
                autoStartCall={autoStartCall}
                onAutoStartCallConsumed={handleAutoStartCallConsumed}
              />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

export default ProviderMessages;
