// Skill cooldowns and meters (special gauges, chrono gauge, morph resource / form) continue when the player changes zone:
// dungeon floors, duel rounds, entering and leaving. Each zone has its own clock, so the time left is what must carry over.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-carry-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { DATA } = await import('../server/data.js');
await store.init();

test('cooldowns and meters carry over across floors and duel rounds', () => {
  const w = new World(); w.stop();
  try {
    const join = (user, name) => { const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} };
      const s = w.attach(ws, store.register(user, 'pass1234').account); w.handle(s, { t: 'create', name, wt: 1 }); w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); s.out = out; return s; };
    const A = join('carryA', '持ち越しA'), B = join('carryB', '持ち越しB');
    const left = (a, id) => a.cds[id] - a.zone.now;
    const set = a => { a.cds.sk1 = a.zone.now + 9000; a.spCd = a.zone.now + 5000; a.gauge = { chi: 7, heat: 40 }; a.chrono = { style: 'pierce', gauge: 63, collapseUntil: a.zone.now + 4000, combo: 12, lastHit: a.zone.now, hits: new Map(), planted: [] }; };
    // dungeon: entering and going to the next floor (new zones with their own clocks)
    set(A.actor); const town = A.actor.zone; for (let i = 0; i < 40; i++) town.tick(50); /* 2 s pass in town, nothing else */
    const before = left(A.actor, 'sk1');
    w.enterDungeon(A, DATA.dungeons ? [...DATA.dungeons.keys()][0] : 'd01', 'NORMAL', 1); let z = A.actor.zone; assert.equal(z.kind, 'dungeon');
    assert.ok(Math.abs(left(A.actor, 'sk1') - before) < 60, `cooldown left kept (${before} → ${left(A.actor, 'sk1')})`); assert.ok(A.actor.spCd > z.now, 'special cooldown kept');
    assert.deepEqual(A.actor.gauge, { chi: 7, heat: 40 }, 'special gauges kept'); assert.equal(A.actor.chrono.gauge, 63); assert.equal(A.actor.chrono.style, 'pierce'); assert.ok(A.actor.chrono.collapseUntil > z.now, 'collapse continues');
    for (let i = 0; i < 20; i++) z.tick(50); const b2 = left(A.actor, 'sk1'); w.nextFloor(A, z); assert.equal(A.actor.zone.floor, 2, 'next floor');
    assert.ok(Math.abs(left(A.actor, 'sk1') - b2) < 60, 'kept on the next floor'); assert.equal(A.actor.chrono.gauge, 63); assert.equal(A.actor.gauge.chi, 7);
    // expired cooldowns do not come back
    A.actor.cds.old = A.actor.zone.now - 1; w.enterZone(A, w.zones.get('haven')); assert.ok(!(A.actor.cds.old > A.actor.zone.now));
    // morph meter / form
    A.actor.morph = { stage: 2, res: 55, halfUntil: A.actor.zone.now + 6000, cd: 0, hist: [1, 2], resStacks: 3 }; w.enterZone(A, w.zones.get('haven'));
    assert.equal(A.actor.morph.res, 55); assert.equal(A.actor.morph.stage, 2); assert.ok(A.actor.morph.halfUntil > A.actor.zone.now); assert.deepEqual(A.actor.morph.hist, []);
    // duel: round 2 keeps what round 1 left
    w.enterZone(A, w.zones.get('haven')); w.enterZone(B, w.zones.get('haven')); B.actor.x = A.actor.x + 30; B.actor.y = A.actor.y; A.actor.morph = null; A.actor.chrono = null;
    const M = w.pvp.start(A, B, 3); const dz = A.actor.zone; for (let i = 0; i < 80; i++) dz.tick(50); A.actor.cds.sk2 = dz.now + 8000; A.actor.gauge = { soul: 4 };
    const r1 = left(A.actor, 'sk2'); w.pvp.round(M); assert.equal(M.round, 2); assert.ok(Math.abs(left(A.actor, 'sk2') - r1) < 60, 'cooldown continues into round 2'); assert.deepEqual(A.actor.gauge, { soul: 4 }, 'meter continues into round 2');
  } finally { w.stop(); }
});
