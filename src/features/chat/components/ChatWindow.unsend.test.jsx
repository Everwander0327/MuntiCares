import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ChatWindow from './ChatWindow';

const { mockRpc, mockBroadcastSend, mockMessages } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockBroadcastSend: vi.fn(),
  mockMessages: [
    {
      id: 'msg-own',
      sender_id: 'u1',
      receiver_id: 'u2',
      content: 'My test message',
      message_type: 'text',
      created_at: '2026-12-06T05:00:00.000Z',
      is_read: true,
      unsent_at: null,
      deleted_for: [],
    },
    {
      id: 'msg-peer',
      sender_id: 'u2',
      receiver_id: 'u1',
      content: 'Peer test message',
      message_type: 'text',
      created_at: '2026-12-06T05:01:00.000Z',
      is_read: true,
      unsent_at: null,
      deleted_for: [],
    },
  ],
}));

vi.mock('@/lib/supabase', () => {
  const createBuilder = (table) => {
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      in: vi.fn(() => builder),
      gte: vi.fn(() => builder),
      or: vi.fn(() => builder),
      order: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      update: vi.fn(() => builder),
      maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
      then: (resolve) =>
        Promise.resolve(
          table === 'messages'
            ? { data: mockMessages.map((m) => ({ ...m })), error: null }
            : { data: null, error: null }
        ).then(resolve),
    };
    return builder;
  };

  const channel = {
    on: vi.fn(() => channel),
    subscribe: vi.fn(() => channel),
    track: vi.fn(() => Promise.resolve()),
    send: mockBroadcastSend,
  };

  return {
    supabase: {
      from: vi.fn((table) => createBuilder(table)),
      rpc: mockRpc,
      channel: vi.fn(() => channel),
      getChannels: vi.fn(() => []),
      removeChannel: vi.fn(),
      storage: {
        from: vi.fn(() => ({
          createSignedUrls: vi.fn(() => Promise.resolve({ data: [], error: null })),
          remove: vi.fn(() => Promise.resolve({ data: [], error: null })),
        })),
      },
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role: 'patient' } }),
}));

vi.mock('@/contexts/CallContext', () => ({
  useCalls: () => ({
    startCallBroadcast: vi.fn(),
    sendCallEnded: vi.fn(),
    callDeclinedByPeer: null,
    callEndedByPeer: null,
    markActiveCall: vi.fn(),
    incomingCall: null,
  }),
}));

vi.mock('@/contexts/PresenceContext', () => ({
  usePresence: () => ({ isUserOnline: () => true }),
}));

vi.mock('@/contexts/LanguageContext', async () => {
  const { translate } = await import('@/i18n');
  return {
    useLanguage: () => ({
      language: 'en',
      t: (key, params) => translate('en', key, params),
      translateService: (s) => s,
      translateStatus: (s) => s,
    }),
  };
});

vi.mock('../hooks/useWebRTCCall', () => ({
  default: () => ({
    callStatus: 'idle',
    callType: 'video',
    hasRemoteVideo: false,
    pcState: 'new',
    role: null,
    isMuted: false,
    isCameraOff: false,
    facingMode: 'user',
    cameraRotation: 0,
    error: null,
    localVideoRef: { current: null },
    remoteVideoRef: { current: null },
    remoteAudioRef: { current: null },
    startCall: vi.fn(),
    joinCall: vi.fn(),
    endCall: vi.fn(),
    resetCall: vi.fn(),
    toggleMute: vi.fn(),
    toggleCamera: vi.fn(),
    switchCamera: vi.fn(),
    rotateCamera: vi.fn(),
    attachMedia: vi.fn(),
  }),
}));

vi.mock('../lib/callRecords', () => ({
  newCallId: vi.fn(),
  createCallRecord: vi.fn(),
  markCallAnswered: vi.fn(),
  markCallEnded: vi.fn(),
  markCallMissed: vi.fn(),
  markCallFailed: vi.fn(),
  fetchCallRecord: vi.fn(),
  fetchConversationCalls: vi.fn(() => Promise.resolve([])),
  markMissedCallsSeen: vi.fn(() => Promise.resolve()),
  sendCallInvite: vi.fn(),
}));

const renderChat = async () => {
  render(
    <MemoryRouter>
      <ChatWindow
        currentUser={{ id: 'u1', name: 'Alex', role: 'patient' }}
        otherUser={{ id: 'u2', name: 'Dr. Santos' }}
      />
    </MemoryRouter>
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('ChatWindow 1-second hold unsend & delete-for-me', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    mockRpc.mockReset();
    mockBroadcastSend.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens Unsend + Delete for me only after holding own message for 1 full second', async () => {
    await renderChat();
    const ownBubble = screen.getByTestId('message-bubble-msg-own');

    fireEvent.pointerDown(ownBubble, { button: 0, clientX: 50, clientY: 50, pointerType: 'touch' });
    act(() => { vi.advanceTimersByTime(900); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(100); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Unsend/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete for me/i })).toBeInTheDocument();
  });

  it('cancels the popup when released early or dragged while scrolling', async () => {
    await renderChat();
    const ownBubble = screen.getByTestId('message-bubble-msg-own');

    fireEvent.pointerDown(ownBubble, { button: 0, clientX: 50, clientY: 50, pointerType: 'touch' });
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerMove(ownBubble, { clientX: 50, clientY: 80 });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows only Delete for me (no Unsend) when holding the other person’s message', async () => {
    await renderChat();
    const peerBubble = screen.getByTestId('message-bubble-msg-peer');

    fireEvent.pointerDown(peerBubble, { button: 0, clientX: 50, clientY: 50, pointerType: 'touch' });
    act(() => { vi.advanceTimersByTime(1000); });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Unsend/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete for me/i })).toBeInTheDocument();
  });

  it('unsends own message via RPC and shows the unsent placeholder', async () => {
    mockRpc.mockResolvedValueOnce({
      data: [{ ...mockMessages[0], content: '', unsent_at: '2026-12-06T05:05:00.000Z', is_read: true }],
      error: null,
    });

    await renderChat();
    fireEvent.pointerDown(screen.getByTestId('message-bubble-msg-own'), { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(1000); });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Unsend/i }));
      await Promise.resolve();
    });

    expect(mockRpc).toHaveBeenCalledWith('unsend_message', { p_message_id: 'msg-own' });
    expect(screen.getByTestId('message-bubble-msg-own')).toHaveTextContent('You unsent a message');
    expect(screen.getByTestId('message-bubble-msg-own')).not.toHaveTextContent('My test message');
  });

  it('deletes a message for the current user via RPC and hides it from the feed', async () => {
    mockRpc.mockResolvedValueOnce({
      data: [{ ...mockMessages[1], deleted_for: ['u1'] }],
      error: null,
    });

    await renderChat();
    fireEvent.pointerDown(screen.getByTestId('message-bubble-msg-peer'), { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(1000); });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Delete for me/i }));
      await Promise.resolve();
    });

    expect(mockRpc).toHaveBeenCalledWith('delete_message_for_me', { p_message_id: 'msg-peer' });
    expect(screen.queryByTestId('message-bubble-msg-peer')).not.toBeInTheDocument();
    expect(screen.getByTestId('message-bubble-msg-own')).toHaveTextContent('My test message');
  });
});
