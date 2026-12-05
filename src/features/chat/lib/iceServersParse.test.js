import { describe, expect, it } from 'vitest';
import { parseVendorIceServers } from '../../../../supabase/functions/ice-servers/parse.js';

describe('parseVendorIceServers', () => {
  it('parses Metered.ca top-level array and filters out STUN entries', () => {
    const body = [
      { urls: 'stun:stun.relay.metered.ca:80' },
      { urls: 'turn:global.relay.metered.ca:80', username: 'u1', credential: 'p1' },
      { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'u1', credential: 'p1' },
    ];
    expect(parseVendorIceServers(body)).toEqual({
      ttl: 3600,
      turn: [
        { urls: ['turn:global.relay.metered.ca:80'], username: 'u1', credential: 'p1' },
        { urls: ['turns:global.relay.metered.ca:443?transport=tcp'], username: 'u1', credential: 'p1' },
      ],
    });
  });

  it('parses Cloudflare Calls single-object iceServers and splits multi-URL arrays', () => {
    const body = {
      iceServers: {
        urls: [
          'stun:stun.cloudflare.com:3478',
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turn:turn.cloudflare.com:3478?transport=tcp',
          'turns:turn.cloudflare.com:5349?transport=tcp',
        ],
        username: 'cf-user',
        credential: 'cf-cred',
      },
    };
    expect(parseVendorIceServers(body, 7200)).toEqual({
      ttl: 7200,
      turn: [
        { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'cf-user', credential: 'cf-cred' },
        { urls: ['turn:turn.cloudflare.com:3478?transport=tcp'], username: 'cf-user', credential: 'cf-cred' },
        { urls: ['turns:turn.cloudflare.com:5349?transport=tcp'], username: 'cf-user', credential: 'cf-cred' },
      ],
    });
  });

  it('parses Twilio/Xirsys ice_servers arrays and preserves ttl', () => {
    const body = {
      ttl: 1800,
      ice_servers: [
        { url: 'turn:relay.example.com:443?transport=tcp', username: 'x', credential: 'y' },
      ],
    };
    expect(parseVendorIceServers(body)).toEqual({
      ttl: 1800,
      turn: [{ urls: ['turn:relay.example.com:443?transport=tcp'], username: 'x', credential: 'y' }],
    });
  });

  it('returns null when no TURN servers exist or body is malformed', () => {
    expect(parseVendorIceServers(null)).toBeNull();
    expect(parseVendorIceServers({})).toBeNull();
    expect(parseVendorIceServers([{ urls: 'stun:stun.l.google.com:19302' }])).toBeNull();
  });
});
