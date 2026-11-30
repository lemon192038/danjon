// Server-side persistence. Backends: Supabase (PostgREST, service-role key; used when SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are set) or local JSON files. The game uses a synchronous in-memory cache;
// writes are flushed to the backend asynchronously (write-behind with retry).
// Runs on Node (Render) and inside a Cloudflare Durable Object (nodejs_compat): configuration is read when
// init() runs, not at import time, so the Worker can pass its Secrets in first via store.configure().
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const cfg = { url: '', key: '', dir: '', readOnly: false, file: true, memory: false, onToken: null };
export const memoryRows = new Map(); // memory backend (test Worker only): table:id → data; nothing leaves the process
const safe = s => String(s).toLowerCase().replace(/[^a-z0-9_\-]/g, '');
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex'); // unchanged: existing hashes must keep verifying
const tokens = new Map();
const cache = { accounts: new Map(), chars: new Map(), world: null };
let ready = false;
const badChars = new Set(); // characters whose last save was refused (logged once)

// ---------- backends
const fileBackend = {
  async load() {
    for (const d of ['accounts', 'chars']) fs.mkdirSync(path.join(cfg.dir, d), { recursive: true });
    const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
    for (const f of fs.readdirSync(path.join(cfg.dir, 'accounts'))) { const a = read(path.join(cfg.dir, 'accounts', f)); if (a) cache.accounts.set(a.id, a); }
    for (const f of fs.readdirSync(path.join(cfg.dir, 'chars'))) { const c = read(path.join(cfg.dir, 'chars', f)); if (c) cache.chars.set(c.id, c); }
    cache.world = read(path.join(cfg.dir, 'world.json'));
  },
  async writeMany(table, items) {
    for (const { id, data } of items) {
      const f = table === 'aef_world' ? path.join(cfg.dir, 'world.json') : path.join(cfg.dir, table === 'aef_accounts' ? 'accounts' : 'chars', safe(id) + '.json');
      const tmp = f + '.' + process.pid + '.tmp'; await fs.promises.writeFile(tmp, JSON.stringify(data)); await fs.promises.rename(tmp, f);
    }
  },
};
// New-style secret keys (sb_secret_...) go only in the apikey header; legacy service_role JWTs also as Bearer.
const sbHeaders = () => ({ apikey: cfg.key, 'Content-Type': 'application/json', ...(cfg.key.startsWith('eyJ') ? { Authorization: `Bearer ${cfg.key}` } : {}) });
async function sbSelectAll(table) {
  const out = []; const page = 1000;
  for (let from = 0; ; from += page) {
    const r = await fetch(`${cfg.url}/rest/v1/${table}?select=id,data&order=id`, { headers: { ...sbHeaders(), Range: `${from}-${from + page - 1}` } });
    if (!r.ok) throw new Error(`Supabase load ${table}: ${r.status} ${await r.text()}`);
    const rows = await r.json(); out.push(...rows); if (rows.length < page) return out;
  }
}
const supabaseBackend = {
  async load() {
    for (const r of await sbSelectAll('aef_accounts')) cache.accounts.set(r.id, r.data);
    for (const r of await sbSelectAll('aef_chars')) cache.chars.set(r.id, r.data);
    cache.world = (await sbSelectAll('aef_world')).find(r => r.id === 'main')?.data || null;
  },
  // one upsert request per table per flush (fewer subrequests; same rows as before)
  async writeMany(table, items) {
    const ts = new Date().toISOString();
    const rows = items.map(({ id, data }) => { const row = { id, data, updated_at: ts }; if (table === 'aef_chars') { row.account = data.account || ''; row.name = data.name; } return row; });
    const r = await fetch(`${cfg.url}/rest/v1/${table}?on_conflict=id`, { method: 'POST', headers: { ...sbHeaders(), Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`Supabase write ${table} (${items.length}): ${r.status} ${await r.text()}`);
  },
};
const memoryBackend = { async load() {}, async writeMany(table, items) { for (const { id, data } of items) memoryRows.set(table + ':' + id, data); } };
const backend = () => (cfg.memory ? memoryBackend : cfg.url && cfg.key ? supabaseBackend : fileBackend);

// ---------- write-behind queue (coalesces repeated saves of the same record; failed writes are retried with backoff)
const pending = new Map(), inflight = new Set(); let flushing = null, failures = 0, retryAt = 0;
function queue(table, id, data) { if (cfg.readOnly) return; pending.set(table + ':' + id, { table, id, json: JSON.stringify(data) }); }
async function flushOnce() {
  const items = [...pending.values()]; pending.clear(); for (const it of items) inflight.add(it.table + ':' + it.id);
  const byTable = new Map(); for (const it of items) { if (!byTable.has(it.table)) byTable.set(it.table, []); byTable.get(it.table).push(it); }
  let ok = true;
  for (const [table, list] of byTable) {
    try { await backend().writeMany(table, list.map(it => ({ id: it.id, data: JSON.parse(it.json) }))); }
    catch (e) { ok = false; console.error('[store]', e.message); for (const it of list) if (!pending.has(it.table + ':' + it.id)) pending.set(it.table + ':' + it.id, it); }
  }
  for (const it of items) inflight.delete(it.table + ':' + it.id);
  if (ok) failures = 0; else { failures++; retryAt = Date.now() + Math.min(60000, 2000 * 2 ** Math.min(failures, 5)); }
}
function flush(force = false) {
  if (flushing) return flushing;
  if (!pending.size || (!force && Date.now() < retryAt)) return Promise.resolve();
  flushing = flushOnce().finally(() => { flushing = null; });
  return flushing;
}
const timer = setInterval(() => { flush(); }, 2000); timer?.unref?.();

export const store = {
  get backend() { return cfg.memory ? 'memory' : cfg.url && cfg.key ? 'supabase' : 'file'; },
  // opts: { url, key, dir, readOnly, file:false (refuse the file backend), memory:true (test only), onToken(token, accountId) }
  configure(opts = {}) { Object.assign(cfg, opts); cfg.url = (cfg.url || '').replace(/\/$/, ''); },
  async init() {
    if (ready) return;
    if (!cfg.url && !cfg.key && !cfg.dir && !cfg.memory) this.configure({ url: process.env.SUPABASE_URL || '', key: process.env.SUPABASE_SERVICE_ROLE_KEY || '', dir: process.env.DATA_DIR || path.resolve('saves') });
    if (this.backend === 'file' && !cfg.file) throw new Error('Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
    await backend().load(); ready = true;
    console.log(`[store] ${this.backend}${cfg.readOnly ? ' (read-only)' : ''}: ${cache.accounts.size} accounts, ${cache.chars.size} characters`);
  },
  flush, pendingCount: () => pending.size,
  get readOnly() { return !!cfg.readOnly; },
  // true once the latest queued version of this record has been written to the backend (forces a flush, a few tries);
  // false while it is still pending / failed, and always false when writes are disabled (read-only)
  async confirmSaved(table, id, tries = 3) {
    if (cfg.readOnly) return false; const k = table + ':' + id; const done = () => !pending.has(k) && !inflight.has(k);
    for (let i = 0; i < tries && !done(); i++) await (flushing || flush(true));
    return done();
  },
  async drain(tries = 5) { for (let i = 0; i < tries && (pending.size || flushing); i++) await (flushing || flush(true)); return pending.size === 0; },
  // sessions survive a restart of the Cloudflare Durable Object (Node keeps them in memory only, as before)
  restoreTokens(entries) { for (const [t, acc] of entries) if (cache.accounts.has(acc)) tokens.set(t, acc); },
  register(user, pw) {
    const id = safe(user);
    if (id.length < 3 || id.length > 16) return { error: 'ユーザー名は英数字3〜16文字です' };
    if (!pw || pw.length < 4) return { error: 'パスワードは4文字以上です' };
    if (cache.accounts.has(id)) return { error: 'そのユーザー名は使用されています' };
    const salt = crypto.randomBytes(12).toString('hex');
    this.saveAccount({ id, salt, hash: hashPw(pw, salt), chars: [], created: Date.now() });
    return this.login(user, pw);
  },
  login(user, pw) {
    const acc = cache.accounts.get(safe(user));
    if (!acc || hashPw(pw || '', acc.salt) !== acc.hash) return { error: 'ユーザー名またはパスワードが違います' };
    const token = crypto.randomBytes(24).toString('hex'); tokens.set(token, acc.id); cfg.onToken?.(token, acc.id);
    return { token, account: acc.id };
  },
  auth(token) { return tokens.get(token) || null; },
  account(id) { return cache.accounts.get(safe(id)) || null; },
  saveAccount(acc) { cache.accounts.set(acc.id, acc); queue('aef_accounts', acc.id, acc); },
  listChars(accId) { const a = this.account(accId); return (a?.chars || []).map(cid => cache.chars.get(cid)).filter(Boolean).map(c => ({ id: c.id, name: c.name, level: c.level, job: c.job, look: c.look })); },
  loadChar(cid) { const c = cache.chars.get(cid); return c ? structuredClone(c) : null; },
  // Refuses (returns false) a character whose gold / bank balance is not a finite number: the last good save stays in
  // place and nothing is "repaired" automatically. Only this character is skipped; other saves continue normally.
  saveChar(ch) {
    if (!Number.isFinite(ch.gold) || (ch.bank && !Number.isFinite(ch.bank.bal))) {
      if (!badChars.has(ch.id)) { badChars.add(ch.id); console.error(`[store] NOT saving character ${ch.id} (${ch.name}): gold=${ch.gold} bank=${ch.bank?.bal} — last good save kept`); }
      return false;
    }
    badChars.delete(ch.id);
    if (!ch.account) for (const a of cache.accounts.values()) if (a.chars.includes(ch.id)) ch.account = a.id;
    cache.chars.set(ch.id, structuredClone(ch)); queue('aef_chars', ch.id, ch); return true;
  },
  nameTaken(name) { for (const c of cache.chars.values()) if (c.name === name) return true; return false; },
  worldState() { return cache.world; },
  saveWorldState(o) { cache.world = o; queue('aef_world', 'main', o); },
};
