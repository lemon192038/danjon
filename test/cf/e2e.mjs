// End-to-end test of the Cloudflare build on a local `wrangler dev` (workerd), against a mock Supabase.
// Usage: WRANGLER_BIN=<path to wrangler> node test/cf/e2e.mjs   (needs Playwright/Chromium; never touches real Supabase)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
import { startMock } from './mock-supabase.mjs';
import { runBot } from '../bot.mjs';

const WRANGLER = process.env.WRANGLER_BIN || 'wrangler'; const PORT = 8787, BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = []; const ok = (name, cond, info = '') => { results.push({ name, pass: !!cond, info }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());

// ---------- 1. "existing" data written the way the Node server writes it (Node scrypt hash, Node-created character)
async function legacySeed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aef-legacy-'));
  const code = `import { store } from './server/store.js'; store.configure({ dir: ${JSON.stringify(dir)} }); await store.init();
    const { World } = await import('./server/game/world.js'); const w = new World(); const r = store.register('legacyhero', 'old-pass!');
    const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: d => out.push(JSON.parse(d)), close() {} };
    const s = w.attach(ws, r.account); w.handle(s, { t: 'create', name: '古参勇者', wt: 3, look: { body: 1, hair: 2 } }); await new Promise(r => setTimeout(r, 300));
    const cid = store.account('legacyhero').chars[0]; w.handle(s, { t: 'play', id: cid }); s.ch.gold = 123456; s.ch.level = 37; w.detach(s); w.saveAll(); await store.drain(); w.stop(); process.exit(0);`;
  await new Promise((res, rej) => { const p = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] }); p.on('exit', c => (c ? rej(new Error('legacy seed failed')) : res())); });
  const rd = f => JSON.parse(fs.readFileSync(f, 'utf8'));
  const acc = rd(path.join(dir, 'accounts/legacyhero.json')); const chars = fs.readdirSync(path.join(dir, 'chars')).map(f => rd(path.join(dir, 'chars', f)));
  return { aef_accounts: [{ id: acc.id, data: acc }], aef_chars: chars.map(c => ({ id: c.id, data: c, account: c.account, name: c.name })), aef_world: [{ id: 'main', data: rd(path.join(dir, 'world.json')) }], acc, chars };
}

let dev = null, devLog = '';
async function startDev(extraVars = {}) {
  fs.writeFileSync(path.join(ROOT, '.dev.vars'), Object.entries({ LOCAL_DEV: '1', SUPABASE_URL: `http://127.0.0.1:${mock.port}`, SUPABASE_SERVICE_ROLE_KEY: 'local-dummy-key', STORE_WRITE: '1', IDLE_PAUSE_MS: '4000', ...extraVars }).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  const [cmd, ...pre] = WRANGLER.split(' ');
  dev = spawn(cmd, [...pre, 'dev', '--port', String(PORT), '--ip', '127.0.0.1'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  dev.stdout.on('data', d => { devLog += d; }); dev.stderr.on('data', d => { devLog += d; });
  for (let i = 0; i < 120; i++) { await wait(500); try { if ((await fetch(BASE + '/healthz')).ok) return; } catch {} }
  throw new Error('wrangler dev did not start\n' + devLog.slice(-2000));
}
// stop wrangler AND its workerd child (own process group), then wait until the port is free — otherwise a "restart"
// silently keeps talking to the old instance
async function stopDev() {
  if (!dev) return; const p = dev; dev = null;
  try { process.kill(-p.pid, 'SIGINT'); } catch {} await new Promise(r => { p.on('exit', r); setTimeout(r, 8000); });
  for (let i = 0; i < 40; i++) { try { await fetch(BASE + '/healthz'); } catch { return; } if (i === 10) try { process.kill(-p.pid, 'SIGKILL'); } catch {} await wait(250); }
  throw new Error('wrangler dev did not stop (port still in use)');
}

// a scripted WebSocket client (same protocol as the browser)
async function client(token, { charId = null, create = null } = {}) {
  const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws'); const st = { msgs: [], zone: null, me: null, ents: new Map(), list: [], self: null, chars: null };
  ws.on('message', raw => { const m = JSON.parse(raw); st.msgs.push(m.t); if (m.t === 'authok') { if (create) ws.send(JSON.stringify({ t: 'create', ...create })); else if (charId) ws.send(JSON.stringify({ t: 'play', id: charId })); else ws.send(JSON.stringify({ t: 'chars' })); }
    if (m.t === 'chars') { st.chars = m.list; if (create && m.list.length) ws.send(JSON.stringify({ t: 'play', id: m.list[0].id })); }
    if (m.t === 'zone') st.zone = m; if (m.t === 'self') st.self = m; if (m.t === 's') { st.me = m.me; for (const f of m.full) st.ents.set(f.id, f); st.list = m.ents; } });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.send(JSON.stringify({ t: 'auth', token })); st.ws = ws; st.send = o => ws.send(JSON.stringify(o)); return st;
}
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(100); } return false; };

const mock = await startMock(0);
try {
  const seed = await legacySeed();
  await fetch(`http://127.0.0.1:${mock.port}/__seed`, { method: 'POST', body: JSON.stringify({ aef_accounts: seed.aef_accounts, aef_chars: seed.aef_chars, aef_world: seed.aef_world }) });
  const legacyHash = seed.acc.hash, legacyCid = seed.chars[0].id;
  await startDev();

  // ---------- static delivery (the cause of the "gradient only" bug)
  for (const p of ['/', '/css/style.css', '/js/main.js', '/shared/data/weaponTypes.js', '/shared/gen/index.json', '/shared/gen/types/106.json']) { const r = await fetch(BASE + p); ok(`static ${p}`, r.ok, `${r.status} ${r.headers.get('content-type')}`); }
  { const r = await fetch(BASE + '/no-such-file.js'); ok('missing file is a real 404 (no index.html fallback)', r.status === 404); }
  { const r = await fetch(BASE + '/api/stats'); const j = await r.json(); ok('/api/stats compatible', r.ok && j.weapons > 10000 && j.jobs > 1000 && 'online' in j, JSON.stringify(j)); }

  // ---------- auth: existing account (Node scrypt hash) and new registration
  const L = await post('/api/login', { user: 'legacyhero', pass: 'old-pass!' }); ok('existing account logs in with its unchanged scrypt hash', !!L.token);
  ok('wrong password rejected', !!(await post('/api/login', { user: 'legacyhero', pass: 'nope' })).error);
  const R = await post('/api/register', { user: 'cfnewbie', pass: 'pass1234' }); ok('new registration', !!R.token);
  ok('duplicate registration rejected', !!(await post('/api/register', { user: 'cfnewbie', pass: 'x1234' })).error);

  // ---------- browser: title → login screen → existing account → character select → in game
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1200, height: 720 } }); const perr = [];
  page.on('pageerror', e => perr.push(e.message)); page.on('console', m => { if (m.type() === 'error') perr.push(m.text()); });
  let sentIn = 0, sentAll = 0; page.on('websocket', w => w.on('framesent', f => { sentAll++; if (String(f.payload).startsWith('{"t":"in"')) sentIn++; }));
  await page.goto(BASE + '/'); await page.waitForSelector('#lf', { timeout: 15000 }); ok('login screen shown', true);
  await page.screenshot({ path: path.join(ROOT, 'test/cf/shot-login.png') });
  // a Cloudflare error page (HTML, e.g. error 1027 when the daily quota is used up) must show a readable message
  await page.route('**/api/login', r => r.fulfill({ status: 429, contentType: 'text/html', body: '<html>error code: 1027</html>' }));
  await page.fill('#lu', 'legacyhero'); await page.fill('#lp', 'old-pass!'); await page.click('#lf button[type=submit]'); await wait(500);
  ok('quota/HTML error is shown on the login screen', /利用上限/.test(await page.textContent('#lf .msg')), (await page.textContent('#lf .msg')).slice(0, 40)); await page.unroute('**/api/login');
  await page.fill('#lu', 'legacyhero'); await page.fill('#lp', 'old-pass!'); await page.click('#lf button[type=submit]');
  await page.waitForSelector('.cslot[data-id]', { timeout: 10000 }); ok('character select lists the existing character', (await page.textContent('.clist')).includes('古参勇者'));
  await page.click('.cslot[data-id]'); await wait(2500);
  const inGame = await page.evaluate(() => getComputedStyle(document.querySelector('#screen')).display === 'none' && !!document.querySelector('canvas'));
  ok('entered the game (WebSocket connected, zone loaded)', inGame); await page.screenshot({ path: path.join(ROOT, 'test/cf/shot-game.png') });

  // ---------- input frequency (send-on-change): idle and moving
  sentIn = 0; await wait(3000); const idleRate = sentIn / 3;
  await page.keyboard.down('d'); sentIn = 0; await wait(3000); const moveRate = sentIn / 3; await page.keyboard.up('d');
  await page.mouse.move(600, 360); await page.mouse.down(); sentIn = 0; for (let i = 0; i < 30; i++) { await page.mouse.move(600 + 200 * Math.cos(i / 4), 360 + 150 * Math.sin(i / 4)); await wait(100); } const atkRate = sentIn / 3; await page.mouse.up();
  ok('input messages reduced', idleRate <= 1.5 && moveRate <= 6 && atkRate <= 11, `idle ${idleRate.toFixed(1)}/s, walking ${moveRate.toFixed(1)}/s, attacking+aiming ${atkRate.toFixed(1)}/s (was 20/s always)`);

  // ---------- shared world: a second player sees the browser player
  const B = await client(R.token, { create: { name: 'ニュービー', wt: 1, look: { body: 0, hair: 1 } } });
  await until(() => B.zone && B.me); const browserChar = seed.chars[0];
  const seen = await until(() => [...B.ents.values()].some(e => e.name === '古参勇者'), 10000);
  ok('other player is visible in the same world', seen, `zone ${B.zone?.id}`);

  // ---------- gameplay: combat / dungeon / NPC via the existing bot
  const bot = await runBot(BASE, { wt: 5, seconds: 6, name: 'cfbot' });
  ok('bot entered a dungeon (zone kind dungeon received)', bot.dungeonEntered === true);
  ok('combat, skills and dungeon work (bot)', bot.snaps > 50 && (bot.dmg > 0 || bot.kills > 0), `snaps ${bot.snaps}, dmg ${Math.round(bot.dmg)}, kills ${bot.kills}`);
  ok('79 overworld zones created', /\[world\] started: (\d+) zones/.test(devLog) && +devLog.match(/\[world\] started: (\d+) zones/)[1] >= 79, devLog.match(/\[world\] started: \d+ zones/)?.[0]);

  // ---------- reconnect: drop the socket and resume with the same token
  B.ws.close(); await wait(500); const B2 = await client(R.token, { charId: B.self?.ch?.id || (await (async () => { const c = await client(R.token); await until(() => c.chars); c.ws.close(); return c.chars[0].id; })()) });
  ok('reconnect resumes the character', await until(() => B2.zone && B2.me), B2.zone?.id);

  // ---------- persistence: save with injected failures (retry), then check the mock DB
  await fetch(`http://127.0.0.1:${mock.port}/__fail?n=2`, { method: 'POST' });
  B2.ws.close(); await page.close(); await wait(9000);
  const dump = await (await fetch(`http://127.0.0.1:${mock.port}/__dump`)).json(); const log = await (await fetch(`http://127.0.0.1:${mock.port}/__log`)).json();
  const legacy = dump.aef_chars.find(r => r.id === legacyCid)?.data, newbie = dump.aef_accounts.find(r => r.id === 'cfnewbie')?.data;
  ok('failed writes were retried', log.some(l => l.fail) && log.slice(log.findIndex(l => l.fail)).some(l => !l.fail), `${log.filter(l => l.fail).length} injected failures, ${log.filter(l => !l.fail).length} writes`);
  ok('existing character kept (level/gold) and saved', legacy && legacy.level === 37 && legacy.gold >= 123456 && legacy.name === '古参勇者', legacy && `Lv${legacy.level} ${legacy.gold}G pos ${legacy.pos?.zone}`);
  ok('existing password hash untouched', dump.aef_accounts.find(r => r.id === 'legacyhero')?.data.hash === legacyHash);
  ok('new account + character saved', newbie && newbie.chars.length === 1 && dump.aef_chars.some(r => r.id === newbie.chars[0]));
  ok('world state saved', !!dump.aef_world.find(r => r.id === 'main')?.data);
  ok('idle pause after everyone left', /\[world\] paused/.test(devLog) && /saved before pause: ok/.test(devLog));
  const realErr = perr.filter(e => !/status of 429/.test(e)); ok('no page errors (besides the simulated 429)', realErr.length === 0, realErr.slice(0, 3).join(' | '));

  // ---------- restart of the Durable Object: data reloads from "Supabase" and the old token still works
  await stopDev(); await startDev();
  const C = await client(L.token, { charId: legacyCid }); ok('login token survives a restart', await until(() => C.zone && C.me), C.zone?.id); C.ws.close();
  { const r = await post('/api/login', { user: 'cfnewbie', pass: 'pass1234' }); ok('account created on Cloudflare logs in after restart', !!r.token); }
  ok('STORE_WRITE=1: writes enabled and saved to Supabase', /Supabase writes ENABLED/.test(devLog) && log.some(l => l.t === 'aef_chars' && !l.fail));

  // ---------- read-only (STORE_WRITE not set): play, buy, register, disconnect, idle pause — nothing reaches Supabase
  const mockGet = async p => (await fetch(`http://127.0.0.1:${mock.port}${p}`)).json();
  await stopDev(); const pre = devLog.length; await startDev({ STORE_WRITE: '' });
  const writesBefore = (await mockGet('/__log')).filter(l => !l.loadFail).length; const dumpBefore = JSON.stringify(await mockGet('/__dump'));
  { const r = await post('/api/register', { user: 'rouser', pass: 'pass1234' }); const lg = await post('/api/login', { user: 'legacyhero', pass: 'old-pass!' });
    const D = await client(lg.token, { charId: legacyCid }); const inGame = await until(() => D.zone && D.me);
    D.send({ t: 'menu', op: 'buy', kind: 'item', ref: 'hp', n: 1 }); D.send({ t: 'chat', v: 'read-only check' }); await wait(1500); D.ws.close();
    const E2 = await client(r.token, { create: { name: '読取専用', wt: 2, look: {} } }); const e2in = await until(() => E2.zone && E2.me); E2.ws.close();
    await wait(9000); // past the idle pause (4 s): saveAll + drain run, but must not write
    const writesAfter = (await mockGet('/__log')).filter(l => !l.loadFail).length;
    ok('read-only: no Supabase writes (play, buy, new account, disconnect, idle pause)', inGame && e2in && /Supabase writes DISABLED/.test(devLog.slice(pre)) && /\[world\] paused/.test(devLog.slice(pre)) && writesAfter === writesBefore && JSON.stringify(await mockGet('/__dump')) === dumpBefore, `${writesAfter - writesBefore} writes`); }

  // ---------- Supabase load fails: 503, no World started on an empty cache, nothing written; recovers once Supabase answers
  await stopDev(); await fetch(`http://127.0.0.1:${mock.port}/__failLoad?n=1000`, { method: 'POST' }); const pre2 = devLog.length; await startDev();
  { const st = await fetch(BASE + '/api/stats'); const lg = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'legacyhero', pass: 'old-pass!' }) });
    let wsRefused = false; try { const F = await client('x'); await wait(800); wsRefused = F.ws.readyState !== 1; } catch { wsRefused = true; }
    await until(() => /\[boot\]/.test(devLog.slice(pre2)), 5000); // wrangler prints the log a little after the response
    const after = devLog.slice(pre2); const writes = (await mockGet('/__log')).filter(l => !l.loadFail).length;
    ok('Supabase load failure: 503 and no empty World', st.status === 503 && lg.status === 503 && wsRefused && !/\[world\] started/.test(after) && /\[boot\]/.test(after) && writes === writesBefore, `stats ${st.status}, login ${lg.status}, ws refused ${wsRefused}, world started ${/\[world\] started/.test(after)}, boot error logged ${/\[boot\]/.test(after)}, writes ${writes - writesBefore}`);
    await fetch(`http://127.0.0.1:${mock.port}/__failLoad?n=0`, { method: 'POST' });
    const j = await (await fetch(BASE + '/api/stats')).json(); ok('recovers on the next request once Supabase answers', j.weapons > 10000, JSON.stringify(j).slice(0, 60)); }
  await browser.close();
} catch (e) { ok('e2e run', false, e.stack); }
finally { await stopDev(); mock.srv.close(); try { fs.unlinkSync(path.join(ROOT, '.dev.vars')); } catch {} }
fs.writeFileSync(path.join(os.tmpdir(), 'aef-cf-dev.log'), devLog);
const failed = results.filter(r => !r.pass); console.log(`\n${results.length - failed.length}/${results.length} passed`); if (failed.length) { console.log(devLog.split('\n').filter(l => /error|Error|\[store\]|\[boot\]/.test(l)).slice(-15).join('\n')); }
process.exit(failed.length ? 1 : 0);
