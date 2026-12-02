// ボスの玉座 (Throne of Bosses): boss-rush tower. One arena per floor and character (no sharing → progress never mixes
// between players), one boss whose behaviour is a RULE below (not the generic monster AI). The server decides every clear;
// the floor record is saved to the store right away and the next floor opens only after the save is confirmed.
// Extending: add a floor to shared/data/throne.js and a RULES[<rule>] entry here ({ init?(c), tick(c) }).
import { THRONE, THRONE_FLOORS, THRONE_TYPES } from '../../shared/data/throne.js';
import { isTimeFrozen } from './chrono.js';
import { Zone } from './zone.js';
import { makeBoss } from './monsters.js';
import { applyStatus } from './combat.js';
import { grantXp, addItem } from './progress.js';
import { DATA } from '../data.js';
import { damage as dmgFormula } from '../../shared/formulas.js';
import { RA_ID } from '../../shared/data/robotarm.js';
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
      party: this.world.inParty(ch.id), where: z?.throne ? { floor: z.throne.floor, done: z.throne.done } : z?.kind === 'town' ? 'town' : 'field',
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
    if (this.world.inParty(ch.id)) return this.err(s, 'パーティーを組んだままでは玉座に挑めない（パーティーを離脱し、仲間のNPCも外してから）');
    const open = Math.min(max, T.cleared + 1), floor = want || open;
    if (floor < 1 || floor > open) return this.err(s, `今は第${open}層まで挑戦できる`);
    const F = THRONE_FLOORS[floor - 1]; if (!F || !RULES[F.rule]) return this.err(s, 'この階層はまだ準備中');
    const ret = z.throne ? z.returnTo : z.id; const rz = this.world.zones.get(ret); const city = rz?.cityId || this.world.cityNear(rz) || 'haven';
    const key = `throne:${ch.id}:${floor}:${Date.now().toString(36)}`; // own arena per character and attempt
    const az = new Zone(this.world, key, { kind: 'interior', city, bldg: { id: 'throne_' + key, name: `${THRONE.name} 第${floor}層 ― ${F.name}`, t: 'arena', size: 'L' }, door: null });
    az.kind = 'arena'; az.returnTo = ret; az.map.npcs = []; az.name = `${THRONE.name} 第${floor}層 ― ${F.name}`;
    az.throne = { floor, def: F, done: false, owner: ch.id, box: arenaBox(az), bosses: [], t0: az.now, dealt: 0, check: az.now + 1000 };
    Object.assign(az.throne, bossPower(s.actor, F)); // boss HP from this player's strength (stats, weapon, enchant, skills)
    this.world.zones.set(key, az);
    this.spawnBoss(az, F);
    this.world.enterZone(s, az);
    const B = az.throne.box; s.actor.x = B.cx; s.actor.y = B.y1 - 24;
    s.send({ t: 'toast', v: `第${floor}層 ${F.name}（${THRONE_TYPES[F.type]}）`, cls: 'big' }); const D = az.throne.diff;
    s.send({ t: 'chat', from: 'system', v: `玉座があなたを測った――体力${az.throne.bossHp.toLocaleString()}・火力×${D.dmg}・攻撃頻度×${D.rate}・ギミック×${D.cnt}（回復力 毎秒${(D.heal * 100).toFixed(1)}%・軽減${Math.round(D.dr * 100)}%）` }); s.send({ t: 'chat', from: 'system', v: `【${F.name}】${F.hint}` });
    return az;
  }
  spawnBoss(az, F, at, hpFrac = 1, extra = {}) {
    const B = az.throne.box; const b = makeBoss(F.base, F.lv, 'NORMAL', 1);
    b.name = F.name; b.sprite = F.sprite; b.abilities = []; b.allAbilities = []; b.maxHp = Math.round(az.throne.bossHp || b.maxHp * F.hp); b.hp = Math.max(1, Math.round(b.maxHp * hpFrac));
    b.resist = { status: 1 }; b.img = F.img; b.xp = 0; b.gold = 0; /* rewards only on a floor's first clear (replays cannot farm) */ b.throne = { rule: F.rule, lead: !az.throne.bosses.some(x => !x.dead), S: az.throne.S ||= {} }; Object.assign(b, extra);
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
    if (now >= T.check) { T.check = now + 1000; this.retune(z, now); }
    if (c.players.length) rule.tick(c);
  }
  // damage a player deals to a throne boss (combat.js, before HP is reduced); the rule may change or cancel it
  onHit(z, src, tgt, dmg, o, now) {
    const T = z.throne; if (!T || T.done || !tgt.throne) return dmg; const rule = RULES[tgt.throne.rule];
    let r = dmg; if (rule?.onHit && tgt.throne.S.init) { const atk = src.ownerId ? z.actors.get(src.ownerId) || src : src; r = rule.onHit(ctx(this, z, tgt, now, 0), atk, dmg, o || {}); r = Number.isFinite(r) ? Math.max(0, Math.round(r)) : dmg; }
    if (r > 0) T.dealt += Math.min(r, tgt.hp); return r;
  }
  // safety net for builds the entry estimate missed (endless skill loops, summons, burst items): if the boss would fall far
  // sooner than the floor's intended fight length, its HP is raised so the fight still lasts at least ~60% of that length
  retune(z, now) {
    const T = z.throne, el = now - T.t0; if (el < 8000 || !(T.dealt > 0)) return;
    const live = T.bosses.filter(b => !b.dead && b.throne); const left = live.reduce((n, b) => n + b.hp, 0); if (!left) return;
    const ttk = left / (T.dealt / el), want = T.target * 0.6; if (el + ttk >= want) return;
    const k = Math.min(10, (want - el) / ttk); if (k < 1.05) return;
    for (const b of live) { b.maxHp = Math.round(b.maxHp * k); b.hp = Math.round(b.hp * k); } T.bossHp = Math.round(T.bossHp * k); T.retuned = (T.retuned || 0) + 1;
    for (const p of z.players) p.session?.send({ t: 'toast', v: `玉座が挑戦者の力を測り直した（ボスの体力 ×${k.toFixed(1)}）` });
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
    let weapon = null; if (floor === 1 && !ch.progress.throneArm) { const w = DATA.wtWeapons.get(RA_ID)?.[0]; if (w && addItem(ch, { kind: 'weapon', ref: w.id, plus: 0 }, n => this.world.note(s, n)) !== false) { ch.progress.throneArm = true; weapon = w.name; s.send({ t: 'toast', v: `ロボットアーム「${w.name}」を手に入れた！`, cls: 'big' }); } }
    let title = null; if (floor === THRONE.maxFloor && !ch.progress.titles.includes('玉座の覇者')) { title = '玉座の覇者'; ch.progress.titles.push(title); this.world.note(s, { t: 'title', v: title }); }
    this.persist(s, floor, { gold, xp, title, weapon });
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
  const T = z.throne, F = T.def, B = T.box, D = T.diff || DIFF0;
  const players = [...z.players].filter(p => !p.dead);
  const c = { th, z, b, S, F, B, now, dt, players, T, short,
    pct: k => p => Math.round(p.maxHp * k * (1 + (F.floor - 1) * 0.06) * D.dmg), // damage as a share of the target's max HP, scaled to the challenger
    gap: ms => ms / D.rate, n: x => Math.max(1, Math.round(x * D.cnt)), frame: D.frame, D,
    hurt(p, n, fixed) { if (!p || p.dead || T.done || p.invulnUntil > z.now || isTimeFrozen(z, b, z.now)) return; /* time collapse: the boss deals nothing while stopped */ n = Math.max(1, Math.round(typeof n === 'function' ? n(p) : n)); if (!fixed) { n = Math.round(n * (1 - Math.min(0.6, (p.stats.dr || 0) + (p.buffMods?.dr || 0)))); if (p.shield && p.shield.until > z.now && p.shield.amt > 0) { const ab = Math.min(p.shield.amt, n); p.shield.amt -= ab; n -= ab; if (n <= 0) return; }
      if (p.thT !== z.now) { p.thT = z.now; p.thSum = 0; } n = Math.min(n, Math.round(p.maxHp * 0.45) - p.thSum); if (n <= 0) return; p.thSum += n; } /* no one-shots: at most 45% of max HP per moment, however many attacks overlap */ p.hp -= n; z.fx({ t: 'dmg', x: Math.round(p.x), y: Math.round(p.y - 10), v: n, c: 0, e: 'phys', a: 1 }); if (p.hp <= 0) { p.hp = 0; z.kill(p, b, z.now); } },
    // telegraph a shape, resolve after `d` ms against everyone still inside (dodging = invulnerable = safe)
    tele(sh, d, dmg, e = 'phys', then) { z.fx({ t: 'tele', ...sh, d, e }); z.schedule(z.now + d, () => { if (T.done) return; for (const p of [...z.players]) if (!p.dead && inShape(sh, p.x, p.y)) { c.hurt(p, dmg); then?.(p); } }); },
    area(x, y, r, el, dur, extra = {}) { const a = { owner: b, x, y, r, until: z.now + dur, tick: 1e9, next: Infinity, opt: { el, vfx: extra.img ? 'th:' + extra.img : undefined }, e: {}, throne: true, ...extra }; z.addArea(a); return a; }, // visual only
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
// Effects: `img` on a telegraph / area names a picture in client/img/throne/fx (drawn instead of the plain shape).
// Damage: hits are a share of the target's max HP (reduced by the player's damage reduction and shields), at most 45% in one
// moment (no one-shots); touching a hazard (gears, beams, vanished edges) costs a fixed amount per server frame (c.frame).
// Firepower (c.pct), attack frequency (c.gap) and gimmick counts (c.n) follow the challenger's sustain: see bossDiff.
const RULES = {
  // 1. 歯車の王: a field full of gears (red hurt on touch, blue only if you move) and several beams at once; then 10 s to strike.
  gearKing: {
    init(c) { Object.assign(c.S, { ph: 'attack', until: c.now + (c.short ? 7000 : 15000), gears: [], beams: [], spawn: c.now, beam: c.now + 2000, round: 0 }); c.announce('無数の歯車が回り始めた――耐え抜け'); },
    tick(c) {
      const { S, b, B, now, dt } = c; b.x = b.home[0]; b.y = b.home[1];
      if (S.ph === 'rest') { b.invulnUntil = 0; if (now >= S.until) { S.ph = 'attack'; S.round++; S.until = now + (c.short ? 7000 : 15000 + S.round * 1500); S.beam = now + c.gap(1500); S.spawn = now; c.say('再起動'); } return; }
      b.invulnUntil = S.until + 50;
      const every = Math.max(16, (760 - S.round * 120) / (20 * c.D.cnt)); /* 20x the gears of the first version */
      for (let k = 0; now >= S.spawn && k < 6; k++) { S.spawn += every; if (S.gears.length >= c.n(160)) { S.spawn = now + every; break; }
        const red = Math.random() < 0.45, side = Math.floor(Math.random() * 4), sp = rnd(60, 120) + S.round * 12;
        const [x, y, vx, vy] = side === 0 ? [B.x0 - 10, rnd(B.y0, B.y1), sp, rnd(-25, 25)] : side === 1 ? [B.x1 + 10, rnd(B.y0, B.y1), -sp, rnd(-25, 25)] : side === 2 ? [rnd(B.x0, B.x1), B.y0 - 10, rnd(-25, 25), sp] : [rnd(B.x0, B.x1), B.y1 + 10, rnd(-25, 25), -sp];
        S.gears.push({ a: c.area(x, y, 13, red ? 'fire' : 'water', 60000, { img: red ? 'gearR' : 'gearB' }), vx, vy, red }); }
      if (now >= S.beam) { S.beam = now + c.gap(Math.max(1500, 3200 - S.round * 500)); const p = c.target(); const a0 = Math.atan2((p?.y ?? B.cy) - b.y, (p?.x ?? B.cx) - b.x);
        const n = c.n(3 + Math.min(2, S.round)); for (let i = 0; i < n; i++) { const a = a0 + (i ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) * rnd(0.35, 0.55) : rnd(-0.15, 0.15)); const sh = { ...c.line(b.x, b.y, a, 26), img: 'beam' };
          c.z.fx({ t: 'tele', ...sh, d: 900, e: 'thunder' }); S.beams.push({ sh, from: now + 900, to: now + 2100 }); } } /* several beams at once */
      for (const g of S.gears) { g.a.x += g.vx * dt / 1000; g.a.y += g.vy * dt / 1000; }
      S.gears = S.gears.filter(g => { const out = g.a.x < B.x0 - 30 || g.a.x > B.x1 + 30 || g.a.y < B.y0 - 30 || g.a.y > B.y1 + 30; if (out) g.a.until = 0; return !out; });
      S.beams = S.beams.filter(x => now < x.to);
      for (const p of c.players) { const mv = c.moved(p); let touch = false;
        for (const g of S.gears) if ((g.red || mv) && Math.hypot(p.x - g.a.x, p.y - g.a.y) < g.a.r + 5) touch = true;
        for (const x of S.beams) if (now >= x.from && inShape(x.sh, p.x, p.y)) touch = true;
        if (touch) c.hurt(p, c.frame, true); } /* 100 per frame while touching */
      for (const x of S.beams) if (now >= x.from && !x.shown) { x.shown = true; c.z.fx({ t: 'tele', ...x.sh, d: x.to - x.from, e: 'thunder' }); }
      if (now >= S.until) { S.ph = 'rest'; S.until = now + (c.short ? 6000 : 10000); for (const g of S.gears) g.a.until = 0; S.gears = []; S.beams = []; c.announce(`歯車の王が完全に停止した！ ${c.short ? 6 : 10}秒間だけ攻撃が通る`); c.say('……'); }
    },
  },
  // 2. 逆さ時計の処刑人: the hand shows the next execution (12 around / 3 right / 6 floor / 9 left) plus vertical needle strikes;
  // time stop hangs needles around you that fire together; at the end the clock runs backwards.
  clockExec: {
    init(c) { Object.assign(c.S, { i: 0, n: 0, next: c.now + 2000, dir: 1 }); },
    tick(c) {
      const { S, b, B, now } = c; b.x = b.home[0]; b.y = b.home[1]; if (now < S.next) return; const p = c.target(); if (!p) return;
      if (S.dir === 1 && c.hpf() < 0.35) { S.dir = -1; c.announce('時計が逆回りを始めた――処刑の順序が逆になる'); }
      if (++S.n % 5 === 0) { c.announce('時間停止――針が宙に並ぶ'); S.next = now + c.gap(2200); /* needles hang around you, then all move at once */
        const off = rnd(0, TAU); const N = c.n(10); for (let i = 0; i < N; i++) { const a = off + i * TAU / N, R = 110; c.tele({ ...c.line(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, a + Math.PI, 16, R + 30), img: 'needle' }, 1700, c.pct(0.3), 'holy'); } return; }
      const h = [12, 3, 6, 9][((S.i % 4) + 4) % 4]; S.i += S.dir;
      const gap = Math.max(800, 2000 - (1 - c.hpf()) * 1000), d = gap * 0.85; S.next = now + c.gap(gap);
      const dmg = c.pct(0.34); c.say(`🕐 ${h}時`);
      c.z.fx({ t: 'tele', s: 'arc', x: b.x, y: b.y, r: 40, a: { 12: -Math.PI / 2, 3: 0, 6: Math.PI / 2, 9: Math.PI }[h], ar: 20, d, e: 'holy' }); /* the hand */
      if (h === 12) c.tele({ s: 'circle', x: b.x, y: b.y, r: Math.min(B.w, B.h) * 0.4, img: 'clock' }, d, dmg, 'dark');
      else if (h === 3) c.tele(c.half(1), d, dmg, 'dark'); else if (h === 9) c.tele(c.half(-1), d, dmg, 'dark');
      else c.tele({ ...c.all(), img: 'clock' }, d, dmg, 'earth'); /* 6: floor-wide → dodge through it */
      for (const dx of [0, rnd(-80, -40), rnd(40, 80)].slice(0, c.n(3))) c.tele({ s: 'rect', x: p.x + dx, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: 18, img: 'needle' }, d + 200, c.pct(0.22), 'fire'); /* needle strikes (vertical) */
    },
  },
  // 3. 偽りの英雄: slashes where you were, combos, clones that strike too, a ring of swords; punishes repeats and healing.
  fakeHero: {
    init(c) { Object.assign(c.S, { hist: [], next: c.now + 1600, last: '', same: 0, hp: {}, clone: c.now + 6000, ring: c.now + 9000 }); },
    tick(c) {
      const { S, b, z, now } = c; c.chase(52, 60); const p = c.target(); if (!p) return; const lf = c.hpf();
      S.hist.push([now, p.x, p.y]); while (S.hist.length && S.hist[0][0] < now - 1500) S.hist.shift();
      const a = c.act(p); if (a && a !== S.cur) { S.cur = a; S.same = a === S.last ? S.same + 1 : 0; S.last = a; if (S.same >= 2) { S.copy = true; c.say('その技はもう見た'); } }
      if (!a) S.cur = '';
      const ph = S.hp[p.id]; if (ph != null && p.hp - ph > p.maxHp * 0.04) { S.healed = true; c.say('癒しは許さない'); } S.hp[p.id] = p.hp;
      if (lf < 0.66 && now >= S.clone) { S.clone = now + c.gap(7000); c.say('分身よ'); for (let i = 0; i < c.n(3); i++) { const q = { x: p.x + rnd(-110, 110), y: p.y + rnd(-90, 90) }; c.area(q.x, q.y, 14, 'fire', 1600, { img: 'sword' });
        z.schedule(now + 600, () => { const t = c.target(); if (!c.T.done && t) c.tele({ ...c.line(q.x, q.y, Math.atan2(t.y - q.y, t.x - q.x), 18, 200), img: 'slash' }, 800, c.pct(0.22), 'fire'); }); } }
      if (lf < 0.33 && now >= S.ring) { S.ring = now + c.gap(8000); c.announce('全方位の剣'); const N = c.n(14), gap = Math.floor(rnd(0, N));
        for (let i = 0; i < N; i++) { if (i === gap) continue; const an = i * TAU / N, R = 120; c.tele({ ...c.line(p.x + Math.cos(an) * R, p.y + Math.sin(an) * R, an + Math.PI, 16, R + 20), img: 'sword' }, 1300, c.pct(0.3), 'holy'); } }
      if (now < S.next) return; S.next = now + c.gap((lf < 0.33 ? 1000 : lf < 0.66 ? 1300 : 1700));
      const past = S.hist.find(h => h[0] >= now - 800) || [now, p.x, p.y]; const strikes = [[past[1], past[2]], [p.x + rnd(-24, 24), p.y + rnd(-24, 24)]];
      if (lf < 0.66) strikes.push([p.x + rnd(-40, 40), p.y + rnd(-40, 40)]);
      if (lf < 0.33) { const v = S.hist.length > 2 ? [p.x - S.hist[0][1], p.y - S.hist[0][2]] : [0, 0]; strikes.push([p.x + v[0] * 0.8, p.y + v[1] * 0.8]); } /* predicts your movement */
      const healed = S.healed; S.healed = false;
      strikes.forEach(([x, y], i) => z.schedule(now + i * 180, () => { if (!c.T.done) c.tele({ s: 'circle', x, y, r: 34, img: 'slash' }, 650, c.pct(S.copy ? 0.4 : 0.26), healed ? 'dark' : 'phys', healed ? q => applyStatus(c.z, b, q, ['curse', 1, 6000], c.z.now) : null); })); /* combo */
      if (S.copy) { S.copy = false; c.tele({ s: 'arc', x: b.x, y: b.y, r: 130, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 80, img: 'slash' }, 600, c.pct(0.34), 'void'); }
    },
  },
  // 4. 1000本の槍: spears aim slightly ahead of you; radial / vortex / full volley, and one last homing spear.
  spears: {
    init(c) { Object.assign(c.S, { pat: 0, next: c.now + 1600, spin: 0, last: {} }); },
    tick(c) {
      const { S, b, B, now } = c; c.chase(30, 120); const p = c.target(); if (!p) return;
      const lp = S.last[p.id] || [p.x, p.y]; const vel = [(p.x - lp[0]) * 20, (p.y - lp[1]) * 20]; S.last[p.id] = [p.x, p.y];
      if (now < S.next) return; const pats = ['aimed', 'circle', 'spiral', 'aimed', 'volley']; const k = pats[S.pat++ % pats.length]; const dmg = c.pct(0.22);
      const ahead = [p.x + vel[0] * 0.7, p.y + vel[1] * 0.7]; const sp = (x, y, a, w = 14, l) => ({ ...c.line(x, y, a, w, l), img: 'spear' });
      if (k === 'aimed') { const N = c.n(9); for (let i = 0; i < N; i++) { const a = Math.atan2(ahead[1] - b.y, ahead[0] - b.x) + (i - (N - 1) / 2) * 0.16; c.tele(sp(b.x, b.y, a), 700, dmg, 'holy'); } S.next = now + c.gap(1200); }
      else if (k === 'circle') { const N = c.n(24); for (let i = 0; i < N; i++) c.tele(sp(b.x, b.y, i * TAU / N + rnd(0, 0.1)), 750, dmg, 'holy'); S.next = now + c.gap(1300); }
      else if (k === 'spiral') { c.area(b.x, b.y, 46, 'dark', 2600, { img: 'vortex' }); c.say('槍の渦');
        for (let i = 0; i < 14; i++) c.z.schedule(now + i * 140, () => { if (c.T.done) return; S.spin += 0.42; const J = c.n(3); for (let j = 0; j < J; j++) c.tele(sp(b.x, b.y, S.spin + j * TAU / J), 600, dmg, 'holy'); }); S.next = now + c.gap(2400); }
      else { c.say('千本、放て'); for (let i = 0; i < c.n(40); i++) { const x = rnd(B.x0, B.x1), y = rnd(B.y0, B.y1); c.tele(sp(x, y, rnd(0, TAU), 12, 220), 1100, dmg, 'holy'); }
        c.z.schedule(now + 1300, () => { if (c.T.done) return; const q = c.target(); if (q) c.tele({ s: 'circle', x: q.x, y: q.y, r: 26, img: 'spear' }, 800, c.pct(0.34), 'thunder'); }); S.next = now + c.gap(2800); } /* the last spear follows you */
    },
  },
  // 5. 黒白の審判者: the floor is split black/white and flips; a black judgement is only safe on white floor and vice versa;
  // alternating light pillars cross the field.
  blackWhite: {
    init(c) { const { S, B } = c; S.cells = []; const step = 44; for (let y = B.y0 + step / 2; y <= B.y1; y += step) for (let x = B.x0 + step / 2; x <= B.x1; x += step) S.cells.push(c.area(x, y, 27, 'dark', 1e9));
      S.leftDark = true; S.flip = c.now + 5000; S.next = c.now + 2200; S.n = 0; this.paint(c); },
    paint(c) { for (const a of c.S.cells) a.opt.el = (a.x < c.B.cx) === c.S.leftDark ? 'dark' : 'holy'; },
    colorAt(c, x) { return (x < c.B.cx) === c.S.leftDark ? 'dark' : 'holy'; },
    tick(c) {
      const { S, B, now } = c; c.chase(28, 90); const lf = c.hpf();
      if (now >= S.flip) { S.leftDark = !S.leftDark; this.paint(c); S.flip = now + c.gap((lf < 0.3 ? 1800 : lf < 0.6 ? 3200 : 5000)); c.say('反転'); }
      if (now < S.next) return; S.next = now + c.gap((lf < 0.3 ? 1200 : 1800));
      if (++S.n % 3 === 0) { c.say('交互の裁き'); const a0 = rnd(0.5, 1); for (let i = 0; i < 5; i++) { const x = B.x0 + (i + 0.5) * B.w / 5, a = i % 2 ? Math.PI - a0 : a0;
        c.tele({ ...c.line(x - Math.cos(a) * B.h, B.cy - Math.sin(a) * B.h, a, 24, B.h * 2.4), img: 'judge' }, 1000, c.pct(0.26), i % 2 ? 'dark' : 'holy'); } return; }
      const col = Math.random() < 0.5 ? 'dark' : 'holy'; const d = 1000;
      c.say(col === 'dark' ? '黒の裁き' : '白の裁き'); c.z.fx({ t: 'tele', ...c.all(), d, e: col, img: 'judge' });
      c.z.schedule(now + d, () => { if (c.T.done) return; for (const p of [...c.z.players]) if (!p.dead && this.colorAt(c, p.x) === col) c.hurt(p, c.pct(0.36)); });
    },
  },
  // 6. 音喰らい: everything is on the beat: low = ring, high = vertical sound beams, notes = bullets around you,
  // drum = whole floor except near the boss, silence = the big musical shockwave.
  soundEater: {
    init(c) { Object.assign(c.S, { beat: 0, next: c.now + 1400 }); },
    tick(c) {
      const { S, b, B, now } = c; b.x = b.home[0]; b.y = b.home[1]; if (now < S.next) return; const p = c.target();
      const bpm = 120 + (1 - c.hpf()) * 60, gap = 60000 / bpm; S.next = now + c.gap(gap); const bar = ['low', 'high', 'note', 'drum', 'high', 'note', 'low', 'high', 'silence', 'silence', 'big'];
      const k = bar[S.beat++ % bar.length]; const d = Math.max(650, gap * 0.9), dmg = c.pct(0.24); c.say(k === 'silence' ? '……' : '♪');
      if (k === 'low') c.tele({ s: 'circle', x: b.x, y: b.y, r: 140, r0: 55, img: 'wave' }, d, dmg, 'earth');
      else if (k === 'high') for (let i = 0; i < c.n(5); i++) { const x = i ? rnd(B.x0, B.x1) : p?.x ?? B.cx; c.tele({ s: 'rect', x, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: 22, img: 'wave' }, d, dmg, 'thunder'); }
      else if (k === 'note') { if (p) for (let i = 0; i < c.n(7); i++) c.tele({ s: 'circle', x: p.x + (i ? rnd(-90, 90) : 0), y: p.y + (i ? rnd(-70, 70) : 0), r: 22, img: 'notes' }, d, c.pct(0.2), 'dark'); }
      else if (k === 'drum') { c.z.fx({ t: 'tele', ...c.all(), d, e: 'fire' }); c.z.fx({ t: 'tele', s: 'circle', x: b.x, y: b.y, r: 70, d, e: 'water', ally: 1 }); c.z.schedule(now + d, () => { if (c.T.done) return; for (const q of [...c.z.players]) if (!q.dead && Math.hypot(q.x - b.x, q.y - b.y) > 70) c.hurt(q, dmg); }); }
      else if (k === 'big') { c.say('――!!'); const dd = d * 1.4; for (const y of [B.cy, B.y0 + B.h * 0.2, B.y1 - B.h * 0.2]) c.tele({ ...c.line(B.x0, y, 0, 40, B.w + 20), img: 'piano' }, dd, c.pct(0.42), 'void'); c.tele({ s: 'rect', x: B.cx, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: 40, img: 'piano' }, dd, c.pct(0.42), 'void'); }
    },
  },
  // 7. 分裂する神: splits into 2/4/8 bodies (blades fly in every direction as it splits); only one is real (golden omens);
  // hitting fakes does nothing; it swaps places.
  divider: {
    init(c) { Object.assign(c.S, { split: 1, next: c.now + 1800, swap: c.now + 5000 }); },
    tick(c) {
      const { S, b, B, now, z } = c; c.chase(40, 70);
      const want = c.hpf() < 0.25 ? 8 : c.hpf() < 0.5 ? 4 : c.hpf() < 0.75 ? 2 : 1;
      if (want > S.split) { const n = want - S.split; S.split = want; c.announce(`神が${want}体に分かれた――本物は一体だけ`);
        const N = c.n(16); for (let i = 0; i < N; i++) c.tele({ ...c.line(b.x, b.y, i * TAU / N, 16), img: 'burst' }, 900, c.pct(0.24), 'void'); /* split attack: all directions */
        for (let i = 0; i < n; i++) { const d = c.th.spawnBoss(z, c.F, { x: rnd(B.x0 + 20, B.x1 - 20), y: rnd(B.y0 + 20, B.y1 - 20) }, 1, {}); d.throneDecoy = true; d.boss = false; d.throne = null; d.ai = 'boss'; d.maxHp = d.hp = b.maxHp * 3; d.xp = 0; d.gold = 0; d.stats.atk *= 0.3; } }
      const bodies = [...z.actors.values()].filter(a => a.kind === 'monster' && !a.dead && (a === b || a.throneDecoy));
      if (S.split > 1 && now >= S.swap) { S.swap = now + c.gap(4000); const o = pick(bodies.filter(a => a !== b)); if (o) { [b.x, o.x] = [o.x, b.x]; [b.y, o.y] = [o.y, b.y]; z.fx({ t: 'blink', id: b.id }); } }
      if (now < S.next) return; S.next = now + c.gap(1800);
      for (const a of bodies) { const real = a === b; const sh = { s: 'circle', x: a.x, y: a.y, r: 66, img: real ? 'focus' : 'clones' }; if (real) c.tele(sh, 900, c.pct(0.32), 'holy'); else z.fx({ t: 'tele', ...sh, d: 900, e: 'dark' }); }
      const p = c.target(); if (p) c.tele({ s: 'circle', x: p.x, y: p.y, r: 30, img: 'focus' }, 900, c.pct(0.24), 'holy'); /* the real one also aims at you */
    },
  },
  // 8. 白紙の魔王: white domains forbid skills inside; black curse bullets; later the edges vanish (forbidden domain);
  // at the end the king only exists inside a blank.
  blankKing: {
    init(c) { Object.assign(c.S, { next: c.now + 1400, blank: c.now + 400, edge: 0 }); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf();
      if (now >= S.blank) { S.blank = now + c.gap(4000); for (let i = 0; i < (lf < 0.5 ? 4 : 3); i++) c.area(rnd(B.x0 + 40, B.x1 - 40), rnd(B.y0 + 40, B.y1 - 40), 56, 'holy', 9000, { throneBlank: true, img: 'pages' }); c.say('白紙'); }
      if (lf < 0.5 && !S.edges) { S.edges = []; c.announce('戦場の端が消えていく――禁忌の領域'); }
      if (S.edges && now >= S.edge && S.edges.length < c.n(30)) { S.edge = now + c.gap(1000); const t = rnd(0, TAU); S.edges.push(c.area(B.cx + Math.cos(t) * B.w * 0.5, B.cy + Math.sin(t) * B.h * 0.5, 36, 'void', 1e9, { img: 'pages' })); }
      for (const p of c.players) if ((S.edges || []).some(a => Math.hypot(p.x - a.x, p.y - a.y) < a.r)) c.hurt(p, c.frame, true);
      if (lf < 0.2) { /* vanished: only reachable while you stand in a blank (normal attacks only) */
        if (!S.gone) { S.gone = true; c.announce('魔王が白紙の向こうへ消えた――白紙の中でしか届かない'); }
        const inBlank = c.players.some(p => c.th.blocksSkill(p)); b.invulnUntil = inBlank ? 0 : now + 200;
        const bl = z.areas.find(r => r.throneBlank && r.until > now); if (bl) { b.x = bl.x; b.y = bl.y; }
      } else c.chase(44, 60);
      if (now < S.next) return; S.next = now + c.gap((lf < 0.5 ? 1300 : 1800)); const p = c.target(); if (!p) return;
      for (let i = 0; i < c.n(4); i++) c.tele({ s: 'circle', x: p.x + (i ? rnd(-70, 70) : 0), y: p.y + (i ? rnd(-60, 60) : 0), r: 34, img: 'curse' }, 850, c.pct(0.26), 'void');
      if (Math.random() < 0.6) c.tele({ s: 'arc', x: b.x, y: b.y, r: 120, a: Math.atan2(p.y - b.y, p.x - b.x), ar: 70 }, 700, c.pct(0.24), 'dark');
    },
  },
  // 9. 鏡界の双子: two bosses left/right; damage on one heals the other; the barrage is mirrored left/right; a twin in its
  // mirror stance reflects hits; the mirror world warps you to the other side; both must fall within 3 s.
  mirrorTwins: {
    init(c) { const { b, B, z } = c; b.x = B.cx - B.w * 0.25; b.y = B.cy; b.home = [b.x, b.y]; b.name += '（左）';
      const o = c.th.spawnBoss(z, c.F, { x: B.cx + B.w * 0.25, y: B.cy }, 1, {}); o.name = c.F.name + '（右）'; o.throne.lead = false; Object.assign(c.S, { twins: [b, o], hp: [b.hp, o.hp], next: c.now + 1800, stance: c.now + 6000, until: [0, 0], warp: c.now + 9000 }); },
    tick(c) {
      const { S, B, now, z } = c; const [L, R] = S.twins; const lf = Math.min(L.hp / L.maxHp, R.hp / R.maxHp);
      [L, R].forEach((t, i) => { const o = i ? L : R; const lost = S.hp[i] - t.hp; if (lost > 0 && !t.dead && !o.dead) o.hp = Math.min(o.maxHp, o.hp + lost * 0.5); });
      S.hp = [L.hp, R.hp];
      if (now >= S.stance) { S.stance = now + c.gap(8000); const i = Math.random() < 0.5 ? 0 : 1, t = S.twins[i]; S.until[i] = now + 2500; c.area(t.x, t.y, 30, 'holy', 2500, { img: 'mrefl' }); c.announce(`鏡の構え（${i ? '右' : '左'}）――攻撃は跳ね返る`); }
      if (lf < 0.5 && now >= S.warp) { S.warp = now + c.gap(9000); c.say('鏡の世界へ'); for (const q of c.players) c.area(q.x, q.y, 22, 'void', 1000, { img: 'portal' });
        z.schedule(now + 1000, () => { if (c.T.done) return; for (const q of [...z.players]) if (!q.dead) { z.teleport(q, 2 * B.cx - q.x, q.y); z.fx({ t: 'blink', id: q.id }); c.area(q.x, q.y, 22, 'void', 700, { img: 'portal' }); } }); }
      if (now < S.next) return; S.next = now + c.gap((lf < 0.5 ? 1400 : 1800)); const p = c.target(); if (!p) return;
      const pts = [[p.x, p.y], [p.x + rnd(-70, 70), p.y + rnd(-60, 60)]].slice(0, c.n(2));
      for (const [x0, y] of pts) for (const x of [x0, 2 * B.cx - x0]) c.tele({ s: 'circle', x, y, r: 40, img: 'mbar' }, 850, c.pct(0.26), x < B.cx ? 'dark' : 'holy'); /* mirrored barrage */
    },
    onHit(c, atk, dmg) { const i = c.S.twins.indexOf(c.b); if (i >= 0 && c.S.until[i] > c.now) { if (atk?.kind === 'player') c.hurt(atk, Math.min(dmg, c.pct(0.12)(atk))); c.note('refl' + i, '鏡が跳ね返した！'); return 0; } return dmg; },
    onDeath(c) {
      const { S, b, z } = c; const i = S.twins.indexOf(b), o = S.twins[1 - i]; b.downAt = z.now;
      if (o.dead && z.now - (o.downAt || 0) <= 3000) return true; /* both down within 3 s */
      c.announce('片割れが倒れた――3秒以内にもう一体を'); b.xp = 0; b.gold = 0;
      z.schedule(z.now + 3000, () => { if (c.T.done || o.dead) return; const n = c.th.spawnBoss(z, c.F, { x: b.x, y: b.y }, 0.5, {}); n.name = b.name; n.throne.lead = b.throne.lead; n.xp = 0; n.gold = 0; S.twins[i] = n; S.hp[i] = n.hp; c.announce('鏡の向こうから蘇った'); });
      return false;
    },
  },
  // 10. 無人の王座: throne orbs in rings, void pillars in columns, the absolute domain (only the light gaps are safe) — and the
  // powers of the floors before it, one after another (two at once under 30%).
  emptyThrone: {
    init(c) { Object.assign(c.S, { cur: [], at: c.now + 6000, i: 0, subs: {}, own: c.now + 1500, k: 0 }); },
    tick(c) {
      const { S, b, B, now, z } = c; const lf = c.hpf(); b.x = b.home[0]; b.y = b.home[1]; const p = c.target();
      if (now >= S.own && p) { const k = ['orbs', 'pillars', 'orbs', 'pillars', 'domain'][S.k++ % 5]; S.own = now + c.gap((lf < 0.3 ? 2600 : 3200));
        if (k === 'orbs') for (let w = 0; w < 3; w++) z.schedule(now + w * 450, () => { if (c.T.done) return; const R = 50 + w * 55, off = w * 0.3, N = c.n(12); for (let i = 0; i < N; i++) { const a = off + i * TAU / N; c.tele({ s: 'circle', x: b.x + Math.cos(a) * R, y: b.y + Math.sin(a) * R, r: 20, img: 'orb' }, 750, c.pct(0.22), 'holy'); } });
        else if (k === 'pillars') { const n = 7, gap = Math.floor(rnd(0, n)); for (let i = 0; i < n; i++) if (i !== gap) { const x = B.x0 + (i + 0.5) * B.w / n; z.schedule(now + i * 120, () => { if (!c.T.done) c.tele({ s: 'rect', x, y: B.y0 - 10, a: Math.PI / 2, l: B.h + 20, w: B.w / n * 0.8, img: 'pillar' }, 1000, c.pct(0.3), 'void'); }); } }
        else { c.announce('絶対の領域――光の隙間へ'); const safe = [0, 1].map(() => ({ x: rnd(B.x0 + 40, B.x1 - 40), y: rnd(B.y0 + 40, B.y1 - 40) }));
          c.z.fx({ t: 'tele', s: 'circle', x: B.cx, y: B.cy, r: Math.max(B.w, B.h) * 0.7, d: 1800, e: 'void', img: 'dome' }); for (const s of safe) c.z.fx({ t: 'tele', s: 'circle', x: s.x, y: s.y, r: 34, d: 1800, e: 'holy', ally: 1 });
          z.schedule(now + 1800, () => { if (c.T.done) return; for (const q of [...z.players]) if (!q.dead && !safe.some(s => Math.hypot(q.x - s.x, q.y - s.y) <= 34)) c.hurt(q, c.pct(0.4)); }); } }
      if (now >= S.at) { const two = lf < 0.3; let next;
        if (two) { const pool = SUBS.filter(k => k !== 'gearKing'); const k1 = pick(pool); next = [k1, pick(pool.filter(k => k !== k1))]; } else next = [SUBS[S.i++ % SUBS.length]];
        for (const k of S.cur) RULES[k].stop?.(sub(c, k)); z.areas = z.areas.filter(r => !r.throne); b.invulnUntil = 0;
        S.cur = next; S.at = now + (two ? 16000 : 14000); for (const k of next) { S.subs[k] = {}; RULES[k].init?.(sub(c, k)); }
        c.announce(`無人の王座が「${next.map(k => FLOOR_NAME[k]).join('」と「')}」の力を呼び出した`); }
      for (const k of S.cur) { RULES[k].tick(sub(c, k)); b.x = b.home[0]; b.y = b.home[1]; }
    },
    onHit(c, atk, dmg, o) { for (const k of c.S.cur) { const r = RULES[k]; if (r.onHit) { dmg = r.onHit(sub(c, k), atk, dmg, o); if (!(dmg > 0)) return 0; } } return dmg; },
  },
};
RULES.divider.stop = c => { for (const a of c.z.actors.values()) if (a.throneDecoy && !a.dead) { a.xp = 0; a.gold = 0; c.z.kill(a, c.b, c.z.now); } }; /* borrowed power ends: fakes vanish */
const SUBS = ['gearKing', 'clockExec', 'fakeHero', 'spears', 'blackWhite', 'soundEater', 'divider', 'blankKing']; // the twins need a second boss: not borrowed
const FLOOR_NAME = Object.fromEntries(THRONE_FLOORS.map(f => [f.rule, f.name]));
function sub(c, k) { return ctx(c.th, c.z, c.b, c.now, c.dt, c.S.subs[k] ||= {}, true); }
export { RULES, inShape };

// ── boss strength from the challenger. Damage per second the player can deal to this boss: the normal combo plus the
// slotted skills at their real cooldowns (cooldown reduction and skill levels included, limited by SP unless the build
// sustains it) with the player's attack, crit, armour penetration, weapon rarity / enhancement (all in the stats).
// Boss HP = that DPS × the floor's intended fight length × the share of time the boss can actually be hit.
const UPTIME = { gearKing: 0.4, mirrorTwins: 0.5 };
export function fightLength(F) { return (50 + F.floor * 7) * 1000; }
export function playerDps(p, def) {
  const st = p.stats, sm = st.mods || {}, crit = Math.min(1, st.crit || 0), critMul = 1 + crit * Math.max(0, (st.critDmg || 1.5) - 1);
  const atk = Math.max(st.atk || 0, st.matk || 0), pen = sm.pen || 0; const hit = m => dmgFormula(atk, m, def, pen) * critMul;
  const combo = p.wt?.combo || []; const aspd = Math.max(0.2, p.aspdNow?.() || st.aspd || 1);
  const cm = combo.reduce((n, s) => n + (s.m || 1) * (s.h || 1), 0), ct = combo.reduce((n, s) => n + s.t[0] + s.t[1] + s.t[2], 0) / aspd;
  const comboDps = ct > 0 ? hit(cm) / (ct / 1000) : 0;
  const cdr = Math.min(0.7, st.cdr || 0); let skillDps = 0, spRate = 0;
  for (const id of p.ch?.skills?.slots || []) { const sk = id && DATA.skills.get(id); if (!sk || sk.kind === 'passive') continue;
    const lv = p.skillLv?.(id) || 1, lvM = 1 + (lv - 1) * 0.06; let m = 0;
    for (const e of sk.eff || []) { if (e.t === 'hit') m += (e.m || 0) * (e.h || 1) * (e.shape?.n || 1); else if (e.t === 'barrage') m += (e.m || 0) * (e.n || 1); else if (e.t === 'zone' && !e.heal && e.tick > 0) m += (e.m || 0) * e.dur / e.tick;
      else if (e.t === 'armbeam') m += (e.m || 0) * (e.dur || 2000) / 150; else if (['dash', 'leap', 'counter'].includes(e.t)) m += e.m || 0; }
    const cd = Math.max(250, (sk.cd || 0) * (1 - cdr) * (1 - (lv - 1) * 0.03), sk.cast || 0); const rate = 1000 / cd; skillDps += hit(m * lvM) * rate; spRate += (sk.cost || 0) * rate; }
  const spIn = (st.spRegen || 1) + (p.maxSp || 0) / 90; const f = spRate > spIn ? spIn / spRate : 1; /* SP-limited unless the build sustains it */
  return comboDps + skillDps * f;
}
// Boss offence from the challenger's sustain: max HP, damage reduction, natural regeneration, lifesteal (weapon traits and
// buffs included in the stats) and the healing / shield / regen skills in the slots. A build that cannot heal meets fewer,
// slower and weaker attacks; a build that heals a lot meets the full barrage.
const DIFF0 = { dmg: 1, rate: 1, cnt: 1, frame: 100 };
export function playerSustain(p, dps) {
  const st = p.stats, sm = st.mods || {}, mh = Math.max(1, p.maxHp); let heal = (st.regen || 0) + (sm.ls || 0) * dps / mh; const cdr = Math.min(0.7, st.cdr || 0);
  for (const id of p.ch?.skills?.slots || []) { const sk = id && DATA.skills.get(id); if (!sk) continue; const cd = Math.max(1000, (sk.cd || 0) * (1 - cdr));
    for (const e of sk.eff || []) { if (e.t === 'heal') heal += (e.amt || 0) * 1000 / cd; else if (e.t === 'shield') heal += (e.amt || 0) * 1000 / cd; else if (e.t === 'zone' && e.heal) heal += e.heal * (e.dur / Math.max(200, e.tick)) * 1000 / cd;
      else if (e.t === 'buff' && e.mods?.regen) heal += e.mods.regen * Math.min(1, e.dur / cd); else if (e.t === 'buff' && e.mods?.ls) heal += e.mods.ls * dps / mh * Math.min(1, e.dur / cd); else if (sk.kind === 'passive' && e.mods?.ls) heal += e.mods.ls * dps / mh; } }
  return { heal: Math.min(0.2, heal), dr: Math.min(0.6, st.dr || 0) };
}
export function bossDiff(p, F, dps) {
  const { heal, dr } = playerSustain(p, dps); const k = Math.min(1.25, (0.5 + heal * 12) * (1 + dr * 0.5)) * (1 + (F.floor - 1) * 0.03);
  return { k: +k.toFixed(2), heal: +heal.toFixed(3), dr, dmg: +k.toFixed(2), rate: +(0.7 + 0.3 * k).toFixed(2), cnt: +(0.35 + 0.65 * k).toFixed(2), frame: Math.max(3, Math.min(100, Math.round(p.maxHp * 0.008 * k))) };
}
function bossPower(p, F) {
  const probe = makeBoss(F.base, F.lv, 'NORMAL', 1); const dps = playerDps(p, probe.stats.def || 0);
  const target = fightLength(F), up = UPTIME[F.rule] ?? 0.7; const base = 1000 * F.floor; /* floor for very weak builds */
  return { dps: Math.round(dps), target, bossHp: Math.max(base, Math.round(dps * target / 1000 * up)), diff: bossDiff(p, F, dps) };
}
// one-time reset (2026-12): every character's throne progress and the 玉座の覇者 title, before the robot arm reward
export function resetThrone(ch) {
  if ((ch.progress.throneV || 0) >= 2) return;
  ch.progress.throne = { cleared: 0, best: 0, at: {} }; ch.progress.titles = (ch.progress.titles || []).filter(t => t !== '玉座の覇者'); ch.progress.throneV = 2;
}
