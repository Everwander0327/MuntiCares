export const HOLD_DURATION_MS = 1000;
export const HOLD_MOVE_CANCEL_PX = 10;

const LEGACY_CALL_RE = /^(\u{1F4F9}|\u{1F4DE})/u;
const MEDIA_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|mp4|webm|mov|ogg|3gp)(\?.*)?$/i;

export const isMessageUnsent = (msg) => Boolean(msg?.unsent_at);

export const isMessageDeletedForUser = (msg, userId) =>
  Boolean(userId && Array.isArray(msg?.deleted_for) && msg.deleted_for.includes(userId));

export const isPersistedMessage = (msg) =>
  Boolean(msg?.id) && !(typeof msg.id === 'string' && msg.id.startsWith('temp-'));

export const canUnsendMessage = (msg, userId) =>
  Boolean(
    userId &&
    isPersistedMessage(msg) &&
    msg.sender_id === userId &&
    !isMessageUnsent(msg) &&
    msg.message_type !== 'call' &&
    !LEGACY_CALL_RE.test(msg.content || '')
  );

export const canDeleteForMe = (msg) => isPersistedMessage(msg);

export const getMessageAttachmentPath = (msg) => {
  if (!msg || isMessageUnsent(msg)) return null;
  const firstLine = (msg.content || '').split('\n')[0]?.trim();
  if (!firstLine || /^https?:/i.test(firstLine)) return null;
  const isMedia =
    msg.message_type === 'image' ||
    msg.message_type === 'video' ||
    MEDIA_EXT_RE.test(firstLine);
  return isMedia ? firstLine : null;
};

export const visibleMessagesForUser = (messages, userId) =>
  (messages || []).filter((m) => !isMessageDeletedForUser(m, userId));

export const applyUnsendToMessages = (messages, messageId, unsentAt = new Date().toISOString()) =>
  (messages || []).map((m) =>
    m.id === messageId
      ? { ...m, unsent_at: unsentAt, content: '', message_type: 'text', is_read: true }
      : m
  );

export const applyDeleteForMeToMessages = (messages, messageId, userId) =>
  (messages || []).map((m) => {
    if (m.id !== messageId) return m;
    const prev = Array.isArray(m.deleted_for) ? m.deleted_for : [];
    if (prev.includes(userId)) return m;
    return { ...m, deleted_for: [...prev, userId] };
  });
