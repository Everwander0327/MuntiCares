// Normalizes TURN responses from Metered.ca (top-level array), Cloudflare Calls TURN
// ({ iceServers: { urls, username, credential } }), and Twilio/Xirsys ({ iceServers: [...] }).
// Emits discrete single-URL objects so browsers negotiate UDP, TCP, and TLS relays cleanly.
export function parseVendorIceServers(body, defaultTtl = 3600) {
  if (!body) return null;
  let entries;
  if (Array.isArray(body)) {
    entries = body;
  } else {
    const raw = body.iceServers ?? body.ice_servers;
    if (Array.isArray(raw)) entries = raw;
    else if (raw && typeof raw === 'object') entries = [raw];
    else return null;
  }

  const turn = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry.urls ?? entry.url;
    const rawUrls = Array.isArray(candidate) ? candidate : candidate ? [candidate] : [];
    for (const url of rawUrls) {
      const trimmed = String(url || '').trim();
      if (!/^turns?:/i.test(trimmed)) continue;
      turn.push({
        urls: [trimmed],
        ...(entry.username != null ? { username: String(entry.username) } : {}),
        ...(entry.credential != null ? { credential: String(entry.credential) } : {}),
      });
    }
  }

  if (turn.length === 0) return null;
  const rawTtl = !Array.isArray(body) ? Number(body.ttl ?? defaultTtl) : Number(defaultTtl);
  const ttl = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : 3600;
  return { turn, ttl };
}
