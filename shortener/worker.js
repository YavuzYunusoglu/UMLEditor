import { DurableObject } from 'cloudflare:workers';

const MINUTE = 60_000;
const DAY = 86_400_000;
const PER_MINUTE = 5;
const PER_DAY = 50;

// One object per IP across Cloudflare locations. The synchronous read and
// update run together, even if several tabs submit at the same time.
export class ShareLimit extends DurableObject {
  async reserve() {
    const now = Date.now();
    const day = Math.floor(now / DAY);
    const storage = this.ctx.storage;
    const previous = storage.kv.get('usage');
    const count = previous?.day === day ? previous.count : 0;
    const recent = (previous?.recent || []).filter(time => time > now - MINUTE);
    const reset = (day + 1) * DAY;
    const retryAt = Math.max(
      count >= PER_DAY ? reset : 0,
      recent.length >= PER_MINUTE ? recent[0] + MINUTE : 0
    );
    if (retryAt) return Math.ceil((retryAt - now) / 1000);

    recent.push(now);
    storage.kv.put('usage', { day, count: count + 1, recent });
    // Keep the last minute across midnight, then drop inactive counters.
    if (previous?.day !== day) await storage.setAlarm(reset + MINUTE);
    return 0;
  }

  async alarm() {
    const usage = this.ctx.storage.kv.get('usage');
    if (usage && Date.now() >= (usage.day + 1) * DAY + MINUTE) {
      await this.ctx.storage.deleteAll();
    }
  }
}

async function reserveShare(ip, env) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
  const key = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return env.SHARE_LIMITS.getByName(key).reserve();
}

const json = (data, status, headers) => new Response(JSON.stringify(data), {
  status: status || 200,
  headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}),
});

function cors(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function makeId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = cors(request, env);
    if (request.method === 'OPTIONS') return headers ? new Response(null, { status: 204, headers }) : json({ error: 'origin' }, 403);
    if (!headers) return json({ error: 'origin' }, 403);

    if (request.method === 'POST' && url.pathname === '/api/shorten') {
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return json({ error: 'missing_ip' }, 403, headers);
      const maxSize = 8 * 1024 * 1024;
      if (Number(request.headers.get('Content-Length')) > maxSize + 1024) return json({ error: 'size' }, 413, headers);
      let body;
      try { body = await request.json(); } catch (_) { return json({ error: 'json' }, 400, headers); }
      if (typeof body?.payload !== 'string') return json({ error: 'payload' }, 400, headers);
      if (body.payload.length > maxSize) return json({ error: 'size' }, 413, headers);
      if (!/^[A-Za-z0-9_-]+$/.test(body.payload)) return json({ error: 'payload' }, 400, headers);
      let retryAfter;
      try {
        retryAfter = await reserveShare(ip, env);
      } catch {
        return json({ error: 'limiter_unavailable' }, 503, headers);
      }
      if (retryAfter) {
        return json({ error: 'rate_limited' }, 429, {
          ...headers, 'Retry-After': String(retryAfter), 'Access-Control-Expose-Headers': 'Retry-After',
        });
      }
      const id = makeId();
      await env.SHARES.put(id, body.payload, { expirationTtl: 31536000 });
      return json({ id }, 201, headers);
    }

    const match = url.pathname.match(/^\/api\/resolve\/([A-Za-z0-9_-]{12})$/);
    if (request.method === 'GET' && match) {
      const payload = await env.SHARES.get(match[1]);
      if (!payload) return json({ error: 'missing' }, 404, headers);
      return json({ payload }, 200, headers);
    }

    return json({ error: 'not_found' }, 404, headers);
  },
};
