import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { initialsAvatar } from '@/lib/avatar';
import {
  ChatCenteredDots,
  MagnifyingGlass,
  PhoneDisconnect,
  SpinnerGap,
} from '@phosphor-icons/react';
import { motion } from 'framer-motion';
import { usePresence } from '@/contexts/PresenceContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatLocalizedDate, translate } from '@/i18n';
import { fetchRecentCalls, onCallsChanged } from '../lib/callRecords';
import { isMessageDeletedForUser, isMessageUnsent } from '../lib/messageActions';
import { SlidingGlassPill } from '@/shared/ui';

const formatRelativeTime = (dateStr, language = 'en') => {
  if (!dateStr) return '';
  const now = Date.now();
  const date = new Date(dateStr).getTime();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return translate(language, 'chat.list.now');
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHrs < 24) return `${diffHrs}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return formatLocalizedDate(dateStr, language, { month: 'short', day: 'numeric' });
};

const stripLeadingCallMarker = (str) =>
  String(str || '').replace(/^(\u{1F4F9}|\u{1F4DE})\s*/u, '');

const getLastMessagePreview = (msg, userId, callRecord, language = 'en') => {
  if (!msg) return { text: '', isYou: false, isUnsent: false };
  const isYou = msg.sender_id === userId;
  if (isMessageUnsent(msg)) {
    return {
      text: isYou
        ? translate(language, 'chat.list.youUnsent')
        : translate(language, 'chat.list.unsentMessage'),
      isYou: false,
      isUnsent: true,
    };
  }
  if (msg.message_type === 'call') {
    return {
      text: callRecord?.call_type === 'audio'
        ? translate(language, 'chat.list.voiceConsult')
        : translate(language, 'chat.list.videoConsult'),
      isYou,
    };
  }
  const isImage = msg.message_type === 'image' || (msg.content && /\.(jpg|jpeg|png|webp|gif|heic)(\?.*)?$/i.test(msg.content.split('\n')[0]));
  if (isImage) {
    const lines = (msg.content || '').split('\n');
    const caption = lines.slice(1).join('\n').trim();
    return {
      text: caption ? translate(language, 'chat.list.photoPrefix', { caption }) : translate(language, 'chat.list.photoShared'),
      isYou,
    };
  }
  const isVideo = msg.message_type === 'video' || (msg.content && /\.(mp4|webm|mov|ogg|3gp)(\?.*)?$/i.test(msg.content.split('\n')[0]));
  if (isVideo) {
    const lines = (msg.content || '').split('\n');
    const caption = lines.slice(1).join('\n').trim();
    return {
      text: caption ? translate(language, 'chat.list.videoPrefix', { caption }) : translate(language, 'chat.list.videoShared'),
      isYou,
    };
  }
  if (msg.message_type === 'file') {
    return { text: translate(language, 'chat.list.fileAttachment'), isYou };
  }
  if (/^(\u{1F4F9}|\u{1F4DE})/u.test(msg.content || '')) {
    return { text: translate(language, 'chat.list.consultCall'), isYou };
  }
  let text = stripLeadingCallMarker(msg.content || '');
  if (text.length > 50) text = text.slice(0, 50) + '…';
  return { text, isYou };
};

const ConversationList = ({ user, onSelect, searchTerm = '', selectedId = null }) => {
  const { isUserOnline } = usePresence();
  const { language, t, translateService } = useLanguage();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [callById, setCallById] = useState({});
  const [missedByPartner, setMissedByPartner] = useState({});
  const [activeFilter, setActiveFilter] = useState('all');

  // Only the last 24 hours are flagged, matching the window the transcript itself shows
  // when the conversation is opened. Older records stay in `calls` for auditing.
  const loadCalls = useCallback(async () => {
    if (!user?.id) return;
    const rows = await fetchRecentCalls({ userId: user.id });
    setCallById(Object.fromEntries(rows.map((row) => [row.id, row])));
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const missed = {};
    rows.forEach((row) => {
      if (row.status !== 'missed' || row.callee_id !== user.id) return;
      if (row.seen_at) return;
      if (new Date(row.ringing_at).getTime() < dayAgo) return;
      const previous = missed[row.caller_id];
      if (!previous || new Date(row.ringing_at) > new Date(previous.ringing_at)) {
        missed[row.caller_id] = row;
      }
    });
    setMissedByPartner(missed);
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;

    const fetchData = async () => {
      try {
        const isPatient = user.role === 'patient';
        const filterCol = isPatient ? 'patient_id' : 'provider_id';
        const otherCol = isPatient ? 'provider_id' : 'patient_id';

        const { data: reqData } = await supabase
          .from('requests')
          .select(`service, ${otherCol}, partner:${otherCol}(full_name, email, avatar_url)`)
          .eq(filterCol, user.id)
          .in('status', ['Accepted', 'On The Way', 'Arrived', 'Completed']);

        const partnerMap = {};
        (reqData || []).forEach(req => {
          const rawId = req[otherCol];
          const p = req.partner;
          if (!rawId || !p || partnerMap[rawId]) return;
          partnerMap[rawId] = {
            id: rawId,
            name: p.full_name || (isPatient ? 'Provider' : 'Patient'),
            email: p.email,
            avatar_url: p.avatar_url || '',
            serviceType: req.service || '',
            photoUrl: p.avatar_url || initialsAvatar(p.full_name, { background: isPatient ? 'DDEBF8' : 'E1F3EA', color: isPatient ? '2F6FB5' : '2C7A55' }),
          };
        });

        const partnerIds = Object.keys(partnerMap);
        if (partnerIds.length === 0) {
          setConversations([]);
          setLoading(false);
          return;
        }

        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: msgData } = await supabase
          .from('messages')
          .select('id, sender_id, receiver_id, content, created_at, message_type, unsent_at, deleted_for')
          .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
          .gte('created_at', yesterday)
          .order('created_at', { ascending: false })
          .limit(100);

        const lastMsgMap = {};

        (msgData || []).forEach(msg => {
          if (isMessageDeletedForUser(msg, user.id)) return;
          const partnerId = msg.sender_id === user.id ? msg.receiver_id : msg.sender_id;
          if (!partnerMap[partnerId]) return;
          if (!lastMsgMap[partnerId]) lastMsgMap[partnerId] = msg;
        });

        const list = partnerIds
          .map(id => ({
            ...partnerMap[id],
            lastMessage: lastMsgMap[id] || null,
            unreadCount: 0,
          }))
          .sort((a, b) => {
            const ta = a.lastMessage?.created_at || '';
            const tb = b.lastMessage?.created_at || '';
            return tb.localeCompare(ta);
          });

        setConversations(list);
        setLoading(false);
      } catch {
        setLoading(false);
      }
    };

    fetchData();

    const fetchUnreadCounts = async () => {
      if (!user) return;
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from('messages')
        .select('id, sender_id, receiver_id, content, created_at, is_read, message_type, unsent_at, deleted_for')
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
        .gte('created_at', yesterday)
        .order('created_at', { ascending: false })
        .limit(200);

      if (!data) return;
      let readIds = new Set();
      try {
        readIds = new Set(JSON.parse(localStorage.getItem(`read_msgs_${user.id}`) || '[]'));
      } catch {}
      const counts = {};
      const lastMsgMap = {};
      data.forEach(msg => {
        if (isMessageDeletedForUser(msg, user.id)) return;
        const partnerId = msg.sender_id === user.id ? msg.receiver_id : msg.sender_id;
        if (!lastMsgMap[partnerId]) lastMsgMap[partnerId] = msg;
        if (msg.receiver_id === user.id && !msg.is_read && !isMessageUnsent(msg) && !readIds.has(msg.id)) {
          counts[msg.sender_id] = (counts[msg.sender_id] || 0) + 1;
        }
      });
      setConversations(prev =>
        prev
          .map(c => ({
            ...c,
            unreadCount: counts[c.id] || 0,
            lastMessage: lastMsgMap[c.id] || null,
          }))
          .sort((a, b) => {
            const ta = a.lastMessage?.created_at || '';
            const tb = b.lastMessage?.created_at || '';
            return tb.localeCompare(ta);
          })
      );
    };

    const channel = supabase
      .channel(`conversation-list-${user.id}-${Math.random().toString(36).slice(2, 9)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` }, fetchUnreadCounts)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `sender_id=eq.${user.id}` }, fetchUnreadCounts)
      .subscribe();

    fetchUnreadCounts();

    const onMessagesRead = () => fetchUnreadCounts();
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') { fetchUnreadCounts(); loadCalls(); } };
    const onWindowFocus = () => { fetchUnreadCounts(); loadCalls(); };
    window.addEventListener('messages-read', onMessagesRead);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWindowFocus);
    const stopCallsListener = onCallsChanged(loadCalls);

    loadCalls();

    // Incoming messages already arrive over realtime; polling only covers a
    // dropped socket and must not query every two seconds per open session.
    const pollInterval = setInterval(fetchUnreadCounts, 15000);

    return () => {
      clearInterval(pollInterval);
      supabase.removeChannel(channel);
      stopCallsListener();
      window.removeEventListener('messages-read', onMessagesRead);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [user, loadCalls]);

  const searchFiltered = searchTerm
    ? conversations.filter(c => {
        const q = searchTerm.toLowerCase();
        const nameMatch = c.name?.toLowerCase().includes(q);
        const msgMatch = !isMessageUnsent(c.lastMessage) && c.lastMessage?.content?.toLowerCase().includes(q);
        return nameMatch || msgMatch;
      })
    : conversations;

  const unreadConversationsCount = conversations.filter(c => c.unreadCount > 0).length;
  const onlineConversationsCount = conversations.filter(c => isUserOnline(c.id)).length;

  const filtered = searchFiltered.filter(c => {
    if (activeFilter === 'unread') return c.unreadCount > 0;
    if (activeFilter === 'online') return isUserOnline(c.id);
    return true;
  });

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center p-12">
        <div className="neu-flat-sm w-12 h-12 rounded-2xl flex items-center justify-center">
          <SpinnerGap className="w-6 h-6 text-primary animate-spin" />
        </div>
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-tertiary dark:text-tertiary py-16 px-4">
        <div className="neu-flat w-14 h-14 rounded-2xl flex items-center justify-center mb-3 text-link">
          <ChatCenteredDots className="w-7 h-7" />
        </div>
        <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">{t('chat.list.emptyTitle')}</h3>
        <p className="text-xs text-tertiary dark:text-tertiary mt-1 max-w-xs text-center">
          {user?.role === 'patient'
            ? t('chat.list.emptyPatient')
            : t('chat.list.emptyProvider')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 select-text">
      {/* Segmented Filter Track (All / Unread / Online) */}
      <div className="grid grid-cols-3 gap-1 p-1.5 neu-inset rounded-2xl">
        {[
          { id: 'all', label: t('chat.list.filterAll', { count: conversations.length }) },
          { id: 'unread', label: t('chat.list.filterUnread', { count: unreadConversationsCount }) },
          { id: 'online', label: t('chat.list.filterOnline', { count: onlineConversationsCount }) },
        ].map((tab) => {
          const active = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveFilter(tab.id)}
              className={`relative min-w-0 py-1.5 px-2 rounded-xl text-2xs transition-colors cursor-pointer ${
                active
                  ? 'text-link font-extrabold'
                  : 'text-tertiary font-bold hover:text-txt-primary dark:hover:text-txt-darkPrimary'
              }`}
            >
              {active && <SlidingGlassPill layoutId="chat-list-filter-pill" />}
              <span className="relative z-10 block truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-tertiary dark:text-tertiary py-12 px-4">
          <div className="neu-flat-sm w-12 h-12 rounded-2xl flex items-center justify-center mb-2.5 text-tertiary">
            <MagnifyingGlass className="w-5 h-5" />
          </div>
          <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
            {searchTerm ? t('chat.list.noMatching') : t('chat.list.noFilter', { filter: activeFilter })}
          </h3>
          <p className="text-2xs text-tertiary dark:text-tertiary mt-1 text-center">
            {searchTerm
              ? t('chat.list.noMatchSub', { query: searchTerm })
              : activeFilter === 'unread'
              ? t('chat.list.allReadSub')
              : t('chat.list.noOnlineSub')}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((conv, i) => {
            const preview = getLastMessagePreview(conv.lastMessage, user.id, callById[conv.lastMessage?.call_id], language);
            const missed = missedByPartner[conv.id];
            const hasUnread = conv.unreadCount > 0;
            const online = isUserOnline(conv.id);
            const isSelected = conv.id === selectedId;

            return (
              <motion.div
                key={conv.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(i, 8) * 0.02 }}
                onClick={() => {
                  setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, unreadCount: 0 } : c));
                  onSelect(conv);
                }}
                className={`p-2.5 sm:p-3 rounded-xl flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'neu-pressed border border-primary/50 bg-primary/10'
                    : hasUnread
                    ? 'neu-flat border border-primary/40 ring-1 ring-primary/20'
                    : 'neu-flat-sm hover:border-primary/30 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="relative w-11 h-11 shrink-0">
                    <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-slate-100 dark:bg-slate-800 ring-1 ring-slate-200/80 dark:ring-white/10">
                      <img src={conv.photoUrl} alt="" className="w-full h-full object-cover" />
                    </div>
                    <span
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                        online ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                      aria-label={online ? t('chat.list.online') : t('chat.list.offline')}
                      title={online ? t('chat.list.online') : t('chat.list.offline')}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <p className={`font-display font-extrabold text-xs sm:text-sm truncate ${
                        hasUnread ? 'text-link' : 'text-slate-900 dark:text-white'
                      }`}>
                        {conv.name}
                      </p>
                      <span className="text-2xs text-tertiary dark:text-tertiary shrink-0 font-bold tabular-nums">
                        {formatRelativeTime(conv.lastMessage?.created_at, language)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {preview.text ? (
                        <p className={`text-xs truncate ${
                          preview.isUnsent
                            ? 'italic text-tertiary dark:text-tertiary font-normal'
                            : hasUnread
                            ? 'text-slate-800 dark:text-slate-100 font-bold'
                            : 'text-tertiary dark:text-tertiary font-medium'
                        }`}>
                          {preview.isYou && <span className="text-tertiary font-normal">{t('chat.list.youPrefix')} </span>}
                          {preview.text}
                        </p>
                      ) : (
                        <p className="text-2xs text-tertiary truncate font-medium">
                          {t('chat.list.noMessagesYet')} {conv.serviceType ? `\u2022 ${translateService(conv.serviceType)}` : ''}
                        </p>
                      )}

                      {hasUnread && (
                        <span className="px-1.5 py-0.5 bg-primary rounded-md flex items-center justify-center text-[0.5625rem] font-black text-white uppercase tracking-wider shrink-0">
                          {conv.unreadCount > 9
                            ? t('chat.list.newNinePlus')
                            : t('chat.list.newCount', { count: conv.unreadCount })}
                        </span>
                      )}
                    </div>

                    {missed && (
                      <div className="flex items-center gap-1.5 mt-1">
                        <PhoneDisconnect className="w-3 h-3 text-danger shrink-0" />
                        <span className="text-3xs font-extrabold uppercase tracking-wider text-danger truncate">
                          {t('chat.list.missedCall', {
                            kind: missed.call_type === 'audio' ? t('chat.list.voiceKind') : t('chat.list.videoKind'),
                            time: formatRelativeTime(missed.ringing_at, language),
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ConversationList;
