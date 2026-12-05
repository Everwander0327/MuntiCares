import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const {
  mockInvoke,
  mockRefreshSession,
  mockSentSignals,
  mockChannelListeners,
  mockChannelFactory,
  mockLogCallEvent,
} = vi.hoisted(() => {
  const sentSignals = [];
  const channelListeners = new Map();
  const invoke = vi.fn();
  const refreshSession = vi.fn().mockResolvedValue({ data: {}, error: null });
  const logCallEvent = vi.fn();
  const channelFactory = vi.fn((topic) => {
    const listeners = [];
    channelListeners.set(topic, listeners);
    const ch = {
      on: vi.fn((_type, _filter, cb) => {
        listeners.push(cb);
        return ch;
      }),
      subscribe: vi.fn((cb) => {
        cb?.('SUBSCRIBED');
        return ch;
      }),
      send: vi.fn((msg) => {
        sentSignals.push({ topic, ...msg });
        return Promise.resolve('ok');
      }),
    };
    return ch;
  });
  return {
    mockInvoke: invoke,
    mockRefreshSession: refreshSession,
    mockSentSignals: sentSignals,
    mockChannelListeners: channelListeners,
    mockChannelFactory: channelFactory,
    mockLogCallEvent: logCallEvent,
  };
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: mockInvoke },
    auth: { refreshSession: mockRefreshSession },
    channel: mockChannelFactory,
    removeChannel: vi.fn(),
  },
}));

vi.mock('../lib/callEvents', () => ({
  logCallEvent: (...args) => mockLogCallEvent(...args),
}));

import useWebRTCCall, {
  getIceServers,
  getIceServersFallbackReason,
  invalidateIceServersCache,
} from './useWebRTCCall';

class FakeRTCPeerConnection {
  static instances = [];
  constructor(config) {
    this.config = config;
    this.signalingState = 'stable';
    this.connectionState = 'new';
    this.iceConnectionState = 'new';
    this.localDescription = null;
    this.remoteDescription = null;
    this.senders = [];
    this.closed = false;
    this.createOfferCalls = [];
    this.addIceCandidate = vi.fn().mockResolvedValue();
    this.createOffer = vi.fn(async (opts) => {
      this.createOfferCalls.push(opts || {});
      return { type: 'offer', sdp: opts?.iceRestart ? 'v=0\r\nrestart' : 'v=0\r\ninitial' };
    });
    this.createAnswer = vi.fn(async () => ({ type: 'answer', sdp: 'v=0\r\nanswer' }));
    this.setLocalDescription = vi.fn(async (desc) => {
      this.localDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    });
    this.setRemoteDescription = vi.fn(async (desc) => {
      this.remoteDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    });
    this.addTrack = vi.fn((track) => {
      this.senders.push({ track, getParameters: () => ({ encodings: [{}] }), setParameters: vi.fn().mockResolvedValue() });
    });
    this.getSenders = vi.fn(() => this.senders);
    this.getTransceivers = vi.fn(() => []);
    this.getStats = vi.fn().mockResolvedValue(new Map());
    this.restartIce = vi.fn();
    this.close = vi.fn(() => {
      this.closed = true;
      this.connectionState = 'closed';
    });
    FakeRTCPeerConnection.instances.push(this);
  }
}

const fakeTrack = (kind = 'audio') => ({
  kind,
  id: `${kind}-${Math.random()}`,
  readyState: 'live',
  enabled: true,
  stop: vi.fn(),
});

class FakeMediaStream {
  constructor(tracks = []) {
    this._tracks = [...tracks];
  }
  getTracks() { return this._tracks; }
  getAudioTracks() { return this._tracks.filter((t) => t.kind === 'audio'); }
  getVideoTracks() { return this._tracks.filter((t) => t.kind === 'video'); }
  addTrack(t) { this._tracks.push(t); }
  removeTrack(t) { this._tracks = this._tracks.filter((x) => x !== t); }
}

const emitSignal = (topic, payload) => {
  const listeners = mockChannelListeners.get(topic) || [];
  listeners.forEach((cb) => cb({ payload }));
};

describe('useWebRTCCall', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSentSignals.length = 0;
    mockChannelListeners.clear();
    globalThis.__mcSignalingChannels?.clear();
    FakeRTCPeerConnection.instances.length = 0;
    invalidateIceServersCache();

    globalThis.RTCPeerConnection = FakeRTCPeerConnection;
    globalThis.RTCSessionDescription = function RTCSessionDescription(d) { return d; };
    globalThis.RTCIceCandidate = function RTCIceCandidate(c) { return c; };
    globalThis.MediaStream = FakeMediaStream;

    Object.defineProperty(globalThis.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async ({ video }) =>
          new FakeMediaStream(video ? [fakeTrack('audio'), fakeTrack('video')] : [fakeTrack('audio')])),
      },
    });

    mockInvoke.mockResolvedValue({
      data: {
        iceServers: [
          { urls: ['stun:stun.l.google.com:19302'] },
          { urls: ['turns:relay.example.com:443?transport=tcp'], username: 'u', credential: 'p' },
        ],
        ttl: 3600,
      },
      error: null,
    });
  });

  afterEach(() => {
    invalidateIceServersCache();
  });

  it('refreshes the session on 401 from ice-servers and succeeds on retry', async () => {
    mockInvoke
      .mockResolvedValueOnce({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: 401 } } })
      .mockResolvedValueOnce({
        data: {
          iceServers: [{ urls: ['turns:relay.example.com:443?transport=tcp'], username: 'u', credential: 'p' }],
          ttl: 3600,
        },
        error: null,
      });

    const servers = await getIceServers();
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(servers[0].urls[0]).toBe('turns:relay.example.com:443?transport=tcp');
    expect(getIceServersFallbackReason()).toBeNull();
  });

  it('includes HTTP status code in stunFallback when both ice-servers tries fail', async () => {
    mockInvoke.mockResolvedValue({
      data: null,
      error: { message: 'Edge Function returned a non-2xx status code', context: { status: 401 } },
    });

    await getIceServers();
    expect(getIceServersFallbackReason()).toContain('401:');
  });

  it('does not auto-answer a follow-up offer on the Ended screen and accepts it when joinCall is invoked', async () => {
    const topic = 'rtc_peer-1_self-1';
    const { result } = renderHook(() => useWebRTCCall({ selfId: 'self-1', peerId: 'peer-1' }));

    // First call as callee, then hang up -> status becomes 'ended'
    await act(async () => {
      await result.current.joinCall('audio', 'call-1');
    });
    await act(async () => {
      emitSignal(topic, {
        type: 'offer',
        from: 'peer-1',
        callId: 'call-1',
        callType: 'audio',
        sdp: { type: 'offer', sdp: 'v=0' },
      });
    });
    expect(FakeRTCPeerConnection.instances).toHaveLength(1);

    act(() => {
      result.current.endCall(false);
    });
    expect(result.current.callStatus).toBe('ended');
    expect(result.current.role).toBeNull();

    // Second call's offer arrives while callee is STILL on the Ended screen (before clicking Accept)
    await act(async () => {
      emitSignal(topic, {
        type: 'offer',
        from: 'peer-1',
        callId: 'call-2',
        callType: 'audio',
        sdp: { type: 'offer', sdp: 'v=0' },
      });
    });
    // Must NOT auto-answer before the user accepts
    expect(FakeRTCPeerConnection.instances).toHaveLength(1);

    // User clicks Accept -> joinCall answers the queued offer for call-2 cleanly
    await act(async () => {
      await result.current.joinCall('audio', 'call-2');
    });
    expect(FakeRTCPeerConnection.instances).toHaveLength(2);
    const answers = mockSentSignals.filter((s) => s.payload?.type === 'answer' && s.payload?.callId === 'call-2');
    expect(answers).toHaveLength(1);
  });

  it('sends a real iceRestart offer on connection failure instead of calling restartIce alone', async () => {
    const topic = 'rtc_peer-1_self-1';
    const { result } = renderHook(() => useWebRTCCall({ selfId: 'self-1', peerId: 'peer-1' }));

    await act(async () => {
      await result.current.startCall('audio', 'call-restart');
    });
    const pc = FakeRTCPeerConnection.instances[0];
    // Simulate callee answer so signalingState is stable before ICE failure
    await act(async () => {
      emitSignal(topic, {
        type: 'answer',
        from: 'peer-1',
        callId: 'call-restart',
        sdp: { type: 'answer', sdp: 'v=0' },
      });
    });
    expect(pc.signalingState).toBe('stable');

    await act(async () => {
      pc.iceConnectionState = 'failed';
      pc.connectionState = 'failed';
      pc.onconnectionstatechange();
    });

    expect(pc.createOfferCalls).toContainEqual({ iceRestart: true });
    const restartOffers = mockSentSignals.filter(
      (s) => s.payload?.type === 'offer' && s.payload?.iceRestart === true && s.payload?.callId === 'call-restart',
    );
    expect(restartOffers).toHaveLength(1);
  });

  it('aborts startCall cleanly if cancelled while awaiting ice-servers', async () => {
    let resolveIce;
    mockInvoke.mockImplementation(() => new Promise((resolve) => { resolveIce = resolve; }));

    const { result } = renderHook(() => useWebRTCCall({ selfId: 'self-1', peerId: 'peer-1' }));

    let startPromise;
    await act(async () => {
      startPromise = result.current.startCall('audio', 'call-abort');
      // Let getMedia finish, pause on iceServersPromise
      await Promise.resolve();
      await Promise.resolve();
      result.current.endCall(true);
      resolveIce({ data: { iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }], ttl: 300 }, error: null });
      await startPromise;
    });

    expect(FakeRTCPeerConnection.instances).toHaveLength(0);
    const offers = mockSentSignals.filter((s) => s.payload?.type === 'offer');
    expect(offers).toHaveLength(0);
  });

  it('keeps remoteVideoRef muted so remoteAudioRef is the sole audio output', () => {
    const { result } = renderHook(() => useWebRTCCall({ selfId: 'self-1', peerId: 'peer-1' }));
    const remoteVideoEl = { muted: false, defaultMuted: false, playsInline: false, setAttribute: vi.fn(), play: vi.fn(() => Promise.resolve()) };
    const remoteAudioEl = { muted: true, defaultMuted: true, playsInline: false, setAttribute: vi.fn(), play: vi.fn(() => Promise.resolve()) };

    result.current.remoteVideoRef.current = remoteVideoEl;
    result.current.remoteAudioRef.current = remoteAudioEl;
    result.current.remoteStreamRef.current = new FakeMediaStream([fakeTrack('audio'), fakeTrack('video')]);

    act(() => {
      result.current.attachMedia();
    });

    expect(remoteVideoEl.muted).toBe(true);
    expect(remoteAudioEl.muted).toBe(false);
  });
});
