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
      let body;
      try { body = await request.json(); } catch (_) { return json({ error: 'json' }, 400, headers); }
      if (!body || typeof body.payload !== 'string' || !/^[A-Za-z0-9_-]+$/.test(body.payload)) return json({ error: 'payload' }, 400, headers);
      if (body.payload.length > 8 * 1024 * 1024) return json({ error: 'size' }, 413, headers);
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
