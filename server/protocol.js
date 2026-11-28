// WebSocket message protocol shared by the Node server (ws) and the Cloudflare Durable Object.
// `conn` is per-connection state: { ws, s, count, windowStart }. The socket only needs send/close/readyState.
export function newConn(ws) { return { ws, s: null, count: 0, windowStart: Date.now() }; }
export function onMessage(conn, raw, { world, store }) {
  const now = Date.now(); if (now - conn.windowStart > 1000) { conn.count = 0; conn.windowStart = now; } if (++conn.count > 80) return; // flood guard
  let m; try { m = JSON.parse(typeof raw === 'string' ? raw : String(raw)); } catch { return; }
  if (!m || m.t === 'hb') return; // client keep-alive
  const ws = conn.ws;
  if (!conn.s) { if (m.t === 'auth') { const acc = store.auth(m.token); if (!acc) return ws.send(JSON.stringify({ t: 'authfail' })); conn.s = world.attach(ws, acc); ws.send(JSON.stringify({ t: 'authok', account: acc })); } return; }
  const s = conn.s;
  try { world.handle(s, m); } catch (e) { console.error('handle', m.t, m.op || '', m.do || m.act || '', s.actor?.zone?.id || '', s.actor?.wt?.id || '', e?.stack || e); }
}
export function onClose(conn, { world }) { if (conn.s) world.detach(conn.s); conn.s = null; }
