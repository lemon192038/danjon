// WebSocket client with auto-reconnect (exponential backoff) and handler registry.
const RETRY_MAX = 12; // 2s,4s,8s,16s,32s, then every 60s — gives up after ~8 minutes and waits for the player
export class Net {
  constructor() { this.h = {}; this.ws = null; this.token = null; this.queue = []; this.fails = 0; }
  on(t, fn) { (this.h[t] ||= []).push(fn); }
  emit(m) { for (const fn of this.h[m.t] || []) fn(m); for (const fn of this.h['*'] || []) fn(m); }
  connect(token) {
    this.token = token; clearTimeout(this.retryT); const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    const ws = this.ws = new WebSocket(url);
    ws.onopen = () => { this.fails = 0; ws.send(JSON.stringify({ t: 'auth', token })); this.emit({ t: 'open' }); };
    // keep-alive for quiet sockets (menus): proxies close idle WebSockets; the server ignores it
    clearInterval(this.hb); this.hb = setInterval(() => { if (this.ws === ws && ws.readyState === 1) ws.send('{"t":"hb"}'); }, 30000);
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } this.emit(m); };
    ws.onclose = () => {
      if (this.ws !== ws) return; this.emit({ t: 'closed' });
      if (!this.token || this.stop) return;
      if (++this.fails > RETRY_MAX) { this.emit({ t: 'giveup' }); return; }
      const ms = Math.round(Math.min(60000, 2000 * 2 ** (this.fails - 1)) * (0.85 + Math.random() * 0.3));
      this.emit({ t: 'retry', ms, n: this.fails }); this.retryT = setTimeout(() => this.connect(this.token), ms);
    };
  }
  retry() { if (!this.token) return; this.fails = 0; this.stop = false; this.connect(this.token); }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  menu(op, o = {}) { this.send({ t: 'menu', op, ...o }); }
}
// REST helper: always resolves to an object; non-JSON answers (Cloudflare error pages, proxies) become { error }.
export const httpError = status => status === 429 ? 'アクセスが集中しているか、本日のサーバー利用上限に達しました。しばらく待ってから再試行してください（上限は毎日 日本時間 9:00 にリセットされます）'
  : status >= 500 ? `サーバーが一時的に利用できません（${status}）。しばらくしてから再試行してください` : `サーバーエラー（${status}）`;
export async function api(path, body) {
  let r; try { r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { return { error: 'サーバーに接続できません。通信環境を確認して、しばらくしてから再試行してください' }; }
  if ((r.headers.get('content-type') || '').includes('application/json')) { try { const j = await r.json(); if (!r.ok && !j?.error) return { error: httpError(r.status) }; return j || { error: httpError(r.status) }; } catch {} }
  return { error: httpError(r.status) };
}
