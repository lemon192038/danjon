// Minimal PostgREST stand-in for local Cloudflare tests (no real Supabase data is touched).
// GET /rest/v1/<table>?select=id,data  (Range header paging) · POST /rest/v1/<table>?on_conflict=id (object or array upsert)
// Test hooks: GET /__dump, POST /__fail?n=<k> (fail the next k writes with 503), POST /__failLoad?n=<k> (fail the next k reads with 500),
// POST /__seed (JSON {table: rows}).
import http from 'node:http';
export function startMock(port = 0) {
  const db = { aef_accounts: new Map(), aef_chars: new Map(), aef_world: new Map() }; let failNext = 0, failLoad = 0; const log = [];
  const srv = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const u = new URL(req.url, 'http://x'); const send = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); };
    if (u.pathname === '/__dump') return send(200, Object.fromEntries(Object.entries(db).map(([k, m]) => [k, [...m.values()]])));
    if (u.pathname === '/__log') return send(200, log);
    if (u.pathname === '/__fail') { failNext = +u.searchParams.get('n') || 1; return send(200, { failNext }); }
    if (u.pathname === '/__failLoad') { failLoad = +u.searchParams.get('n') || 0; return send(200, { failLoad }); }
    if (u.pathname === '/__seed') { for (const [t, rows] of Object.entries(JSON.parse(body))) for (const r of rows) db[t].set(r.id, r); return send(200, { ok: true }); }
    const m = u.pathname.match(/^\/rest\/v1\/(aef_\w+)$/); if (!m || !db[m[1]]) return send(404, { message: 'no table' });
    if (!req.headers.apikey) return send(401, { message: 'no key' });
    const t = db[m[1]];
    if (req.method === 'GET' && failLoad > 0) { failLoad--; log.push({ t: m[1], loadFail: true }); return send(500, { message: 'injected load failure' }); }
    if (req.method === 'GET') { const [a, b] = (req.headers.range || '0-999').split('-').map(Number); const rows = [...t.values()].sort((x, y) => (x.id < y.id ? -1 : 1)).slice(a, b + 1).map(r => ({ id: r.id, data: r.data })); return send(200, rows); }
    if (req.method === 'POST') {
      if (failNext > 0) { failNext--; log.push({ t: m[1], fail: true }); return send(503, { message: 'injected failure' }); }
      const rows = [].concat(JSON.parse(body)); for (const r of rows) t.set(r.id, r); log.push({ t: m[1], n: rows.length }); return send(201);
    }
    send(405, {});
  });
  return new Promise(r => srv.listen(port, () => r({ srv, port: srv.address().port, db })));
}
if (process.argv[1] && process.argv[1].endsWith('mock-supabase.mjs')) startMock(+process.argv[2] || 54321).then(m => console.log('mock supabase on', m.port));
