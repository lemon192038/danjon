// The single Durable Object that runs the authoritative World (79 zones, 20 Hz tick, all players, WebSockets).
// It reuses the Node server modules unchanged: generated data is fetched from static assets first, then the game
// modules are imported, the store is pointed at Supabase (Secrets), and REST/WebSocket requests are served.
import { DurableObject } from 'cloudflare:workers';
import crypto from 'node:crypto';
import { WEAPON_TYPES } from '../shared/data/weaponTypes.js';
import { newConn, onMessage, onClose } from '../server/protocol.js';

const GEN_FILES = [...WEAPON_TYPES.map(wt => `types/${wt.id}.json`), 'jobs.json', 'levelSkills.json', 'spells.json', 'content.json'];
const TOKEN_TTL = 30 * 86400000; // persisted login tokens (Node kept them in memory until restart)
const IDLE_PAUSE_MS = 60000; // nobody connected for this long → save everything and stop the tick until someone returns
const tooMany = () => Response.json({ error: 'しばらく待ってから再試行してください' }, { status: 429 });
let mods = null; // module-level: imported once per isolate
// boot diagnostics (shown by the test Worker). genDataFetches counts ONLY the env.ASSETS.fetch() calls that load generated
// data (manifest + parts); it does not include Supabase requests or anything else.
const bootInfo = { attempts: 0, genDataFetches: 0, parts: 0, files: 0, ok: false, error: null };

export class WorldDO extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.world = null; this.conns = new Set(); this.lim = new Map(); this.idleTimer = null; this.booting = null; this.stats = newStats(); }

  // ---------- boot
  boot() { return (this.booting ||= (bootInfo.attempts++, this.doBoot().then(() => { bootInfo.ok = true; bootInfo.error = null; }, e => { this.booting = null; bootInfo.error = String(e?.message || e).slice(0, 500); throw e; }))); }
  async doBoot() {
    const env = this.env, local = env.LOCAL_DEV === '1';
    // development-only switches can never be enabled on the deployed Worker (LOCAL_DEV is only set in .dev.vars)
    process.env.DEV_TOOLS = local && env.DEV_TOOLS === '1' ? '1' : '';
    process.env.DEV_START_GOLD = local && env.DEV_START_GOLD ? String(env.DEV_START_GOLD) : '';
    if (!process.env.DEV_START_GOLD) delete process.env.DEV_START_GOLD;
    if (!mods) {
      // generated data comes packed in a few parts (tools/build-cf-assets.mjs): 1 + parts subrequests instead of one per file.
      // Parts are fetched one after another so only one part's JSON text is held at a time.
      bootInfo.genDataFetches = 0; // counted per load attempt
      const asset = async f => { bootInfo.genDataFetches++; const r = await env.ASSETS.fetch(new Request('https://assets.local/shared/gen/server/' + f)); if (!r.ok) throw new Error(`asset shared/gen/server/${f}: ${r.status} (was tools/build-cf-assets.mjs run during the build?)`); return r.json(); };
      const manifest = await asset('manifest.json'), gen = {};
      for (const p of manifest.parts) { const part = await asset(p.file); for (const f of p.files) { if (!Object.hasOwn(part, f)) throw new Error(`generated data ${f} missing from ${p.file}`); gen[f] = part[f]; } }
      const missing = GEN_FILES.filter(f => !(f in gen)); if (missing.length) throw new Error(`generated data missing: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` (+${missing.length - 5})` : ''}`);
      bootInfo.parts = manifest.parts.length; bootInfo.files = Object.keys(gen).length;
      globalThis.__AEF_GEN__ = gen;
      try {
        const [{ store }, { World }, { DATA }] = await Promise.all([import('../server/store.js'), import('../server/game/world.js'), import('../server/data.js')]);
        mods = { store, World, DATA };
      } finally { delete globalThis.__AEF_GEN__; }
    }
    const { store } = mods;
    // TEST_MODE (only the "danjon-test" Worker, wrangler.test.toml): never talks to Supabase; data lives in memory
    const test = env.TEST_MODE === '1';
    // Supabase writes need an explicit STORE_WRITE=1 (so a forgotten setting can never write next to Render); STORE_READONLY=1 still forces read-only
    const readOnly = !test && (env.STORE_WRITE !== '1' || env.STORE_READONLY === '1');
    if (!test) console.log(`[store] Supabase writes ${readOnly ? 'DISABLED (read-only; set STORE_WRITE=1 to enable)' : 'ENABLED (STORE_WRITE=1)'}`);
    store.configure({ url: test ? '' : env.SUPABASE_URL || '', key: test ? '' : env.SUPABASE_SERVICE_ROLE_KEY || '', memory: test, readOnly, file: false,
      onToken: (t, acc) => { this.ctx.storage.put('tok:' + t, { acc, at: Date.now() }).catch(e => console.error('[token]', e?.message)); } });
    await store.init(); // throws (→ 503, retried on the next request) if Supabase is missing or unreachable: never runs on an empty cache
    const now = Date.now(), keep = [], old = [];
    for (const [k, v] of await this.ctx.storage.list({ prefix: 'tok:' })) (now - v.at < TOKEN_TTL ? keep.push([k.slice(4), v.acc]) : old.push(k));
    store.restoreTokens(keep); if (old.length) await this.ctx.storage.delete(old.slice(0, 128));
  }
  ensureWorld() { if (!this.world) { this.world = new mods.World(); console.log(`[world] started: ${this.world.zones.size} zones`); } return this.world; }

  // ---------- requests
  async fetch(req) {
    try { await this.boot(); } catch (e) { console.error('[boot]', e?.stack || e); return Response.json({ error: 'サーバーを起動できませんでした。しばらくしてから再試行してください', ...(this.env.TEST_MODE === '1' ? { boot: bootInfo } : {}) }, { status: 503 }); }
    const url = new URL(req.url), { store, DATA } = mods;
    this.stats.http++;
    if (this.env.TEST_MODE === '1' && url.pathname.startsWith('/api/__test/')) return this.testApi(url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return this.accept();
    }
    if (url.pathname === '/api/stats' && req.method === 'GET') { const w = this.world; return Response.json({ weapons: DATA.weapons.size, skills: DATA.skills.size, jobs: DATA.jobs.size, dungeons: DATA.dungeons.size, online: w ? w.sessions.size : 0, npcs: w ? w.npcs.list.length : 0 }); }
    if ((url.pathname === '/api/register' || url.pathname === '/api/login') && req.method === 'POST') {
      this.stats[url.pathname === '/api/login' ? 'logins' : 'registers']++;
      if (this.limited(req.headers.get('CF-Connecting-IP') || 'local')) return tooMany();
      const text = await req.text(); if (text.length > 16384) return Response.json({ error: 'too large' }, { status: 413 });
      let b = {}; try { b = JSON.parse(text || '{}') || {}; } catch {}
      return Response.json(url.pathname === '/api/register' ? store.register(b.user, b.pass) : store.login(b.user, b.pass));
    }
    return new Response('not found', { status: 404 });
  }
  limited(ip) { const n = Date.now(); const e = this.lim.get(ip) || { n: 0, t: n }; if (n - e.t > 60000) { e.n = 0; e.t = n; } e.n++; this.lim.set(ip, e); if (this.lim.size > 5000) this.lim.clear(); return e.n > 30; }

  accept() {
    const [client, server] = Object.values(new WebSocketPair()); server.accept();
    const world = this.ensureWorld(), store = mods.store;
    clearTimeout(this.idleTimer); this.idleTimer = null;
    // the game code only needs send/close/readyState/bufferedAmount (same surface as the `ws` package)
    const st = this.stats; st.connects++;
    const ws = { readyState: 1, bufferedAmount: 0, send: d => { if (ws.readyState !== 1) return; if (typeof d === 'string' && d.length > 1048576) return; try { server.send(d); st.msgsOut++; st.bytesOut += d.length; } catch { ws.readyState = 3; } }, close: () => { ws.readyState = 2; try { server.close(1000, 'bye'); } catch {} } };
    const conn = newConn(ws); this.conns.add(conn);
    server.addEventListener('message', ev => { st.msgsIn++; st.bytesIn += ev.data?.length || 0; if (typeof ev.data === 'string' && ev.data.length > 8192) return; onMessage(conn, ev.data, { world, store }); });
    const closed = () => { if (!this.conns.has(conn)) return; this.conns.delete(conn); ws.readyState = 3; onClose(conn, { world }); this.ctx.waitUntil(store.flush(true)); if (!this.conns.size) this.scheduleIdle(); };
    server.addEventListener('close', closed); server.addEventListener('error', closed);
    return new Response(null, { status: 101, webSocket: client });
  }
  scheduleIdle() {
    clearTimeout(this.idleTimer);
    const ms = this.env.LOCAL_DEV === '1' && +this.env.IDLE_PAUSE_MS > 0 ? +this.env.IDLE_PAUSE_MS : IDLE_PAUSE_MS; // shorter only in local tests
    this.idleTimer = setTimeout(async () => { this.idleTimer = null; if (this.conns.size || !this.world) return; const w = this.world; this.world = null; w.saveAll(); w.stop(); console.log('[world] paused (nobody online)'); const ok = await mods.store.drain(); console.log('[world] saved before pause:', ok ? 'ok' : 'pending writes remain (retrying)'); }, ms);
  }

  // ---------- test Worker only (TEST_MODE=1): counters and a CPU probe. Times are measured by Cloudflare (wrangler tail / Workers Logs:
  // CPU time per invocation); Date.now() does not advance during synchronous work inside a Worker, so it cannot measure CPU here.
  testApi(url) {
    const st = this.stats, w = this.world;
    if (url.pathname === '/api/__test/stats') { const secs = Math.max(1, (Date.now() - st.since) / 1000); return Response.json({ ...st, boot: bootInfo, bootSubrequests: bootInfo.genDataFetches /* generated-data fetches at boot only, not Supabase */, seconds: Math.round(secs), online: w ? w.sessions.size : 0, worldRunning: !!w, zones: w ? w.zones.size : 0,
      billedRequestsEstimate: Math.round(st.http + st.msgsIn / 20), perHour: { msgsIn: Math.round(st.msgsIn / secs * 3600), billed: Math.round((st.http + st.msgsIn / 20) / secs * 3600), bytesOutMB: +(st.bytesOut / secs * 3600 / 1048576).toFixed(1) } }); }
    if (url.pathname === '/api/__test/reset') { this.stats = newStats(); return Response.json({ ok: true }); }
    if (url.pathname === '/api/__test/cpu') { // synchronous CPU burn: n scrypt hashes (~25 ms each on a typical CPU)
      const n = Math.min(4000, Math.max(0, +url.searchParams.get('scrypt') || 0)); let h = '';
      for (let i = 0; i < n; i++) h = crypto.scryptSync('probe' + i, 'cpu-probe-salt', 32).toString('hex');
      return Response.json({ ok: true, scrypt: n, approxCpuMs: n * 25, last: h.slice(0, 8) });
    }
    return new Response('not found', { status: 404 });
  }
}
const newStats = () => ({ since: Date.now(), http: 0, connects: 0, logins: 0, registers: 0, msgsIn: 0, bytesIn: 0, msgsOut: 0, bytesOut: 0 });
