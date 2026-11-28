// Free-plan verification against the TEST Worker "danjon-test" (wrangler.test.toml, TEST_MODE: in-memory data, no Supabase).
// Usage: node test/cf/verify-test-worker.mjs <https://danjon-test.<subdomain>.workers.dev> [minutes=10] [players=10] [--tail]
//   --tail  also runs `npx wrangler@4.169.0 tail danjon-test --format json` and reports Cloudflare's CPU/wall time per invocation
// Refuses to run against anything that is not in TEST_MODE (so production "danjon" can never be load-tested by accident).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import WebSocket from 'ws';

const [BASE, MIN = '10', N = '10'] = process.argv.slice(2).filter(a => !a.startsWith('--')); const TAIL = process.argv.includes('--tail');
if (!BASE) { console.error('usage: node test/cf/verify-test-worker.mjs <test worker URL> [minutes] [players] [--tail]'); process.exit(2); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const out = { base: BASE, at: new Date().toISOString(), steps: [] }; const step = (name, o) => { out.steps.push({ name, ...o }); console.log(name, JSON.stringify(o)); };
const req = async (p, opt = {}) => { const t = Date.now(); try { const r = await fetch(BASE + p, opt); const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {} return { status: r.status, ms: Date.now() - t, json: j, text: j ? undefined : txt.slice(0, 160) }; } catch (e) { return { status: 0, ms: Date.now() - t, error: String(e.message) }; } };
const post = (p, b) => req(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

// 0. guard: must be the TEST_MODE worker
const g = await req('/api/__test/stats'); if (g.status !== 200 || !g.json || !('msgsIn' in g.json)) { console.error('Not a TEST_MODE worker (', g.status, ') — aborting.'); process.exit(2); }

let tail = null; const cpu = [];
if (TAIL) { tail = spawn('npx', ['wrangler@4.169.0', 'tail', 'danjon-test', '--format', 'json'], { stdio: ['ignore', 'pipe', 'inherit'] }); let buf = '';
  tail.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n{')) >= 0 || (buf.trim().endsWith('}') && (i = buf.length))) { const chunk = buf.slice(0, i); buf = buf.slice(i + 1); try { const e = JSON.parse(chunk); cpu.push({ url: e.event?.request?.url?.replace(BASE, '') || e.eventType || '?', outcome: e.outcome, cpuTime: e.cpuTime, wallTime: e.wallTime, exceptions: (e.exceptions || []).map(x => x.message).slice(0, 2) }); } catch {} if (i === buf.length) break; } });
  await wait(6000); }

// 1. Durable Object CPU limit probe (each call is ONE invocation; ~25 ms CPU per scrypt)
for (const n of [0, 1, 4, 40, 400, 1300]) step(`cpu probe scrypt=${n} (~${n * 25} ms CPU)`, await post(`/api/__test/cpu?scrypt=${n}`, {}));
// 2. World initialisation (first WebSocket upgrade creates the World) and scrypt auth
const reg = await post('/api/register', { user: 'probe' + Date.now().toString(36).slice(-8), pass: 'probe-pass' }); step('register (2x scrypt)', { status: reg.status, ms: reg.ms, ok: !!reg.json?.token });
const login = await post('/api/login', { user: reg.json?.account || 'x', pass: 'probe-pass' }); step('login (1x scrypt)', { status: login.status, ms: login.ms, ok: !!login.json?.token });
// 3. overage display (simulated in the Worker; no real quota is consumed)
step('simulated quota: /api/login', await post('/api/login?simulate=quota', { user: 'x', pass: 'y' }));
step('simulated quota: /ws', await req('/ws?simulate=quota'));

// 4. N players for MIN minutes, all in the same town (worst case for broadcast), realistic input rates
await post('/api/__test/reset', {});
const rates = { idle: 1.0, walk: 4.0, attack: 9.3 }; const mix = [['idle', 0.3], ['walk', 0.4], ['attack', 0.3]];
let sent = 0, wire = 0, payload = 0, errors = 0; const bots = [];
for (let i = 0; i < +N; i++) {
  const r = await post('/api/register', { user: `load${i}${Date.now().toString(36).slice(-6)}`, pass: 'probe-pass' }); if (!r.json?.token) { errors++; continue; }
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws'); const b = { ws, me: null, mode: 'idle' }; bots.push(b);
  ws.on('open', () => { ws._socket.on('data', d => { wire += d.length; }); ws.send(JSON.stringify({ t: 'auth', token: r.json.token })); });
  ws.on('message', d => { payload += d.length; const m = JSON.parse(d); if (m.t === 'authok') ws.send(JSON.stringify({ t: 'create', name: '検証' + i, wt: 1 + i * 7, look: {} })); if (m.t === 'chars' && m.list.length) ws.send(JSON.stringify({ t: 'play', id: m.list[0].id })); if (m.t === 's') b.me = m.me; });
  ws.on('error', () => { errors++; }); await wait(300);
}
const end = Date.now() + +MIN * 60000; let tick = 0; const t0 = Date.now(); wire = 0; payload = 0;
while (Date.now() < end) {
  tick++;
  for (const b of bots) {
    if (tick % 20 === 1) { let x = Math.random(); b.mode = mix.find(([, p]) => (x -= p) < 0)?.[0] || 'idle'; }
    if (b.ws.readyState !== 1 || !b.me || Math.random() >= rates[b.mode] / 20) continue;
    const a = tick / 15; b.ws.send(JSON.stringify({ t: 'in', mx: b.mode === 'idle' ? 0 : Math.cos(a), my: b.mode === 'idle' ? 0 : Math.sin(a), ax: Math.round(b.me.x + 60 * Math.cos(a)), ay: Math.round(b.me.y + 60 * Math.sin(a)), atk: b.mode === 'attack', spc: false, au: 0 })); sent++;
  }
  await wait(50);
}
const secs = (Date.now() - t0) / 1000; const s = (await req('/api/__test/stats')).json;
const billedPerHour = s.perHour.billed; const hoursFor100k = 100000 / Math.max(1, billedPerHour);
step(`load: ${bots.length} players × ${MIN} min`, { errors, clientMsgsPerSecPerPlayer: +(sent / secs / Math.max(1, bots.length)).toFixed(2), downKBpsPerPlayer: { payload: +(payload / secs / 1024 / Math.max(1, bots.length)).toFixed(1), onWire: +(wire / secs / 1024 / Math.max(1, bots.length)).toFixed(1) }, server: s, billedRequestsPerHour: billedPerHour, hoursUntil100kPerDay: +hoursFor100k.toFixed(1) });
for (const b of bots) b.ws.close();
await wait(3000); if (tail) { tail.kill('SIGINT'); await wait(1500); out.cpu = cpu; console.log('Cloudflare CPU per invocation (ms):'); for (const c of cpu.filter(c => c.cpuTime != null).slice(0, 60)) console.log(` ${String(c.cpuTime).padStart(6)} cpu / ${String(c.wallTime).padStart(6)} wall  ${c.outcome}  ${c.url}`); }
fs.writeFileSync('cf-verify-result.json', JSON.stringify(out, null, 2)); console.log('\nsaved cf-verify-result.json'); process.exit(0);
