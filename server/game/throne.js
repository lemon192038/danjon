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
      floors: THRONE_FLOORS.map(f => ({ floor: f.floor, name: f.name, type: THRONE_TYPES[f.type], tk: f.type, desc: f.desc, hint: f.hint, lv: f.lv, cleared: T.cleared >= f.floor })),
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
    b.resist = { status: 1 }; b.xp = 0; b.gold = 0; /* rewards only on a floor's first clear (replays cannot farm) */ b.throne = { rule: F.rule, lead: !az.throne.bosses.some(x => !x.dead), S: az.throne.S ||= {} }; Object.assign(b, extra);
    const p = at || { x: B.cx, y: B.cy - 20 }; b.x = p.x; b.y = p.y; b.home = [p.x, p.y]; az.add(b); az.throne.bosses.push(b); return b;
  }
  leave(s) {
    const z = s.actor.zone; if (!z.throne) return this.err(s, 'ボスの玉座の中ではない');
    const to = this.world.zones.get(z.returnTo) || this.world.zones.get('haven'); this.world.enterZone(s, to); this.panel(s);
  }

  // ── boss behaviour (called from monsterTick for actors with .throne)
  bossTick(z, b, now, dt) {
    b.vx = b.vy = 0; const T = z.throne; if (!T || T.done || !b.throne.lead) return;
    const rule = RULES[b.throne.rule]; const c = ctx(this, z, b, now, dt);
    if (!b.throne.S.init) { b.throne.S.init = true; rule.init?.(c); }
    if (c.players.length) rule.tick(c);
  }
  blocksSkill(a) { const z = a.zone; return !!z?.throne && !z.throne.done && z.areas.some(r => r.throneBlank && Math.hypot(a.x - r.x, a.y - r.y) <= r.r); }

  // ── clear: server-side only (the boss died in this player's arena)
  onBossKilled(z, b) {
    const T = z.throne; if (!T || T.done) return;
    if (RULES[b.throne.rule].onDeath?.(ctx(this, z, b, z.now, 0)) === false) return; // e.g. the other twin is still standing
    T.done = true; z.areas = z.areas.filter(r => !r.throne);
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
function ctx(th, z, b, now, dt) {
  const T = z.throne, S = b.throne.S, F = T.def, B = T.box;
  const players = [...z.players].filter(p => !p.dead);
  const c = { th, z, b, S, F, B, now, dt, players, T,
    pct: k => p => Math.round(p.maxHp * k * (1 + (F.floor - 1) * 0.06)), // damage as a share of the target's max HP (level independent)
    hurt(p, n) { if (!p || p.dead || T.done || p.invulnUntil > z.now) return; n = Math.max(1, Math.round(typeof n === 'function' ? n(p) : n)); p.hp -= n; z.fx({ t: 'dmg', x: Math.round(p.x), y: Math.round(p.y - 10), v: n, c: 0, e: 'phys', a: 1 }); if (p.hp <= 0) { p.hp = 0; z.kill(p, b, z.now); } },
    // telegraph a shape, resolve after `d` ms against everyone still inside (dodging = invulnerable = safe)
    tele(sh, d, dmg, e = 'phys', then) { z.fx({ t: 'tele', ...sh, d, e }); z.schedule(z.now + d, () => { if (T.done) return; for (const p of [...z.players]) if (!p.dead && inShape(sh, p.x, p.y)) { c.hurt(p, dmg); then?.(p); } }); },
    area(x, y, r, el, dur, extra = {}) { const a = { owner: b, x, y, r, until: z.now + dur, tick: 1e9, next: Infinity, opt: { el }, e: {}, throne: true, ...extra }; z.addArea(a); return a; }, // visual only
    say(v) { z.fx({ t: 'say', id: b.id, v }); },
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

// ── rules: one per boss. tick(c) runs every server step (20 Hz) while the boss lives.
const RULES = {
  // 1. 歯車の王: survive the barrage (red gears hurt on touch, blue gears only if you move, beams), then 10 s to strike.
  gearKing: {
    init(c) { Object.assign(c.S, { ph: 'attack', until: c.now + 15000, gears: [], beams: [], spawn: 0, beam: c.now + 2500, round: 0 }); c.announce('歯車が回り始めた――耐え抜け'); },
    tick(c) {
      const { S, b, B, now, dt } = c; b.x = b.home[0]; b.y = b.home[1];
      if (S.ph === 'rest') { b.invulnUntil = 0; if (now >= S.until) { S.ph = 'attack'; S.round++; S.until = now + 15000 + S.round * 1500; S.beam = now + 1800; c.say('再起動'); } return; }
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
        for (const g of S.gears) if (Math.hypot(p.x - g.a.x, p.y - g.a.y) < g.a.r + 5 && (g.red || mv)) c.hurt(p, 10); // 10 per frame while touching
        for (const x of S.beams) if (now >= x.from && inShape(x.sh, p.x, p.y)) c.hurt(p, 10); }
      for (const x of S.beams) if (now >= x.from && !x.shown) { x.shown = true; c.z.fx({ t: 'tele', ...x.sh, d: x.to - x.from, e: 'thunder' }); }
      if (now >= S.until) { S.ph = 'rest'; S.until = now + 10000; for (const g of S.gears) g.a.until = 0; S.gears = []; S.beams = []; c.announce('歯車の王が完全に停止した！ 10秒間だけ攻撃が通る'); c.say('……'); }
    },
  },
  // 2. 逆さ時計の処刑人: the hand shows the next execution (12 all around / 3 right / 6 whole floor / 9 left); it speeds up, then runs backwards.
  clockExec: {
    init(c) { Object.assign(c.S, { i: 0, next: c.now + 2200, dir: 1 }); },
    tick(c) {
      const { S, b, B, now } = c; b.x = b.home[0]; b.y = b.home[1]; if (now < S.next) return;
      if (S.dir === 1 && c.hpf() < 0.35) { S.dir = -1; c.announce('時計が逆回りを始めた――処刑の順序が逆になる'); }
      const order = [12, 3, 6, 9]; const h = order[((S.i % 4) + 4) % 4]; S.i += S.dir;
      const gap = Math.max(1000, 2400 - (1 - c.hpf()) * 1100), d = gap * 0.85; S.next = now + gap;
      const dmg = c.pct(0.3); c.say(`🕐 ${h}時`);
      c.z.fx({ t: 'tele', s: 'arc', x: b.x, y: b.y, r: 40, a: { 12: -Math.PI / 2, 3: 0, 6: Math.PI / 2, 9: Math.PI }[h], ar: 20, d, e: 'holy' }); // the hand
      if (h === 12) c.tele({ s: 'circle', x: b.x, y: b.y, r: Math.min(B.w, B.h) * 0.38 }, d, dmg, 'dark');
      else if (h === 3) c.tele(c.half(1), d, dmg, 'dark');
      else if (h === 9) c.tele(c.half(-1), d, dmg, 'dark');
      else c.tele(c.all(), d, dmg, 'earth'); // 6: floor-wide shockwave → dodge through it
    },
  },
  // 3. 偽りの英雄: strikes where you were a moment ago, punishes repeating the same action and healing, predicts at the end.
  fakeHero: {
    init(c) { Object.assign(c.S, { hist: [], next: c.now + 1800, last: '', same: 0, hp: {} }); },
    tick(c) {
      const { S, b, now } = c; c.chase(46, 60); const p = c.target(); if (!p) return;
      S.hist.push([now, p.x, p.y]); while (S.hist.length && S.hist[0][0] < now - 1500) S.hist.shift();
      const a = c.act(p); if (a && a !== S.cur) { S.cur = a; S.same = a === S.last ? S.same + 1 : 0; S.last = a; if (S.same >= 2) { S.copy = true; c.say('その技はもう見た'); } }
      if (!a) S.cur = '';
      const ph = S.hp[p.id]; if (ph != null && p.hp - ph > p.maxHp * 0.04) { S.healed = true; c.say('癒しは許さない'); } S.hp[p.id] = p.hp;
      if (now < S.next) return; const lf = c.hpf(); S.next = now + (lf < 0.33 ? 1300 : lf < 0.66 ? 1700 : 2100);
      const past = S.hist.find(h => h[0] >= now - 800) || [now, p.x, p.y]; const strikes = [[past[1], past[2]]];
      if (lf < 0.66) strikes.push([p.x + rnd(-30, 30), p.y + rnd(-30, 30)]);
      if (lf < 0.33) { const v = S.hist.length > 2 ? [p.x - S.hist[0][1], p.y - S.hist[0][2]] : [0, 0]; strikes.push([p.x + v[0] * 0.8, p.y + v[1] * 0.8]); } // predicts your movement
      const healed = S.healed; S.healed = false;
      for (const [x, y] of strikes) c.tele({ s: 'circle', x, y, r: 34 }, 700, c.pct(S.copy ? 0.36 : 0.22), healed ? 'dark' : 'phys', healed ? q => applyStatus(c.z, b, q, ['curse', 1, 6000], c.z.now) : null);
      if (S.copy) { S.copy = false; c.tele({ s: 'arc', x: b.x, y: b.y, r: 120, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 70 }, 600, c.pct(0.3), 'void'); }
    },
  },
  // 4. 千本槍: spears aim slightly ahead of you; circle / line / spiral patterns, a full volley, and one last homing spear.
  spears: {
    init(c) { Object.assign(c.S, { pat: 0, next: c.now + 1800, spin: 0, last: {} }); },
    tick(c) {
      const { S, b, B, now } = c; c.chase(30, 120); const p = c.target(); if (!p) return;
      const lp = S.last[p.id] || [p.x, p.y]; const vel = [(p.x - lp[0]) * 20, (p.y - lp[1]) * 20]; S.last[p.id] = [p.x, p.y];
      if (now < S.next) return; const pats = ['aimed', 'circle', 'spiral', 'aimed', 'volley']; const k = pats[S.pat++ % pats.length]; const dmg = c.pct(0.18);
      const ahead = [p.x + vel[0] * 0.7, p.y + vel[1] * 0.7];
      if (k === 'aimed') { for (let i = 0; i < 5; i++) { const a = Math.atan2(ahead[1] - b.y, ahead[0] - b.x) + (i - 2) * 0.22; c.tele(c.line(b.x, b.y, a, 14), 750, dmg, 'holy'); } S.next = now + 1500; }
      else if (k === 'circle') { for (let i = 0; i < 12; i++) c.tele(c.line(b.x, b.y, i * TAU / 12 + rnd(0, 0.2), 14), 800, dmg, 'holy'); S.next = now + 1600; }
      else if (k === 'spiral') { for (let i = 0; i < 8; i++) c.z.schedule(now + i * 160, () => { if (c.T.done) return; S.spin += 0.5; c.tele(c.line(b.x, b.y, S.spin, 14), 650, dmg, 'holy'); c.tele(c.line(b.x, b.y, S.spin + Math.PI, 14), 650, dmg, 'holy'); }); S.next = now + 2400; }
      else { c.say('千本、放て'); for (let i = 0; i < 18; i++) { const x = rnd(B.x0, B.x1), y = rnd(B.y0, B.y1); c.tele(c.line(x, y, rnd(0, TAU), 12, 260), 1100, dmg, 'holy'); }
        c.z.schedule(now + 1300, () => { if (c.T.done) return; const q = c.target(); if (q) c.tele({ s: 'circle', x: q.x, y: q.y, r: 26 }, 900, c.pct(0.3), 'thunder'); }); S.next = now + 3200; } // the last spear follows you
    },
  },
  // 5. 黒白の審判者: the floor is split black/white and flips; a black judgement is only safe on white floor and vice versa.
  blackWhite: {
    init(c) { const { S, B } = c; S.cells = []; const step = 44; for (let y = B.y0 + step / 2; y <= B.y1; y += step) for (let x = B.x0 + step / 2; x <= B.x1; x += step) S.cells.push(c.area(x, y, 27, 'dark', 1e9));
      S.leftDark = true; S.flip = c.now + 6000; S.next = c.now + 2500; this.paint(c); },
    paint(c) { for (const a of c.S.cells) a.opt.el = (a.x < c.B.cx) === c.S.leftDark ? 'dark' : 'holy'; },
    colorAt(c, x) { return (x < c.B.cx) === c.S.leftDark ? 'dark' : 'holy'; },
    tick(c) {
      const { S, b, now } = c; c.chase(25, 90);
      if (now >= S.flip) { S.leftDark = !S.leftDark; this.paint(c); S.flip = now + (c.hpf() < 0.3 ? 2200 : c.hpf() < 0.6 ? 4000 : 6000); c.say('反転'); }
      if (now < S.next) return; S.next = now + (c.hpf() < 0.3 ? 1700 : 2400); const col = Math.random() < 0.5 ? 'dark' : 'holy'; const d = 1100;
      c.say(col === 'dark' ? '黒の裁き' : '白の裁き'); c.z.fx({ t: 'tele', ...c.all(), d, e: col });
      c.z.schedule(now + d, () => { if (c.T.done) return; for (const p of [...c.z.players]) if (!p.dead && this.colorAt(c, p.x) === col) c.hurt(p, c.pct(0.32)); });
    },
  },
  // 6. 音喰らい: everything is on the beat (low = ring, high = vertical lasers, drum = whole floor except near the boss, silence = the big one).
  soundEater: {
    init(c) { Object.assign(c.S, { beat: 0, next: c.now + 1500 }); },
    tick(c) {
      const { S, b, B, now } = c; b.x = b.home[0]; b.y = b.home[1]; if (now < S.next) return;
      const bpm = 92 + (1 - c.hpf()) * 50, gap = 60000 / bpm; S.next = now + gap; const bar = ['low', 'high', 'drum', 'high', 'low', 'high', 'silence', 'silence', 'big'];
      const k = bar[S.beat++ % bar.length]; const d = gap * 0.9, dmg = c.pct(0.2); c.say(k === 'silence' ? '……' : '♪');
      if (k === 'low') c.tele({ s: 'circle', x: b.x, y: b.y, r: 130, r0: 55 }, d, dmg, 'earth');
      else if (k === 'high') for (let i = 0; i < 3; i++) { const x = rnd(B.x0, B.x1); c.tele({ s: 'rect', x, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: 22 }, d, dmg, 'thunder'); }
      else if (k === 'drum') { c.z.fx({ t: 'tele', ...c.all(), d, e: 'fire' }); c.z.fx({ t: 'tele', s: 'circle', x: b.x, y: b.y, r: 70, d, e: 'water', ally: 1 }); c.z.schedule(now + d, () => { if (c.T.done) return; for (const p of [...c.z.players]) if (!p.dead && Math.hypot(p.x - b.x, p.y - b.y) > 70) c.hurt(p, dmg); }); }
      else if (k === 'big') { c.say('――!!'); c.tele(c.line(B.x0, B.cy, 0, 40, B.w + 20), d * 1.4, c.pct(0.4), 'void'); c.tele({ s: 'rect', x: B.cx, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: 40 }, d * 1.4, c.pct(0.4), 'void'); }
    },
  },
  // 7. 分裂する神: splits into 2/4/8 bodies; only one is real (its omens are golden, the fakes' purple); hitting fakes does nothing; it swaps places.
  divider: {
    init(c) { Object.assign(c.S, { split: 1, next: c.now + 2000, swap: c.now + 6000 }); },
    tick(c) {
      const { S, b, B, now, z } = c; c.chase(35, 70);
      const want = c.hpf() < 0.25 ? 8 : c.hpf() < 0.5 ? 4 : c.hpf() < 0.75 ? 2 : 1;
      if (want > S.split) { const n = want - S.split; S.split = want; c.announce(`神が${want}体に分かれた――本物は一体だけ`); for (let i = 0; i < n; i++) { const d = c.th.spawnBoss(z, c.F, { x: rnd(B.x0 + 20, B.x1 - 20), y: rnd(B.y0 + 20, B.y1 - 20) }, 1, {}); d.throneDecoy = true; d.boss = false; d.throne = null; d.ai = 'boss'; d.maxHp = d.hp = b.maxHp * 3; d.xp = 0; d.gold = 0; d.stats.atk *= 0.3; } }
      const bodies = [...z.actors.values()].filter(a => a.kind === 'monster' && !a.dead && (a === b || a.throneDecoy));
      if (S.split > 1 && now >= S.swap) { S.swap = now + 5000; const o = pick(bodies.filter(a => a !== b)); if (o) { [b.x, o.x] = [o.x, b.x]; [b.y, o.y] = [o.y, b.y]; z.fx({ t: 'blink', id: b.id }); } }
      if (now < S.next) return; S.next = now + 2600;
      for (const a of bodies) { const real = a === b; const sh = { s: 'circle', x: a.x, y: a.y, r: 62 }; if (real) c.tele(sh, 950, c.pct(0.28), 'holy'); else z.fx({ t: 'tele', ...sh, d: 950, e: 'dark' }); }
    },
  },
  // 8. 白紙の魔王: white blanks forbid skills inside; later the edges vanish; at the end the king only exists inside a blank.
  blankKing: {
    init(c) { Object.assign(c.S, { next: c.now + 1500, blank: c.now + 500, edge: 0 }); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf();
      if (now >= S.blank) { S.blank = now + 4500; for (let i = 0; i < (lf < 0.5 ? 3 : 2); i++) c.area(rnd(B.x0 + 40, B.x1 - 40), rnd(B.y0 + 40, B.y1 - 40), 58, 'holy', 9000, { throneBlank: true }); c.say('白紙'); }
      if (lf < 0.5 && !S.edges) { S.edges = []; c.announce('戦場の端が消えていく――'); }
      if (S.edges && now >= S.edge && S.edges.length < 24) { S.edge = now + 1500; const t = rnd(0, TAU); S.edges.push(c.area(B.cx + Math.cos(t) * B.w * 0.5, B.cy + Math.sin(t) * B.h * 0.5, 34, 'void', 1e9)); }
      for (const p of c.players) for (const a of S.edges || []) if (Math.hypot(p.x - a.x, p.y - a.y) < a.r) c.hurt(p, c.pct(0.004));
      if (lf < 0.2) { // vanished: only reachable while you stand in a blank (normal attacks only)
        if (!S.gone) { S.gone = true; c.announce('魔王が白紙の向こうへ消えた――白紙の中でしか届かない'); }
        const inBlank = c.players.some(p => c.th.blocksSkill(p)); b.invulnUntil = inBlank ? 0 : now + 200;
        const bl = z.areas.find(r => r.throneBlank && r.until > now); if (bl) { b.x = bl.x; b.y = bl.y; }
      } else c.chase(40, 60);
      if (now < S.next) return; S.next = now + (lf < 0.5 ? 1700 : 2300); const p = c.target(); if (!p) return;
      c.tele({ s: 'circle', x: p.x, y: p.y, r: 44 }, 850, c.pct(0.24), 'void');
      if (Math.random() < 0.5) c.tele({ s: 'arc', x: b.x, y: b.y, r: 110, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 60 }, 700, c.pct(0.2), 'dark');
    },
  },
  // 9. 鏡界の双子: two bosses left/right; damage on one heals the other; attacks are mirrored; both must fall within 3 s.
  mirrorTwins: {
    init(c) { const { b, B, z } = c; b.x = B.cx - B.w * 0.25; b.y = B.cy; b.home = [b.x, b.y]; b.name += '（左）';
      const o = c.th.spawnBoss(z, c.F, { x: B.cx + B.w * 0.25, y: B.cy }, 1, {}); o.name = c.F.name + '（右）'; o.throne.lead = false; Object.assign(c.S, { twins: [b, o], hp: [b.hp, o.hp], next: c.now + 2000 }); },
    tick(c) {
      const { S, B, now } = c; const [L, R] = S.twins;
      [L, R].forEach((t, i) => { const o = i ? L : R; const lost = S.hp[i] - t.hp; if (lost > 0 && !t.dead && !o.dead) o.hp = Math.min(o.maxHp, o.hp + lost * 0.5); });
      S.hp = [L.hp, R.hp];
      if (now < S.next) return; S.next = now + 2000; const p = c.target(); if (!p) return;
      for (const [x, y] of [[p.x, p.y], [2 * B.cx - p.x, p.y]]) c.tele({ s: 'circle', x, y, r: 40 }, 850, c.pct(0.24), x < B.cx ? 'dark' : 'holy'); // mirrored strike
    },
    onDeath(c) {
      const { S, b, z } = c; const i = S.twins.indexOf(b), o = S.twins[1 - i]; b.downAt = z.now;
      if (o.dead && z.now - (o.downAt || 0) <= 3000) return true; // both down within 3 s
      c.announce('片割れが倒れた――3秒以内にもう一体を'); b.xp = 0; b.gold = 0;
      z.schedule(z.now + 3000, () => { if (c.T.done || o.dead) return; const n = c.th.spawnBoss(z, c.F, { x: b.x, y: b.y }, 0.5, {}); n.name = b.name; n.throne.lead = b.throne.lead; n.xp = 0; n.gold = 0; S.twins[i] = n; S.hp[i] = n.hp; c.announce('鏡の向こうから蘇った'); });
      return false;
    },
  },
  // 10. 最終観測者 ZERO: repeated attacks are evaded; patterns change; the safe zone shrinks; at the end it only waits and counters your attacks.
  zero: {
    init(c) { Object.assign(c.S, { last: '', same: 0, pat: 0, patAt: c.now + 12000, next: c.now + 2000, hp: c.b.hp, cur: '' }); c.S.safe = c.area(c.B.cx, c.B.cy, Math.max(c.B.w, c.B.h) * 0.55, 'holy', 1e9); },
    tick(c) {
      const { S, b, B, now, z } = c; b.x = b.home[0]; b.y = b.home[1]; const lf = c.hpf(); const p = c.target(); if (!p) return;
      const a = c.act(p); if (a && a !== S.cur) { S.same = a === S.last ? S.same + 1 : 0; S.last = a; if (S.same >= 2) { b.invulnUntil = now + 900; c.say('観測済み'); } } S.cur = a;
      S.safe.r = Math.max(70, Math.max(B.w, B.h) * (0.25 + lf * 0.3));
      for (const q of c.players) if (Math.hypot(q.x - B.cx, q.y - B.cy) > S.safe.r) c.hurt(q, c.pct(0.005));
      const lost = S.hp - b.hp; S.hp = b.hp;
      if (lf < 0.15) { if (!S.wait) { S.wait = true; c.announce('ZEROは攻撃をやめ、あなたの一撃を待っている'); } if (lost > 0 && now >= (S.counter || 0)) { S.counter = now + 900; c.tele({ s: 'circle', x: p.x, y: p.y, r: 46 }, 650, c.pct(0.4), 'void'); } return; }
      if (now >= S.patAt) { S.patAt = now + 12000; S.pat++; c.say('パターン変更'); }
      if (now < S.next) return; S.next = now + 1900; const k = ['rings', 'lines', 'rain'][S.pat % 3]; const dmg = c.pct(0.22);
      if (k === 'rings') for (let i = 0; i < 3; i++) c.z.schedule(now + i * 350, () => { if (!c.T.done) c.tele({ s: 'circle', x: b.x, y: b.y, r: 60 + i * 55, r0: 15 + i * 55 }, 600, dmg, 'void'); });
      else if (k === 'lines') { const a0 = rnd(0, TAU); for (let i = 0; i < 4; i++) c.tele(c.line(b.x, b.y, a0 + i * Math.PI / 2, 22), 800, dmg, 'void'); }
      else for (let i = 0; i < 7; i++) c.tele({ s: 'circle', x: rnd(B.x0, B.x1), y: rnd(B.y0, B.y1), r: 30 }, 900, dmg, 'void');
      void z;
    },
  },
};
export { RULES, inShape };
