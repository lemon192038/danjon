// ボスの玉座 (Throne of Bosses): boss-rush tower. One arena per floor and character (no sharing → progress never mixes
// between players), one boss whose behaviour is a RULE below (not the generic monster AI). The server decides every clear;
// the floor record is saved to the store right away and the next floor opens only after the save is confirmed.
// Extending: add a floor to shared/data/throne.js and a RULES[<rule>] entry here ({ init?(c), tick(c) }).
import { THRONE, THRONE_FLOORS, THRONE_TYPES } from '../../shared/data/throne.js';
import { Zone } from './zone.js';
import { makeBoss } from './monsters.js';
import { applyStatus } from './combat.js';
import { grantXp } from './progress.js';
import { store } from '../store.js';
import { TILE } from '../../shared/constants.js';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

// ── geometry (same shapes the client draws for 'tele': circle / arc / rect)
function inShape(sh, x, y) {
  const dx = x - sh.x, dy = y - sh.y;
  if (sh.s === 'circle') return Math.hypot(dx, dy) <= sh.r && !(sh.r0 && Math.hypot(dx, dy) < sh.r0);
  if (sh.s === 'arc') { if (Math.hypot(dx, dy) > sh.r) return false; let d = Math.atan2(dy, dx) - sh.a; d = Math.atan2(Math.sin(d), Math.cos(d)); return Math.abs(d) <= sh.ar * Math.PI / 360; }
  if (sh.s === 'rect') { const c = Math.cos(sh.a), s = Math.sin(sh.a); const u = dx * c + dy * s, v = -dx * s + dy * c; return u >= 0 && u <= sh.l && Math.abs(v) <= sh.w / 2; }
  return false;
}

export class Throne {
  constructor(world) { this.world = world; this.unsaved = new Map(); } // chId → { floor, state: saving|retry|readonly }
  prog(ch) { return ch.progress.throne ||= { cleared: 0, best: 0, at: {} }; }
  err(s, v) { s.send({ t: 'err', v }); }

  // ── panel
  panel(s, extra = {}) {
    const ch = s.ch, T = this.prog(ch), z = s.actor?.zone, P = this.unsaved.get(ch.id), max = THRONE.maxFloor;
    s.send({ t: 'open', service: 'throne', data: {
      name: THRONE.name, desc: THRONE.desc, recLv: THRONE.recLv, max, cleared: T.cleared, best: T.best, next: T.cleared >= max ? null : T.cleared + 1,
      save: P ? { state: P.state, floor: P.floor } : { state: T.cleared ? 'saved' : 'none', floor: T.cleared },
      where: z?.throne ? { floor: z.throne.floor, done: z.throne.done } : z?.kind === 'town' ? 'town' : 'field',
      floors: THRONE_FLOORS.map(f => ({ floor: f.floor, name: f.name, portrait: f.portrait, type: THRONE_TYPES[f.type], tk: f.type, desc: f.desc, hint: f.hint, lv: f.lv, cleared: T.cleared >= f.floor })),
      ...extra } });
  }
  menu(s, m) { if (m.act === 'start') return this.start(s, m.floor | 0); if (m.act === 'leave') return this.leave(s); return this.panel(s); }

  // ── entering a floor
  start(s, want) {
    const ch = s.ch, T = this.prog(ch), z = s.actor.zone, max = THRONE.maxFloor;
    if (z.throne && !z.throne.done) return this.err(s, '戦闘中は次の階層へ進めない');
    if (!z.throne && z.kind !== 'town') return this.err(s, 'ボスの玉座へは街から向かえる');
    if (this.unsaved.has(ch.id)) return this.err(s, `第${this.unsaved.get(ch.id).floor}層のクリアの保存を確認できるまで、次へは進めない`);
    const open = Math.min(max, T.cleared + 1), floor = want || open;
    if (floor < 1 || floor > open) return this.err(s, `今は第${open}層まで挑戦できる`);
    const F = THRONE_FLOORS[floor - 1]; if (!F || !RULES[F.rule]) return this.err(s, 'この階層はまだ準備中');
    const ret = z.throne ? z.returnTo : z.id; const rz = this.world.zones.get(ret); const city = rz?.cityId || this.world.cityNear(rz) || 'haven';
    const key = `throne:${ch.id}:${floor}:${Date.now().toString(36)}`; // own arena per character and attempt
    const az = new Zone(this.world, key, { kind: 'interior', city, bldg: { id: 'throne_' + key, name: `${THRONE.name} 第${floor}層 ― ${F.name}`, t: 'arena', size: 'L' }, door: null });
    az.kind = 'arena'; az.returnTo = ret; az.map.npcs = []; az.name = `${THRONE.name} 第${floor}層 ― ${F.name}`;
    az.throne = { floor, def: F, done: false, owner: ch.id, box: arenaBox(az), bosses: [] };
    this.world.zones.set(key, az);
    this.spawnBoss(az, F);
    this.world.enterZone(s, az);
    const B = az.throne.box; s.actor.x = B.cx; s.actor.y = B.y1 - 24;
    s.send({ t: 'toast', v: `第${floor}層 ${F.name}（${THRONE_TYPES[F.type]}）`, cls: 'big' }); s.send({ t: 'chat', from: 'system', v: `【${F.name}】${F.hint}` });
    return az;
  }
  spawnBoss(az, F, at, hpFrac = 1, extra = {}) {
    const B = az.throne.box; const b = makeBoss(F.base, F.lv, 'NORMAL', 1);
    b.name = F.name; b.sprite = F.sprite; b.abilities = []; b.allAbilities = []; b.maxHp = Math.round(b.maxHp * F.hp); b.hp = Math.max(1, Math.round(b.maxHp * hpFrac));
    b.resist = { status: 1 }; b.img = F.img; b.xp = 0; b.gold = 0; /* rewards only on a floor's first clear (replays cannot farm) */ b.throne = { rule: F.rule, lead: !az.throne.bosses.some(x => !x.dead), S: az.throne.S ||= {} }; Object.assign(b, extra);
    const p = at || { x: B.cx, y: B.cy - 20 }; b.x = p.x; b.y = p.y; b.home = [p.x, p.y]; az.add(b); az.throne.bosses.push(b); return b;
  }
  leave(s) {
    const z = s.actor.zone; if (!z.throne) return this.err(s, 'ボスの玉座の中ではない');
    s.actor.invertUntil = 0; const to = this.world.zones.get(z.returnTo) || this.world.zones.get('haven'); this.world.enterZone(s, to); this.panel(s);
  }

  // ── boss behaviour (called from monsterTick for actors with .throne)
  bossTick(z, b, now, dt) {
    b.vx = b.vy = 0; const T = z.throne; if (!T || T.done || !b.throne.lead) return;
    const rule = RULES[b.throne.rule]; const c = ctx(this, z, b, now, dt);
    if (!b.throne.S.init) { b.throne.S.init = true; rule.init?.(c); }
    if (c.players.length) rule.tick(c);
  }
  // damage a player deals to a throne boss (combat.js, before HP is reduced); the rule may change or cancel it
  onHit(z, src, tgt, dmg, o, now) {
    const T = z.throne; if (!T || T.done || !tgt.throne) return dmg; const rule = RULES[tgt.throne.rule]; if (!rule?.onHit || !tgt.throne.S.init) return dmg;
    const atk = src.ownerId ? z.actors.get(src.ownerId) || src : src; const r = rule.onHit(ctx(this, z, tgt, now, 0), atk, dmg, o || {});
    return Number.isFinite(r) ? Math.max(0, Math.round(r)) : dmg;
  }
  blocksSkill(a) { const z = a.zone; return !!z?.throne && !z.throne.done && z.areas.some(r => r.throneBlank && Math.hypot(a.x - r.x, a.y - r.y) <= r.r); }

  // ── clear: server-side only (the boss died in this player's arena)
  onBossKilled(z, b) {
    const T = z.throne; if (!T || T.done) return;
    if (RULES[b.throne.rule].onDeath?.(ctx(this, z, b, z.now, 0)) === false) return; // e.g. the other twin is still standing
    T.done = true; z.areas = z.areas.filter(r => !r.throne); for (const p of z.players) p.invertUntil = 0;
    for (const a of z.actors.values()) if (a.kind === 'monster' && !a.dead && (a.throneDecoy || a.throne)) { a.xp = 0; a.gold = 0; z.kill(a, b, z.now); }
    z.fx({ t: 'bossdown', n: b.name });
    for (const p of [...z.players]) if (p.session && p.ch.id === T.owner) this.clear(p.session, T.floor);
  }
  clear(s, floor) {
    const ch = s.ch, Tp = this.prog(ch), F = THRONE_FLOORS[floor - 1];
    const first = floor === Tp.cleared + 1; // replays of cleared floors give neither progress nor rewards (no double registration)
    s.send({ t: 'toast', v: `第${floor}層 突破！ ${F.name} 撃破`, cls: 'big' });
    if (!first) return this.panel(s, { result: { floor, first: false } });
    Tp.cleared = floor; Tp.best = Math.max(Tp.best, floor); Tp.at[floor] = Date.now();
    const gold = 1500 * floor * floor, xp = 4000 * floor * floor; ch.gold += gold; grantXp(ch, xp, n => this.world.note(s, n));
    let title = null; if (floor === THRONE.maxFloor && !ch.progress.titles.includes('玉座の覇者')) { title = '玉座の覇者'; ch.progress.titles.push(title); this.world.note(s, { t: 'title', v: title }); }
    this.persist(s, floor, { gold, xp, title });
  }
  // Save right away and confirm; until confirmed the next floor stays closed. Failed saves are retried in the background.
  persist(s, floor, reward, tries = 0) {
    const ch = s.ch; this.unsaved.set(ch.id, { floor, state: 'saving' });
    if (s.actor) this.world.save(s); const queued = store.saveChar(ch);
    this.panel(s, { result: { floor, first: true, reward } }); this.world.sendSelf(s);
    const check = async () => {
      const ok = queued && await store.confirmSaved('aef_chars', ch.id);
      const live = this.world.sessions.get(ch.id); const out = live || s;
      if (ok) { this.unsaved.delete(ch.id); out.send({ t: 'toast', v: `第${floor}層のクリアを保存した` }); if (live) this.panel(live, { result: { floor, first: true, reward } }); return; }
      const readonly = store.readOnly; this.unsaved.set(ch.id, { floor, state: readonly ? 'readonly' : 'retry' });
      out.send({ t: 'err', v: readonly ? 'サーバーが読み取り専用のため、クリアを保存できない（次の階層は開かない）' : 'クリアの保存を確認できない。自動で再試行している' });
      if (live) this.panel(live, { result: { floor, first: true, reward } });
      if (!readonly && tries < 30) setTimeout(() => { const l = this.world.sessions.get(ch.id); if (l) this.persist(l, floor, reward, tries + 1); else { store.saveChar(ch); this.recheck(ch, floor, tries + 1); } }, 5000);
    };
    check().catch(e => console.error('[throne] save check', e?.message || e));
  }
  recheck(ch, floor, tries) { store.confirmSaved('aef_chars', ch.id).then(ok => { if (ok) this.unsaved.delete(ch.id); else if (tries < 30) setTimeout(() => { store.saveChar(ch); this.recheck(ch, floor, tries + 1); }, 5000); }); }
}

// walkable bounds of the arena (tile centres that are not blocking)
function arenaBox(z) {
  const m = z.map; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) { const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2; if (z.blocked(x, y)) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

// rule context: helpers shared by every boss
function ctx(th, z, b, now, dt, S = b.throne.S, short = false) {
  const T = z.throne, F = T.def, B = T.box;
  const players = [...z.players].filter(p => !p.dead);
  const c = { th, z, b, S, F, B, now, dt, players, T, short,
    pct: k => p => Math.round(p.maxHp * k * (1 + (F.floor - 1) * 0.06)), // damage as a share of the target's max HP (level independent)
    hurt(p, n) { if (!p || p.dead || T.done || p.invulnUntil > z.now) return; n = Math.max(1, Math.round((typeof n === 'function' ? n(p) : n) * (S.mul || 1))); p.hp -= n; z.fx({ t: 'dmg', x: Math.round(p.x), y: Math.round(p.y - 10), v: n, c: 0, e: 'phys', a: 1 }); if (p.hp <= 0) { p.hp = 0; z.kill(p, b, z.now); } },
    // telegraph a shape, resolve after `d` ms against everyone still inside (dodging = invulnerable = safe)
    tele(sh, d, dmg, e = 'phys', then) { z.fx({ t: 'tele', ...sh, d, e }); z.schedule(z.now + d, () => { if (T.done) return; for (const p of [...z.players]) if (!p.dead && inShape(sh, p.x, p.y)) { c.hurt(p, dmg); then?.(p); } }); },
    area(x, y, r, el, dur, extra = {}) { const a = { owner: b, x, y, r, until: z.now + dur, tick: 1e9, next: Infinity, opt: { el }, e: {}, throne: true, ...extra }; z.addArea(a); return a; }, // visual only
    say(v) { z.fx({ t: 'say', id: b.id, v }); },
    note(k, v, ms = 2500) { if ((S['_' + k] || 0) > z.now) return; S['_' + k] = z.now + ms; c.say(v); }, // throttled line
    announce(v) { for (const p of z.players) p.session?.send({ t: 'toast', v, cls: 'big' }); },
    hpf: () => b.hp / b.maxHp,
    target: () => players.reduce((best, p) => (!best || Math.hypot(p.x - b.x, p.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y) ? p : best), null),
    chase(spd, keep = 40) { const p = c.target(); if (!p) return; const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1; b.facing = Math.atan2(dy, dx); if (d > keep) { b.vx = dx / d * spd; b.vy = dy / d * spd; } },
    line(x, y, a, w = 16, l) { l ||= Math.hypot(B.w, B.h) + 40; return { s: 'rect', x: x - Math.cos(a) * 20, y: y - Math.sin(a) * 20, a, l, w }; },
    half(side) { return { s: 'rect', x: side < 0 ? B.x0 - 8 : B.cx, y: B.cy, a: 0, l: B.w / 2 + 8, w: B.h + 24 }; }, // side -1 = left, +1 = right
    all() { return { s: 'rect', x: B.x0 - 8, y: B.cy, a: 0, l: B.w + 16, w: B.h + 24 }; },
    act(p) { const t = p.action?.type || (p.attackHeld ? 'attack' : ''); return t ? t + ':' + (p.action?.id || p.action?.skill?.id || '') : ''; }, // what the player is doing (observed by meta bosses)
    moved(p) { const k = 'mv' + p.id, o = S[k]; S[k] = [p.x, p.y]; return !!o && Math.hypot(p.x - o[0], p.y - o[1]) > 0.6; },
  };
  return c;
}

// ── rules: one per boss. tick(c) runs every server step (20 Hz) while the boss lives; onHit(c, attacker, dmg, o) may change
// the damage a player deals to the boss (0 = nothing gets through). c.short = running as a borrowed power of 無人の王座.
const RULES = {
  // 1. 歯車の王: survive the barrage (red gears hurt on touch, blue gears only if you move, beams), then 10 s to strike.
  gearKing: {
    init(c) { Object.assign(c.S, { ph: 'attack', until: c.now + (c.short ? 7000 : 15000), gears: [], beams: [], spawn: 0, beam: c.now + 2500, round: 0 }); c.announce('歯車が回り始めた――耐え抜け'); },
    tick(c) {
      const { S, b, B, now, dt } = c; b.x = b.home[0]; b.y = b.home[1];
      if (S.ph === 'rest') { b.invulnUntil = 0; if (now >= S.until) { S.ph = 'attack'; S.round++; S.until = now + (c.short ? 7000 : 15000 + S.round * 1500); S.beam = now + 1800; c.say('再起動'); } return; }
      b.invulnUntil = S.until + 50;
      if (now >= S.spawn) { S.spawn = now + Math.max(320, 760 - S.round * 120); const red = Math.random() < 0.55, side = Math.floor(Math.random() * 4), sp = rnd(70, 110) + S.round * 12;
        const [x, y, vx, vy] = side === 0 ? [B.x0 - 10, rnd(B.y0, B.y1), sp, rnd(-20, 20)] : side === 1 ? [B.x1 + 10, rnd(B.y0, B.y1), -sp, rnd(-20, 20)] : side === 2 ? [rnd(B.x0, B.x1), B.y0 - 10, rnd(-20, 20), sp] : [rnd(B.x0, B.x1), B.y1 + 10, rnd(-20, 20), -sp];
        S.gears.push({ a: c.area(x, y, 13, red ? 'fire' : 'water', 60000), vx, vy, red }); }
      if (now >= S.beam) { S.beam = now + Math.max(1800, 3600 - S.round * 500); const p = c.target(); const a = Math.atan2((p?.y ?? B.cy) - b.y, (p?.x ?? B.cx) - b.x) + rnd(-0.25, 0.25); const sh = c.line(b.x, b.y, a, 26);
        c.z.fx({ t: 'tele', ...sh, d: 900, e: 'thunder' }); S.beams.push({ sh, from: now + 900, to: now + 2100 }); }
      for (const g of S.gears) { g.a.x += g.vx * dt / 1000; g.a.y += g.vy * dt / 1000; }
      S.gears = S.gears.filter(g => { const out = g.a.x < B.x0 - 30 || g.a.x > B.x1 + 30 || g.a.y < B.y0 - 30 || g.a.y > B.y1 + 30; if (out) g.a.until = 0; return !out; });
      S.beams = S.beams.filter(x => now < x.to);
      for (const p of c.players) { const mv = c.moved(p);
        for (const g of S.gears) if (Math.hypot(p.x - g.a.x, p.y - g.a.y) < g.a.r + 5 && (g.red || mv)) c.hurt(p, 10); /* 10 per frame while touching */
        for (const x of S.beams) if (now >= x.from && inShape(x.sh, p.x, p.y)) c.hurt(p, 10); }
      for (const x of S.beams) if (now >= x.from && !x.shown) { x.shown = true; c.z.fx({ t: 'tele', ...x.sh, d: x.to - x.from, e: 'thunder' }); }
      if (now >= S.until) { S.ph = 'rest'; S.until = now + (c.short ? 6000 : 10000); for (const g of S.gears) g.a.until = 0; S.gears = []; S.beams = []; c.announce(`歯車の王が完全に停止した！ ${c.short ? 6 : 10}秒間だけ攻撃が通る`); c.say('……'); }
    },
  },
  // 2. 傀儡王: strings invert your controls (dodge cuts them); a puppet mirrors you through the arena centre and explodes.
  puppetKing: {
    init(c) { Object.assign(c.S, { claw: c.now + 2200, str: c.now + 3000, pup: c.now + 4500, pups: [] }); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf(); c.chase(32, 70); const p = c.target(); if (!p) return;
      for (const q of c.players) if (q.invertUntil > now && q.action?.type === 'dodge') { q.invertUntil = 0; q.session?.send({ t: 'toast', v: '糸を断ち切った！' }); }
      if (now >= S.str) { S.str = now + (lf < 0.5 ? 3800 : 5200); const a0 = Math.atan2(p.y - b.y, p.x - b.x); c.say('踊れ');
        for (const da of lf < 0.5 ? [-0.35, 0.35] : [0]) c.tele(c.line(b.x, b.y, a0 + da, 20), 900, c.pct(0.08), 'dark', q => { q.invertUntil = z.now + 4500; q.session?.send({ t: 'toast', v: '糸に操られた！ 操作が反転する（回避で断ち切れる）', cls: 'big' }); }); }
      if (now >= S.pup) { S.pup = now + (lf < 0.5 ? 3600 : 5000); S.pups.push({ p, a: c.area(2 * B.cx - p.x, 2 * B.cy - p.y, 14, 'dark', 4200), arm: now + 2200 }); c.say('人形よ'); }
      S.pups = S.pups.filter(u => { if (u.done) return u.a.until > now; if (now < u.arm) { u.a.x = 2 * B.cx - u.p.x; u.a.y = 2 * B.cy - u.p.y; return true; } /* mirrors you until it arms */
        u.done = true; u.a.until = now + 1100; c.tele({ s: 'circle', x: u.a.x, y: u.a.y, r: 54 }, 1000, c.pct(0.26), 'fire'); return true; });
      if (now >= S.claw) { S.claw = now + 2600; c.tele({ s: 'arc', x: b.x, y: b.y, r: 92, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 90 }, 700, c.pct(0.2), 'phys'); }
    },
  },
  // 3. 千眼の観測者: eyes on the walls open and burn where you are about to be; six hits of the same kind in a row are evaded.
  eyeWatcher: {
    init(c) { const { S, B } = c; S.eyes = []; for (let i = 0; i < 8; i++) { const t = i * TAU / 8; S.eyes.push(c.area(B.cx + Math.cos(t) * B.w * 0.48, B.cy + Math.sin(t) * B.h * 0.48, 11, 'holy', 1e9)); }
      Object.assign(S, { next: c.now + 2000, all: c.now + 9000, kind: '', n: 0, last: {} }); },
    tick(c) {
      const { S, b, now } = c; b.x = b.home[0]; b.y = b.home[1]; const lf = c.hpf(); const p = c.target(); if (!p) return;
      const lp = S.last[p.id] || [p.x, p.y]; const v = [(p.x - lp[0]) * 20, (p.y - lp[1]) * 20]; S.last[p.id] = [p.x, p.y];
      const gaze = (e, x, y, d) => { const a = Math.atan2(y - e.y, x - e.x); c.z.fx({ t: 'tele', s: 'circle', x: e.x, y: e.y, r: 16, d: d - 200, e: 'holy' }); c.tele(c.line(e.x, e.y, a, 20), d, c.pct(0.18), 'holy'); };
      if (lf < 0.3 && now >= S.all) { S.all = now + 6000; c.announce('全ての眼が開いた'); for (const e of S.eyes) gaze(e, p.x + rnd(-20, 20), p.y + rnd(-20, 20), 1300); S.next = now + 2200; return; }
      if (now < S.next) return; S.next = now + (lf < 0.5 ? 1700 : 2300);
      const near = [...S.eyes].sort(() => Math.random() - 0.5).slice(0, lf < 0.5 ? 2 : 1);
      near.forEach((e, i) => gaze(e, p.x + v[0] * (i ? 0 : 0.8), p.y + v[1] * (i ? 0 : 0.8), 950)); /* the first eye aims where you are going */
    },
    onHit(c, atk, dmg, o) { const k = o.isSkill ? 'skill' : 'normal'; const S = c.S; S.n = S.kind === k ? S.n + 1 : 1; S.kind = k;
      if (S.n > 6) { c.note('seen', '見切った――同じ攻撃は二度通じない'); return 0; } return dmg; },
  },
  // 4. 反逆の鏡騎士: mirrored double strikes; the mirror stance reflects your damage; later it swaps you through the mirror.
  mirrorKnight: {
    init(c) { Object.assign(c.S, { next: c.now + 2000, stance: c.now + 7000, swap: c.now + 9000, until: 0 }); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf(); c.chase(40, 70); const p = c.target(); if (!p) return;
      if (now >= S.stance) { S.stance = now + (lf < 0.5 ? 7000 : 9000); S.until = now + 3000; c.area(b.x, b.y, 30, 'holy', 3000, { follow: b }); c.announce('鏡の構え――攻撃は跳ね返される'); }
      for (const a of z.areas) if (a.follow === b) { a.x = b.x; a.y = b.y; }
      if (lf < 0.6 && now >= S.swap) { S.swap = now + 8000; c.say('鏡よ、入れ替われ'); c.z.fx({ t: 'tele', ...c.all(), d: 1000, e: 'void' });
        z.schedule(now + 1000, () => { if (c.T.done) return; for (const q of [...z.players]) if (!q.dead) { z.teleport(q, 2 * B.cx - q.x, q.y); z.fx({ t: 'blink', id: q.id }); c.tele({ s: 'circle', x: q.x, y: q.y, r: 36 }, 900, c.pct(0.24), 'void'); } }); }
      if (now < S.next) return; S.next = now + (lf < 0.5 ? 1900 : 2400);
      for (const [x, y, e] of [[p.x, p.y, 'holy'], [2 * B.cx - p.x, p.y, 'dark']]) c.tele({ s: 'circle', x, y, r: 40 }, 800, c.pct(0.22), e);
    },
    onHit(c, atk, dmg) { if (c.S.until > c.now) { if (atk?.kind === 'player') c.hurt(atk, Math.min(dmg, c.pct(0.12)(atk))); c.note('refl', '跳ね返した！'); return 0; } return dmg; },
  },
  // 5. 砂時計の処刑人: clock hands (12 around / 3 right / 6 floor / 9 left), time rewinds you to where you were 3 s ago (a blade
  // falls there), and the hourglass: deal enough damage before the sand runs out or the whole floor is executed.
  hourglassExec: {
    init(c) { Object.assign(c.S, { i: 0, next: c.now + 2200, dir: 1, hist: {}, rew: c.now + 8000, sand: c.now + 4000, sandEnd: 0 }); },
    tick(c) {
      const { S, b, B, now, z } = c; b.x = b.home[0]; b.y = b.home[1]; const lf = c.hpf(); const cyc = c.short ? 12000 : 20000;
      for (const p of c.players) { const h = S.hist[p.id] ||= []; h.push([now, p.x, p.y]); while (h.length && h[0][0] < now - 3200) h.shift(); }
      if (!S.sandEnd && now >= S.sand) { S.sandEnd = now + cyc; S.sandHp = b.hp; S.warn = false; c.announce(`砂時計が回った――${cyc / 1000}秒以内に削れ`); }
      if (S.sandEnd && !S.warn && now >= S.sandEnd - 5000) { S.warn = true; c.say('残り5秒'); }
      if (S.sandEnd && now >= S.sandEnd) { S.sandEnd = 0; S.sand = now + 9000;
        if (S.sandHp - b.hp >= b.maxHp * 0.1) { c.announce('砂の流れを止めた――処刑は中断された'); S.next = now + 3000; }
        else { c.announce('砂が落ち切った――処刑の時'); c.tele(c.all(), 1500, c.pct(0.55), 'void'); S.next = now + 2500; return; } }
      if (now >= S.rew) { S.rew = now + (lf < 0.5 ? 9000 : 12000); c.say('時よ、戻れ');
        for (const p of c.players) { const o = S.hist[p.id]?.[0]; if (!o) continue; const [, x, y] = o; c.tele({ s: 'circle', x, y, r: 34 }, 1700, c.pct(0.3), 'void');
          z.schedule(now + 1000, () => { if (!c.T.done && !p.dead) { z.teleport(p, x, y); z.fx({ t: 'blink', id: p.id }); p.session?.send({ t: 'toast', v: '時が巻き戻された！ 刃が落ちる前に離れろ' }); } }); } }
      if (now < S.next) return;
      if (S.dir === 1 && lf < 0.35) { S.dir = -1; c.announce('時計が逆回りを始めた――処刑の順序が逆になる'); }
      const h = [12, 3, 6, 9][((S.i % 4) + 4) % 4]; S.i += S.dir;
      const gap = Math.max(1100, 2500 - (1 - lf) * 1100), d = gap * 0.85; S.next = now + gap; const dmg = c.pct(0.28); c.say(`🕐 ${h}時`);
      c.z.fx({ t: 'tele', s: 'arc', x: b.x, y: b.y, r: 40, a: { 12: -Math.PI / 2, 3: 0, 6: Math.PI / 2, 9: Math.PI }[h], ar: 20, d, e: 'holy' }); /* the hand */
      if (h === 12) c.tele({ s: 'circle', x: b.x, y: b.y, r: Math.min(B.w, B.h) * 0.38 }, d, dmg, 'dark');
      else if (h === 3) c.tele(c.half(1), d, dmg, 'dark'); else if (h === 9) c.tele(c.half(-1), d, dmg, 'dark');
      else c.tele(c.all(), d, dmg, 'earth'); /* 6: floor-wide → dodge through it */
    },
  },
  // 6. 永久機関: while the core burns your hits are absorbed (it heals); during venting it takes 1.5x. Rolling wheels and flames.
  perpetual: {
    init(c) { Object.assign(c.S, { ph: 'burn', until: c.now + 9000, wheels: [], wheel: c.now + 1500, cone: c.now + 2200, ring: 0 }); c.S.core = c.area(c.b.x, c.b.y, 28, 'fire', 1e9); c.announce('炉心が燃えている――今の攻撃は吸収される'); },
    tick(c) {
      const { S, b, B, now, dt } = c; b.x = b.home[0]; b.y = b.home[1]; const lf = c.hpf(); S.core.x = b.x; S.core.y = b.y;
      if (now >= S.until) { if (S.ph === 'burn') { S.ph = 'vent'; S.until = now + 6000; S.core.opt.el = 'water'; c.announce('排熱！ 装甲が開いた（被ダメージ1.5倍）'); }
        else { S.ph = 'burn'; S.until = now + (lf < 0.4 ? 11000 : 9000); S.core.opt.el = 'fire'; c.announce('炉心が再点火した――攻撃は吸収される'); } }
      for (const w of S.wheels) { if (now < w.go) continue; w.a.x += w.vx * dt / 1000; for (const p of c.players) if (Math.hypot(p.x - w.a.x, p.y - w.a.y) < w.a.r + 5 && now >= (w.hit[p.id] || 0)) { w.hit[p.id] = now + 600; c.hurt(p, c.pct(0.16)); } }
      S.wheels = S.wheels.filter(w => { const out = w.a.x < B.x0 - 40 || w.a.x > B.x1 + 40; if (out) w.a.until = 0; return !out; });
      const p = c.target(); if (!p) return;
      if (S.ph === 'vent') { if (now >= S.ring) { S.ring = now + 2200; c.tele({ s: 'circle', x: b.x, y: b.y, r: 62 }, 900, c.pct(0.14), 'water'); } return; }
      if (now >= S.wheel) { S.wheel = now + (lf < 0.4 ? 1800 : 2800); for (let i = 0; i < (lf < 0.4 ? 2 : 1); i++) { const y = i ? rnd(B.y0 + 10, B.y1 - 10) : p.y, l = Math.random() < 0.5; const x = l ? B.x0 - 20 : B.x1 + 20;
        c.z.fx({ t: 'tele', ...c.line(x, y, l ? 0 : Math.PI, 30, B.w + 40), d: 700, e: 'fire' }); S.wheels.push({ a: c.area(x, y, 16, 'fire', 15000), vx: l ? 190 : -190, go: now + 700, hit: {} }); } }
      if (now >= S.cone) { S.cone = now + 2300; c.tele({ s: 'arc', x: b.x, y: b.y, r: 120, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 50 }, 800, c.pct(0.2), 'fire', q => applyStatus(c.z, b, q, ['burn', 1, 3000], c.z.now)); }
    },
    onHit(c, atk, dmg) { if (c.S.ph === 'burn') { c.b.heal(dmg * 0.5, c.z); c.note('abs', '炉心が攻撃を吸収した'); return 0; } return Math.round(dmg * 1.5); },
  },
  // 7. 禁忌の調合師: red potion = only normal attacks hurt it, blue potion = only skills; poison and curse pools.
  alchemist: {
    init(c) { Object.assign(c.S, { pot: 'red', swap: c.now + 10000, flask: c.now + 1800, pools: [] }); c.S.aura = c.area(c.b.x, c.b.y, 26, 'fire', 1e9); c.announce('赤の薬を飲んだ――通常攻撃しか通らない'); },
    tick(c) {
      const { S, b, now, z } = c; const lf = c.hpf(); c.chase(28, 100); S.aura.x = b.x; S.aura.y = b.y;
      if (now >= S.swap) { S.swap = now + (lf < 0.4 ? 6000 : 10000); S.pot = S.pot === 'red' ? 'blue' : 'red'; S.aura.opt.el = S.pot === 'red' ? 'fire' : 'water'; c.announce(S.pot === 'red' ? '赤の薬――通常攻撃しか通らない' : '青の薬――スキルしか通らない'); }
      for (const p of c.players) for (const r of S.pools) if (r.until > now && Math.hypot(p.x - r.x, p.y - r.y) < r.r) { c.hurt(p, c.pct(0.003)); if (now >= (r.st[p.id] || 0)) { r.st[p.id] = now + 1500; applyStatus(z, b, p, r.opt.el === 'wind' ? ['poison', 1, 4000] : ['curse', 1, 4000], now); } }
      S.pools = S.pools.filter(r => r.until > now);
      if (now < S.flask) return; S.flask = now + (lf < 0.4 ? 1800 : 2500); const p = c.target(); if (!p) return;
      for (let i = 0; i < (lf < 0.4 ? 2 : 1); i++) { const x = p.x + (i ? rnd(-60, 60) : 0), y = p.y + (i ? rnd(-60, 60) : 0), el = Math.random() < 0.5 ? 'wind' : 'dark';
        c.tele({ s: 'circle', x, y, r: 38 }, 900, c.pct(0.14), el, null); z.schedule(now + 900, () => { if (!c.T.done) S.pools.push(c.area(x, y, 36, el, 6000, { st: {} })); }); }
    },
    onHit(c, atk, dmg, o) { const ok = c.S.pot === 'red' ? !o.isSkill : !!o.isSkill; if (!ok) c.note('pot', c.S.pot === 'red' ? 'スキルは薬に弾かれた' : '通常攻撃は薬に弾かれた'); return ok ? dmg : 0; },
  },
  // 8. 影喰らい: darkness drains you outside the lights; the boss can only be hurt by someone standing in light; edge chains.
  shadowEater: {
    init(c) { const { S, B } = c; S.lights = [0, 1, 2].map(() => c.area(rnd(B.x0 + 50, B.x1 - 50), rnd(B.y0 + 50, B.y1 - 50), 52, 'holy', 1e9)); Object.assign(S, { move: c.now + 8000, chain: c.now + 2500, lunge: c.now + 5000 }); c.announce('光が喰われていく――光の中で戦え'); },
    lit(c, p) { return c.S.lights.some(l => l.until > c.now && Math.hypot(p.x - l.x, p.y - l.y) <= l.r); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf(); c.chase(30, 60);
      if (lf < 0.4 && !S.small) { S.small = true; S.lights[2].until = 0; S.lights = S.lights.slice(0, 2); for (const l of S.lights) l.r = 40; c.announce('光が小さくなった'); }
      if (now >= S.move) { S.move = now + 8000; for (const l of S.lights) { l.tx = rnd(B.x0 + 50, B.x1 - 50); l.ty = rnd(B.y0 + 50, B.y1 - 50); } }
      for (const l of S.lights) if (l.tx != null) { l.x += (l.tx - l.x) * 0.03; l.y += (l.ty - l.y) * 0.03; }
      for (const p of c.players) if (!this.lit(c, p)) c.hurt(p, c.pct(0.0015)); /* darkness eats you (≈3%/s) */
      const p = c.target(); if (!p) return;
      if (now >= S.chain) { S.chain = now + (lf < 0.4 ? 2200 : 3000); for (let i = 0; i < (lf < 0.4 ? 2 : 1); i++) { const side = Math.floor(Math.random() * 4);
        const [x, y] = side === 0 ? [B.x0 - 10, rnd(B.y0, B.y1)] : side === 1 ? [B.x1 + 10, rnd(B.y0, B.y1)] : side === 2 ? [rnd(B.x0, B.x1), B.y0 - 10] : [rnd(B.x0, B.x1), B.y1 + 10];
        c.tele(c.line(x, y, Math.atan2(p.y - y, p.x - x), 18), 900, c.pct(0.18), 'dark', q => applyStatus(z, b, q, ['slow', 1, 2000], z.now)); } }
      if (now >= S.lunge) { S.lunge = now + 6000; c.say('喰らう'); c.tele({ s: 'circle', x: p.x, y: p.y, r: 46 }, 1000, c.pct(0.24), 'dark'); z.schedule(now + 1000, () => { if (!c.T.done) { b.x = p.x; b.y = p.y; } }); }
    },
    onHit(c, atk, dmg) { if (atk && RULES.shadowEater.lit(c, atk)) return dmg; c.note('dark', '攻撃は影に吸われた（光の中から攻撃する）'); return 0; },
  },
  // 9. 禁書の編集者: every 12 s a new article rewrites the rules; blank pages forbid skills inside.
  editor: {
    init(c) { Object.assign(c.S, { law: '', lawAt: c.now + 1000, n: 0, page: c.now + 3000, next: c.now + 2200, mul: 1 }); },
    tick(c) {
      const { S, b, B, now } = c; const lf = c.hpf(); c.chase(26, 110);
      if (now >= S.lawAt) { S.lawAt = now + (c.short ? 7000 : 12000); const L = Object.keys(LAWS).filter(k => k !== S.law); S.law = pick(L); S.n++; S.mul = S.law === 'dmgup' ? 1.6 : 1; c.announce(`第${S.n}条：${LAWS[S.law]}`); }
      if (S.law === 'invert') for (const p of c.players) p.invertUntil = Math.max(p.invertUntil || 0, now + 600);
      if (now >= S.page) { S.page = now + 6000; for (let i = 0; i < (lf < 0.5 ? 3 : 2); i++) c.area(rnd(B.x0 + 40, B.x1 - 40), rnd(B.y0 + 40, B.y1 - 40), 50, 'holy', 8000, { throneBlank: true }); }
      if (now < S.next) return; S.next = now + (lf < 0.5 ? 1800 : 2400); const p = c.target(); if (!p) return;
      for (let i = 0; i < 5; i++) c.tele({ s: 'circle', x: p.x + (i ? rnd(-90, 90) : 0), y: p.y + (i ? rnd(-70, 70) : 0), r: 28 }, 900, c.pct(0.16), 'void');
      if (lf < 0.5) c.tele(c.line(b.x, b.y, Math.atan2(p.y - b.y, p.x - b.x), 22), 800, c.pct(0.2), 'dark');
    },
    onHit(c, atk, dmg, o) { const L = c.S.law;
      if (L === 'noskill' && o.isSkill) { c.note('law', 'スキルは条文で禁じられている'); return 0; }
      if (L === 'nonormal' && !o.isSkill) { c.note('law', '通常攻撃は条文で禁じられている'); return 0; }
      if (L === 'healatk' && !o.isSkill) { c.b.heal(dmg * 0.5, c.z); c.note('law', '通常攻撃は編集者を癒す'); return 0; }
      return dmg; },
  },
  // 10. 無人の王座: borrows the powers of the nine before it in turn (14 s each); under 30% two at once.
  emptyThrone: {
    init(c) { Object.assign(c.S, { cur: [], at: 0, i: 0, subs: {} }); },
    tick(c) {
      const { S, b, now, z } = c; const lf = c.hpf();
      if (now >= S.at) { const two = lf < 0.3, list = SUBS; let next;
        if (two) { const pool = list.filter(k => k !== 'gearKing'); const k1 = pick(pool); next = [k1, pick(pool.filter(k => k !== k1))]; }
        else next = [list[S.i++ % list.length]];
        z.areas = z.areas.filter(r => !r.throne); for (const p of z.players) p.invertUntil = 0; b.invulnUntil = 0; b.x = b.home[0]; b.y = b.home[1];
        S.cur = next; S.at = now + (two ? 16000 : 14000); for (const k of next) { S.subs[k] = {}; RULES[k].init?.(sub(c, k)); }
        c.announce(`無人の王座が「${next.map(k => FLOOR_NAME[k]).join('」と「')}」の力を呼び出した`); }
      for (const k of S.cur) RULES[k].tick(sub(c, k));
    },
    onHit(c, atk, dmg, o) { for (const k of c.S.cur) { const r = RULES[k]; if (r.onHit) { dmg = r.onHit(sub(c, k), atk, dmg, o); if (!(dmg > 0)) return 0; } } return dmg; },
  },
};
const LAWS = { invert: '操作は反転する', noskill: 'スキルは無効', nonormal: '通常攻撃は無効', healatk: '通常攻撃は編集者を癒す', dmgup: '受けるダメージは1.6倍' };
const SUBS = ['gearKing', 'puppetKing', 'eyeWatcher', 'mirrorKnight', 'hourglassExec', 'perpetual', 'alchemist', 'shadowEater', 'editor'];
const FLOOR_NAME = Object.fromEntries(THRONE_FLOORS.map(f => [f.rule, f.name]));
function sub(c, k) { return ctx(c.th, c.z, c.b, c.now, c.dt, c.S.subs[k] ||= {}, true); }
export { RULES, inShape };
