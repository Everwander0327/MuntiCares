import { describe, it, expect } from 'vitest';
import {
  canUnsendMessage,
  canDeleteForMe,
  getMessageAttachmentPath,
  visibleMessagesForUser,
  applyUnsendToMessages,
  applyDeleteForMeToMessages,
} from './messageActions';

describe('messageActions', () => {
  const ownMsg = {
    id: 'msg-1',
    sender_id: 'u1',
    receiver_id: 'u2',
    content: 'Hello there',
    message_type: 'text',
    unsent_at: null,
    deleted_for: [],
  };

  const peerMsg = {
    id: 'msg-2',
    sender_id: 'u2',
    receiver_id: 'u1',
    content: 'Hi back',
    message_type: 'text',
    unsent_at: null,
    deleted_for: [],
  };

  it('allows unsend only for own persisted, non-call, non-unsent messages', () => {
    expect(canUnsendMessage(ownMsg, 'u1')).toBe(true);
    expect(canUnsendMessage(peerMsg, 'u1')).toBe(false);
    expect(canUnsendMessage({ ...ownMsg, id: 'temp-123' }, 'u1')).toBe(false);
    expect(canUnsendMessage({ ...ownMsg, unsent_at: '2026-12-06T00:00:00Z' }, 'u1')).toBe(false);
    expect(canUnsendMessage({ ...ownMsg, message_type: 'call' }, 'u1')).toBe(false);
  });

  it('allows delete-for-me on any persisted message, including peer and unsent', () => {
    expect(canDeleteForMe(ownMsg)).toBe(true);
    expect(canDeleteForMe(peerMsg)).toBe(true);
    expect(canDeleteForMe({ ...ownMsg, unsent_at: '2026-12-06T00:00:00Z' })).toBe(true);
    expect(canDeleteForMe({ ...ownMsg, id: 'temp-123' })).toBe(false);
  });

  it('extracts private storage attachment paths and ignores external URLs or unsent rows', () => {
    expect(
      getMessageAttachmentPath({ ...ownMsg, message_type: 'image', content: 'u1/u2/photo.jpg\ncaption' })
    ).toBe('u1/u2/photo.jpg');
    expect(
      getMessageAttachmentPath({ ...ownMsg, message_type: 'image', content: 'https://example.com/a.jpg' })
    ).toBeNull();
    expect(
      getMessageAttachmentPath({ ...ownMsg, message_type: 'image', content: 'u1/u2/photo.jpg', unsent_at: '2026-12-06T00:00:00Z' })
    ).toBeNull();
  });

  it('applies unsend and delete-for-me cleanly without mutating unrelated messages', () => {
    const unsent = applyUnsendToMessages([ownMsg, peerMsg], 'msg-1', '2026-12-06T05:00:00Z');
    expect(unsent[0]).toMatchObject({ id: 'msg-1', content: '', message_type: 'text', is_read: true, unsent_at: '2026-12-06T05:00:00Z' });
    expect(unsent[1]).toEqual(peerMsg);

    const hidden = applyDeleteForMeToMessages([ownMsg, peerMsg], 'msg-2', 'u1');
    expect(visibleMessagesForUser(hidden, 'u1').map((m) => m.id)).toEqual(['msg-1']);
    expect(visibleMessagesForUser(hidden, 'u2').map((m) => m.id)).toEqual(['msg-1', 'msg-2']);
  });
});
