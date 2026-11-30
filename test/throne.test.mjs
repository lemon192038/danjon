// ボスの玉座: floor gating, server-side clear, save-before-next-floor, no double rewards, per-player progress, and every
// boss rule runs (phases included) without errors while actually threatening the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
process.env.DATA_DIR = '/tmp/claude-0/abyss-throne-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { THRONE, THRONE_FLOORS } = await import('../shared/data/throne.js');
const { RULES } = await import('../server/game/throne.js');
const { dealDamage } = await import('../server/game/combat.js');
await store.init();
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('boss throne: progression, saving and every boss rule', async () => {
  const w = new World(); w.stop(); // the test drives the arena clock itself
  const errors = []; const origErr = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); };
  try {
    const join = (user, name) => { const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} };
      const r = store.register(user, 'pass1234'); const s = w.attach(ws, r.account); w.handle(s, { t: 'create', name, wt: 1 });
      w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); s.out = out; s.ch.level = 150; s.actor.refreshStats(); return s; };
    const last = (s, t) => [...s.out].reverse().find(m => m.t === t);
    const menu = (s, o) => { s.out.length = 0; w.handle(s, { t: 'menu', op: 'throne', ...o }); };
    const A = join('throneA', '玉座挑戦者'), Bp = join('throneB', '別の挑戦者');
    const tough = s => { const a = s.actor; a.maxHp = a.hp = 1e9; };
    const run = (z, ms, each) => { for (let t = 0; t < ms; t += 50) { each?.(t); z.tick(50); } };

    // panel: starts at floor 1, data for all floors
    menu(A, {}); const P0 = last(A, 'open'); assert.equal(P0.service, 'throne'); assert.equal(P0.data.next, 1); assert.equal(P0.data.floors.length, THRONE.maxFloor);
    assert.equal(THRONE_FLOORS.length, THRONE.maxFloor); for (const f of THRONE_FLOORS) assert.ok(RULES[f.rule], `rule for floor ${f.floor}`);
    // cannot skip floors; must start from a town
    menu(A, { act: 'start', floor: 3 }); assert.ok(last(A, 'err'), 'floor 3 refused at 0 cleared'); assert.notEqual(A.actor.zone.kind, 'arena');
    menu(A, { act: 'start' }); let z = A.actor.zone; assert.equal(z.kind, 'arena'); assert.equal(z.throne.floor, 1); assert.equal(z.throne.owner, A.ch.id);
    const boss = z.throne.bosses[0]; assert.equal(boss.throne.rule, 'gearKing');

    // 歯車の王: invulnerable while the gears turn, stops for 10 s after surviving
    tough(A); z.tick(50); assert.ok(boss.invulnUntil > z.now, 'gear king cannot be hurt during the barrage');
    { const S = boss.throne.S; run(z, 3000); const g = S.gears.find(x => x.red); assert.ok(g, 'red gears appear'); z.fxq.length = 0; A.actor.x = g.a.x; A.actor.y = g.a.y; z.tick(50);
      assert.ok(z.fxq.some(f => f.t === 'dmg' && f.a === 1 && f.v === 10), 'touching a red gear: 10 damage per frame'); }
    const hits = z => z.fxq.filter(f => f.t === 'dmg' && f.a === 1).length; z.fxq.length = 0; run(z, 16000, t => { A.actor.x = z.throne.box.cx + Math.cos(t / 400) * 80; A.actor.y = z.throne.box.cy + Math.sin(t / 400) * 60; });
    assert.equal(boss.throne.S.ph, 'rest', 'survived the barrage'); assert.equal(boss.invulnUntil, 0, 'gear king stops: vulnerable now');
    const goldBefore = A.ch.gold;
    z.kill(boss, A.actor, z.now); assert.equal(A.ch.progress.throne.cleared, 1); assert.equal(A.ch.progress.throne.best, 1);
    assert.ok(A.ch.gold > goldBefore, 'first clear reward'); const goldAfter = A.ch.gold;
    w.throne.onBossKilled(z, boss); assert.equal(A.ch.gold, goldAfter, 'no double reward'); assert.equal(A.ch.progress.throne.cleared, 1);
    // the next floor waits for the save confirmation
    assert.ok(w.throne.unsaved.has(A.ch.id), 'saving'); menu(A, { act: 'start' }); assert.equal(A.actor.zone, z, 'not before the save is confirmed');
    for (let i = 0; i < 40 && w.throne.unsaved.has(A.ch.id); i++) await sleep(25);
    assert.ok(!w.throne.unsaved.has(A.ch.id), 'save confirmed');
    const file = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'chars', A.ch.id + '.json'), 'utf8')); assert.equal(file.progress.throne.cleared, 1, 'floor 1 clear is in the saved character');
    assert.equal(last(A, 'open').data.save.state, 'saved');

    // replay of a cleared floor: no progress, no reward
    menu(A, { act: 'start', floor: 1 }); z = A.actor.zone; assert.equal(z.throne.floor, 1); const g1 = A.ch.gold; z.kill(z.throne.bosses[0], A.actor, z.now);
    assert.equal(A.ch.gold, g1); assert.equal(A.ch.progress.throne.cleared, 1); assert.ok(!w.throne.unsaved.has(A.ch.id));
    // next floor (2) from inside the finished arena; floor 3 still closed
    menu(A, { act: 'start', floor: 3 }); assert.ok(last(A, 'err')); menu(A, { act: 'start' }); z = A.actor.zone; assert.equal(z.throne.floor, 2);

    // read-only store: the clear is not confirmed → the next floor stays closed
    store.configure({ readOnly: true }); z.kill(z.throne.bosses[0], A.actor, z.now); await sleep(50);
    assert.equal(w.throne.unsaved.get(A.ch.id)?.state, 'readonly'); menu(A, { act: 'start' }); assert.ok(last(A, 'err')); assert.equal(A.actor.zone, z);
    store.configure({ readOnly: false }); w.throne.persist(A, 2, {}); for (let i = 0; i < 40 && w.throne.unsaved.has(A.ch.id); i++) await sleep(25); assert.ok(!w.throne.unsaved.has(A.ch.id));

    // per-player progress: B is unaffected and gets its own arena
    menu(Bp, {}); assert.equal(last(Bp, 'open').data.cleared, 0); menu(Bp, { act: 'start' }); assert.equal(Bp.actor.zone.throne.floor, 1); assert.notEqual(Bp.actor.zone, A.actor.zone); w.throne.leave(Bp);

    // every rule: 45 s with a moving player while the boss HP is driven through all phases; it must threaten the player
    for (const F of THRONE_FLOORS) {
      A.ch.progress.throne.cleared = F.floor - 1; w.throne.unsaved.delete(A.ch.id); if (A.actor.zone.kind !== 'town') w.throne.leave(A);
      menu(A, { act: 'start', floor: F.floor }); z = A.actor.zone; assert.equal(z.throne.floor, F.floor, F.name); tough(A); z.fxq.length = 0; const e0 = errors.length;
      run(z, 45000, t => { A.actor.hp = A.actor.maxHp; const B = z.throne.box; A.actor.x = B.cx + Math.cos(t / 700) * B.w * 0.3; A.actor.y = B.cy + Math.sin(t / 900) * B.h * 0.3; if (t === 20000) w.handle(A, { t: 'skill', i: 0 });
        if (t % 1000 === 0) for (const b of z.throne.bosses) if (!b.dead && b.throne) b.hp = Math.max(1, b.hp - b.maxHp * 0.02); });
      assert.ok(!A.actor.dead, `${F.name}: survivable`); assert.equal(errors.length, e0, `${F.name}: no errors (${errors.slice(e0, e0 + 2).join(' | ')})`);
      assert.ok(hits(z) > 0, `${F.name}: attacks hit a player who does not avoid them`);
      const alive = z.throne.bosses.filter(b => !b.dead && b.throne); assert.ok(alive.length >= 1, `${F.name}: boss alive`);
      for (const b of alive) z.kill(b, A.actor, z.now); assert.equal(z.throne.done, true, `${F.name}: cleared when its bosses fall together`);
      assert.equal(A.ch.progress.throne.cleared, F.floor);
      assert.ok(!z.areas.some(r => r.throne), `${F.name}: arena hazards removed`);
    }
    for (let i = 0; i < 40 && w.throne.unsaved.has(A.ch.id); i++) await sleep(25);
    assert.ok(A.ch.progress.titles.includes('玉座の覇者')); menu(A, {}); assert.equal(last(A, 'open').data.next, null, 'all floors cleared');

    // boss-specific mechanics
    const enter = f => { A.ch.progress.throne.cleared = f - 1; w.throne.unsaved.delete(A.ch.id); if (A.actor.zone.kind !== 'town') w.throne.leave(A); menu(A, { act: 'start', floor: f }); const z = A.actor.zone; tough(A); z.tick(50); return [z, z.throne.bosses[0]]; };
    const hit = (z, b, skill) => { b.invulnUntil = 0; const h = b.hp; dealDamage(z, A.actor, b, { m: 1, isSkill: skill ? 1 : 0, noCounter: 1 }, z.now); return h - b.hp; };
    let b, S;
    // 2 傀儡王: a string inverts the controls, a dodge cuts it
    [z, b] = enter(2); S = b.throne.S; assert.ok(b.img?.includes('s2'), 'illustration sprite'); menu(A, {}); assert.ok(last(A, 'open').data.floors[1].portrait.includes('p2'));
    S.str = z.now; run(z, 1200); assert.ok(A.actor.invertUntil > z.now, 'string hit → controls inverted');
    { const x0 = A.actor.x; A.actor.input = { mx: 1, my: 0 }; run(z, 300); assert.ok(A.actor.x < x0, 'right input moves left'); A.actor.input = {}; }
    A.actor.action = { type: 'dodge', until: z.now + 300, lockMove: true }; z.tick(50); assert.equal(A.actor.invertUntil, 0, 'dodge cuts the string');
    // 3 千眼の観測者: the 7th hit of the same kind in a row is evaded, a different kind gets through
    [z, b] = enter(3); for (let i = 0; i < 6; i++) assert.ok(hit(z, b, 0) > 0, 'normal hits land'); assert.equal(hit(z, b, 0), 0, 'seen through'); assert.ok(hit(z, b, 1) > 0, 'a skill lands');
    // 4 反逆の鏡騎士: mirror stance reflects
    [z, b] = enter(4); b.throne.S.until = z.now + 3000; { const hp = A.actor.hp; assert.equal(hit(z, b, 0), 0, 'reflected'); assert.ok(A.actor.hp < hp, 'attacker takes the reflection'); } b.throne.S.until = 0; assert.ok(hit(z, b, 0) > 0);
    // 5 砂時計の処刑人: the hourglass, the rewind
    [z, b] = enter(5); S = b.throne.S; const toasts = () => A.out.filter(m => m.t === 'toast').map(m => m.v).join('|');
    S.sandEnd = z.now + 50; S.sandHp = b.hp; A.out.length = 0; run(z, 100); assert.match(toasts(), /砂が落ち切った/, 'not enough damage → execution');
    S.sandEnd = z.now + 50; S.sandHp = b.hp + b.maxHp * 0.2; A.out.length = 0; run(z, 100); assert.match(toasts(), /処刑は中断/, 'enough damage stops it');
    { const B = z.throne.box; A.actor.x = B.cx + 60; A.actor.y = B.cy + 30; S.hist[A.actor.id] = [[z.now - 100, B.cx - 60, B.cy + 30]]; S.rew = z.now; run(z, 1150);
      assert.ok(Math.hypot(A.actor.x - (B.cx - 60), A.actor.y - (B.cy + 30)) < 4, 'rewound to the past position'); }
    // 6 永久機関: burning core absorbs and heals, venting takes 1.5x
    [z, b] = enter(6); S = b.throne.S; b.hp = Math.round(b.maxHp / 2); assert.ok(hit(z, b, 0) < 0, 'burning: the hit heals it'); S.ph = 'vent'; assert.ok(hit(z, b, 0) > 0, 'venting: damage');
    // 7 禁忌の調合師: red = normal only, blue = skills only
    [z, b] = enter(7); S = b.throne.S; S.pot = 'red'; assert.ok(hit(z, b, 0) > 0); assert.equal(hit(z, b, 1), 0); S.pot = 'blue'; assert.equal(hit(z, b, 0), 0); assert.ok(hit(z, b, 1) > 0);
    // 8 影喰らい: only from inside a light
    [z, b] = enter(8); S = b.throne.S; for (const l of S.lights) { l.x = -9999; l.tx = null; } assert.equal(hit(z, b, 0), 0, 'from the dark: absorbed');
    S.lights[0].x = A.actor.x; S.lights[0].y = A.actor.y; assert.ok(hit(z, b, 0) > 0, 'from the light: damage');
    // 9 禁書の編集者: articles
    [z, b] = enter(9); S = b.throne.S; S.lawAt = z.now + 1e6; S.law = 'noskill'; assert.equal(hit(z, b, 1), 0); assert.ok(hit(z, b, 0) > 0);
    S.law = 'healatk'; b.hp = Math.round(b.maxHp / 2); assert.ok(hit(z, b, 0) < 0, 'normal attack heals'); S.law = 'invert'; z.tick(50); assert.ok(A.actor.invertUntil > z.now, 'inverted by the article');
    // 10 無人の王座: borrows the earlier powers in turn, two at once under 30%
    [z, b] = enter(10); S = b.throne.S; const seen = new Set(); A.actor.invulnUntil = Infinity; run(z, 45000, () => seen.add(S.cur.join('+'))); A.actor.invulnUntil = 0; assert.ok(seen.size >= 3, `cycles powers (${[...seen].join(',')})`);
    b.hp = Math.round(b.maxHp * 0.2); S.at = z.now; z.tick(50); assert.equal(S.cur.length, 2, 'two powers at once');
    assert.equal(errors.length, 0, errors.slice(0, 2).join(' | '));
    w.throne.leave(A); assert.ok(!(A.actor.invertUntil > A.actor.zone.now), 'no inversion outside');
  } finally { console.error = origErr; w.stop(); }
});
