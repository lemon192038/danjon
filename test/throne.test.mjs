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
const { DATA } = await import('../server/data.js');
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
    const boss = z.throne.bosses[0]; const b0img = b => /s1\.png$/.test(b.img || ''); assert.equal(boss.throne.rule, 'gearKing');

    // 歯車の王: invulnerable while the gears turn, stops for 10 s after surviving
    tough(A); z.tick(50); assert.ok(boss.invulnUntil > z.now, 'gear king cannot be hurt during the barrage');
    { const S = boss.throne.S; run(z, 3000); const g = S.gears.find(x => x.red); assert.ok(g, 'red gears appear'); z.fxq.length = 0; A.actor.x = g.a.x; A.actor.y = g.a.y; z.tick(50);
      assert.ok(z.fxq.some(f => f.t === 'dmg' && f.a === 1 && f.v === z.throne.diff.frame), 'touching a red gear: fixed damage per frame');
      assert.ok(S.gears.length >= 25, `the field is full of gears (${S.gears.length})`); assert.ok(g.a.opt.vfx === 'th:gearR', 'gear picture'); assert.ok(b0img(boss), 'boss illustration');
      S.beam = z.now; z.tick(50); assert.ok(S.beams.length >= 2, 'several beams at once'); assert.ok(z.fxq.some(f => f.t === 'tele' && f.img === 'beam'), 'beam picture'); }
    const hits = z => z.fxq.filter(f => f.t === 'dmg' && f.a === 1).length; z.fxq.length = 0; run(z, 16000, t => { A.actor.x = z.throne.box.cx + Math.cos(t / 400) * 80; A.actor.y = z.throne.box.cy + Math.sin(t / 400) * 60; });
    assert.equal(boss.throne.S.ph, 'rest', 'survived the barrage'); assert.equal(boss.invulnUntil, 0, 'gear king stops: vulnerable now');
    const goldBefore = A.ch.gold;
    z.kill(boss, A.actor, z.now); assert.equal(A.ch.progress.throne.cleared, 1); assert.equal(A.ch.progress.throne.best, 1);
    assert.ok(A.ch.gold > goldBefore, 'first clear reward'); const goldAfter = A.ch.gold;
    const armW = it => it.kind === 'weapon' && it.ref === '107_001'; assert.equal(A.ch.inventory.filter(armW).length, 1, 'floor 1: robot arm starter weapon'); assert.ok(A.ch.progress.throneArm);
    w.throne.onBossKilled(z, boss); assert.equal(A.ch.gold, goldAfter, 'no double reward'); assert.equal(A.ch.inventory.filter(armW).length, 1, 'weapon only once'); assert.equal(A.ch.progress.throne.cleared, 1);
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

    // solo only: in a party the throne and duels are refused; no party can be formed inside
    w.throne.leave(A); menu(A, {}); w.handle(A, { t: 'menu', op: 'invite', name: Bp.ch.name }); const inv = [...Bp.out].reverse().find(m => m.t === 'party' || m.t === 'invite' || m.t === 'partyInvite');
    const P = w.partyOf(A.ch.id); if (P) { w.handle(Bp, { t: 'menu', op: 'accept', pid: P.id }); }
    assert.ok(w.inParty(A.ch.id), `party formed (${inv?.t})`); menu(A, { act: 'start' }); assert.match(last(A, 'err')?.v || '', /パーティー/); assert.equal(A.actor.zone.kind, 'town');
    assert.match(w.pvp.where(A.actor) || '', /パーティー/, 'no duel in a party'); menu(A, {}); assert.ok(last(A, 'open').data.party);
    w.leaveParty(Bp.ch.id); assert.ok(!w.inParty(A.ch.id)); menu(A, { act: 'start' }); z = A.actor.zone; assert.ok(z.throne, 'solo: allowed');
    A.out.length = 0; w.handle(A, { t: 'menu', op: 'invite', name: Bp.ch.name }); assert.match(last(A, 'err')?.v || '', /パーティー/, 'no invites from inside the throne'); assert.ok(!w.inParty(A.ch.id));
    // boss strength follows the challenger: a much stronger build meets a much tougher boss; a runaway build is re-measured
    { w.throne.leave(A); menu(A, { act: 'start', floor: 2 }); const weak = A.actor.zone.throne.bossHp; w.throne.leave(A);
      const wid = A.ch.equip.weapon, best = DATA.wtWeapons.get(A.actor.wt.id)[99]; A.ch.inventory.push({ uid: 'BEST', kind: 'weapon', ref: best.id, plus: 10 }); A.ch.equip.weapon = 'BEST'; A.actor.refreshStats();
      A.ch.skills.slots = DATA.wtSkills.get(A.actor.wt.id).filter(x => x.kind !== 'passive').slice(0, 4).map(x => x.id); for (const id of A.ch.skills.slots) A.ch.skills.levels[id] = { lv: 10, uses: 0 };
      menu(A, { act: 'start', floor: 2 }); const z2 = A.actor.zone; A.ch.equip.weapon = wid; A.actor.refreshStats();
      assert.ok(z2.throne.bossHp > weak * 3, `HP follows the build (${weak} → ${z2.throne.bossHp})`); assert.equal(z2.throne.bosses[0].maxHp, z2.throne.bossHp);
      const b2 = z2.throne.bosses[0]; const hp0 = b2.maxHp; z2.throne.t0 = z2.now - 9000; z2.throne.dealt = hp0 * 0.9; b2.hp = Math.round(hp0 * 0.1); w.throne.retune(z2, z2.now);
      assert.ok(b2.maxHp > hp0 * 2, 'boss HP raised for a build that melts it'); w.throne.leave(A); }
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
      assert.ok(z.fxq.some(f => f.t === 'tele' && f.img), `${F.name}: attack pictures`);
      { const big = Math.max(...z.fxq.filter(f => f.t === 'dmg' && f.a === 1).map(f => f.v)); assert.ok(big <= A.actor.maxHp * 0.45 + 1, `${F.name}: no one-shot (${big})`); }
      const alive = z.throne.bosses.filter(b => !b.dead && b.throne); assert.ok(alive.length >= 1, `${F.name}: boss alive`);
      for (const b of alive) z.kill(b, A.actor, z.now); assert.equal(z.throne.done, true, `${F.name}: cleared when its bosses fall together`);
      assert.equal(A.ch.progress.throne.cleared, F.floor);
      assert.ok(!z.areas.some(r => r.throne), `${F.name}: arena hazards removed`);
    }
    for (let i = 0; i < 40 && w.throne.unsaved.has(A.ch.id); i++) await sleep(25);
    assert.ok(A.ch.progress.titles.includes('玉座の覇者')); menu(A, {}); assert.equal(last(A, 'open').data.next, null, 'all floors cleared');

    // boss offence follows the challenger's sustain (regen / lifesteal / heal skills / damage reduction)
    { const { bossDiff } = await import('../server/game/throne.js'); const st = A.actor.stats, keep = [st.regen, st.dr, st.mods.ls]; st.regen = 0; st.dr = 0; st.mods.ls = 0; const F1 = THRONE_FLOORS[0];
      const lo = bossDiff(A.actor, F1, 100); st.regen = 0.03; st.mods.ls = 0.2; st.dr = 0.3; const hi = bossDiff(A.actor, F1, 100); [st.regen, st.dr, st.mods.ls] = keep;
      assert.ok(hi.dmg > lo.dmg && hi.rate > lo.rate && hi.cnt > lo.cnt, `sustain raises firepower, frequency and gimmicks (${JSON.stringify(lo)} → ${JSON.stringify(hi)})`); assert.ok(lo.dmg < 1 && lo.cnt < 1, 'a build without healing gets an easier boss'); }
    // one-time reset of every character's throne progress and title
    { const { resetThrone } = await import('../server/game/throne.js'); const ch = { progress: { throne: { cleared: 7, best: 7, at: {} }, titles: ['駆け出し冒険者', '玉座の覇者'] } };
      resetThrone(ch); assert.equal(ch.progress.throne.cleared, 0); assert.ok(!ch.progress.titles.includes('玉座の覇者')); assert.ok(ch.progress.titles.includes('駆け出し冒険者'));
      ch.progress.throne.cleared = 3; ch.progress.titles.push('玉座の覇者'); resetThrone(ch); assert.equal(ch.progress.throne.cleared, 3, 'only once'); }
    // boss-specific mechanics
    const enter = f => { A.ch.progress.throne.cleared = f - 1; w.throne.unsaved.delete(A.ch.id); if (A.actor.zone.kind !== 'town') w.throne.leave(A); menu(A, { act: 'start', floor: f }); const z = A.actor.zone; tough(A); z.tick(50); return [z, z.throne.bosses[0]]; };
    const hit = (z, b, skill) => { b.invulnUntil = 0; const h = b.hp; dealDamage(z, A.actor, b, { m: 1, isSkill: skill ? 1 : 0, noCounter: 1 }, z.now); return h - b.hp; };
    let b, S; menu(A, {}); assert.ok(last(A, 'open').data.floors[8].portrait.includes('p9'), 'portrait');
    // 9 鏡界の双子: one twin alone does not clear (it comes back after 3 s); the mirror stance reflects
    [z, b] = enter(9); S = b.throne.S; const [L, R] = z.throne.bosses; S.until = [z.now + 3000, 0]; { const hp = A.actor.hp; assert.equal(hit(z, L, 0), 0, 'reflected'); assert.ok(A.actor.hp < hp, 'reflection hurts'); } assert.ok(hit(z, R, 0) > 0, 'the other twin takes damage');
    z.kill(L, A.actor, z.now); assert.equal(z.throne.done, false); run(z, 3500); assert.equal(z.throne.bosses.filter(x => !x.dead && x.throne).length, 2, 'twin revived');
    // 10 無人の王座: its own attacks plus the earlier powers in turn, two at once under 30%
    [z, b] = enter(10); S = b.throne.S; const seen = new Set(); A.actor.invulnUntil = Infinity; run(z, 50000, () => seen.add(S.cur.join('+'))); A.actor.invulnUntil = 0;
    assert.ok(seen.size >= 3, `borrows powers (${[...seen].join(',')})`); for (const k of ['orb', 'pillar']) assert.ok(z.fxq.some(f => f.t === 'tele' && f.img === k), `throne ${k}`);
    b.hp = Math.round(b.maxHp * 0.2); S.at = z.now; z.tick(50); assert.equal(S.cur.length, 2, 'two powers at once');
    assert.equal(errors.length, 0, errors.slice(0, 2).join(' | '));
    w.throne.leave(A);
  } finally { console.error = origErr; w.stop(); }
});
