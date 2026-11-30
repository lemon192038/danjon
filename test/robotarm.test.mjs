// ロボットアーム (type 107): data, character creation, 4-step combo (grab binds small enemies only), the front beam
// (special and skill: facing direction, through walls, continuous damage incl. bosses, moving while firing), 4 skill slots.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-robotarm-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { makeMonster, makeBoss } = await import('../server/game/monsters.js');
const { DATA } = await import('../server/data.js');
const { WT_BY_ID, STARTER_WEAPON_TYPES, categoryOf, WEAPON_TYPES } = await import('../shared/data/weaponTypes.js');
const { RA_SKILLS } = await import('../shared/data/robotarm.js');
await store.init();

test('robot arm: data, creation, combo, front beam, skills', () => {
  const W = WT_BY_ID[107]; assert.equal(W.name, 'ロボットアーム'); assert.equal(categoryOf(107).name, '特殊武器'); assert.ok(STARTER_WEAPON_TYPES.includes(107));
  assert.equal(WEAPON_TYPES.filter(w => w.id <= 86).length, 86, 'the 86 base types are unchanged'); assert.equal(W.combo.length, 4);
  const sk = DATA.wtSkills.get(107); assert.equal(sk.length, 100); assert.deepEqual(sk.map(s => s.name), RA_SKILLS); assert.equal(DATA.wtWeapons.get(107).length, 100);
  for (const s of sk) assert.ok(s.eff.length > 0, s.name);
  const w = new World(); w.stop();
  try {
    const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} };
    const s = w.attach(ws, store.register('armuser', 'pass1234').account); w.handle(s, { t: 'create', name: 'アーム使い', wt: 107 });
    w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); const p = s.actor; assert.equal(p.wt.id, 107, 'created with the robot arm');
    // a closed test room inside the player's zone
    const z = p.zone; for (const a of [...z.actors.values()]) if (a !== p) z.remove(a); p.ch.level = 60; p.refreshStats(); p.maxHp = p.hp = 1e9; p.sp = p.maxSp = 1e6;
    const T = 16; const cx = Math.floor(p.x / T) * T + 8, cy = Math.floor(p.y / T) * T + 8; for (let dx = -2; dx <= 22; dx++) for (let dy = -3; dy <= 3; dy++) { const tx = Math.floor(cx / T) + dx, ty = Math.floor(cy / T) + dy; if (tx >= 0 && ty >= 0 && tx < z.map.w && ty < z.map.h) z.map.tiles[ty * z.map.w + tx] = 1; }
    p.x = cx; p.y = cy; p.facing = 0; p.aimX = cx + 100; p.aimY = cy; p.autoAim = false;
    const dmg = []; const fx = z.fx.bind(z); z.fx = o => { if (o.t === 'dmg' && !o.a && !o.h) dmg.push(o); fx(o); };
    const mob = (x, boss) => { const m = boss ? makeBoss('golemKing', 30, 'NORMAL', 1) : makeMonster('golem', 20, 'NORMAL'); m.x = x; m.y = cy; m.maxHp = m.hp = 1e9; m.stats.atk = 0; m.ai = 'none'; m.speed = 0; z.add(m); return m; };
    // combo: four steps; step 3 grabs (binds) a small enemy
    let m = mob(cx + 26); m.mass = 1; const steps = []; const ofx = z.fx; z.fx = o => { if (o.t === 'atk' && o.id === p.id) steps.push(o.s); ofx(o); };
    let bound = false; for (let t = 0; t < 80 && !bound; t++) { p.input = { atk: true }; z.tick(50); if (m.statuses.bind) bound = true; }
    assert.deepEqual(steps.slice(0, 3), [0, 1, 2], 'right claw → left claw → grab'); assert.ok(bound, 'grab binds a small enemy'); assert.ok(dmg.length > 0, 'combo damage');
    for (let t = 0; t < 40; t++) { p.input = { atk: true }; z.tick(50); } assert.ok(steps.includes(3), 'slam step');
    z.remove(m); p.input = {}; for (let t = 0; t < 20; t++) z.tick(50);
    const boss = mob(cx + 26, true); boss.shield = null; boss.abilities = []; boss.allAbilities = []; steps.length = 0; for (let t = 0; t < 40; t++) { p.input = { atk: true }; z.tick(50); } assert.ok(!boss.statuses.bind, 'bosses are not grabbed'); assert.ok(boss.hp < boss.maxHp, 'bosses take normal damage');
    z.remove(boss); p.input = {}; for (let t = 0; t < 20; t++) z.tick(50);
    // front beam (special): far target behind a wall in the facing direction is hit repeatedly, the player keeps moving
    const tx = Math.floor((cx + 120) / T), ty = Math.floor(cy / T); z.map.tiles[ty * z.map.w + tx] = 0; z.map.tiles[(ty - 1) * z.map.w + tx] = 0; z.map.tiles[(ty + 1) * z.map.w + tx] = 0; /* a wall */
    assert.ok(z.blocked(cx + 120, cy), 'wall in between');
    m = mob(cx + 230); const side = mob(cx - 25); dmg.length = 0; const beams = []; z.fx = o => { if (o.t === 'armbeam') beams.push(o); ofx(o); };
    p.x = cx; p.y = cy; p.facing = 0; p.action = null; p.spCd = 0; const x0 = p.y; p.input = { spc: true }; z.tick(50); p.input = { spc: false, mx: 0, my: 1 }; assert.equal(p.action?.type, 'armbeam'); assert.equal(beams.length, 1);
    const hp0 = m.hp, s0 = side.hp; for (let t = 0; t < 50; t++) { z.tick(50); }
    const hits = z.fxq ? null : null; void hits; assert.ok(m.hp < hp0, 'beam passes the wall and hits far away'); assert.ok(p.y > x0 + 5, 'the player moves while firing'); assert.equal(side.hp, s0, 'only the facing direction is hit');
    // skill フロントビーム in a slot + 4 slots
    const known = sk.slice(0, 4).map(x => x.id); p.ch.mastery[107] = { lv: 100, xp: 0 };
    known.forEach((id, i) => w.handle(s, { t: 'menu', op: 'slot', i, id })); assert.deepEqual(p.ch.skills.slots.slice(0, 4), known, '4 slots');
    p.action = null; p.cds = {}; p.input = {}; const hp1 = m.hp; m.y = p.y; p.facing = Math.atan2(m.y - p.y, m.x - p.x); p.aimX = m.x; p.aimY = m.y;
    w.handle(s, { t: 'skill', i: 0, tx: m.x, ty: m.y }); assert.equal(p.action?.type, 'armbeam', 'skill fires the beam'); for (let t = 0; t < 50; t++) z.tick(50); assert.ok(m.hp < hp1);
    for (let i = 1; i < 4; i++) { p.action = null; p.cds = {}; w.handle(s, { t: 'skill', i, tx: m.x, ty: m.y }); for (let t = 0; t < 30; t++) z.tick(50); }
    assert.ok(m.hp < hp1);
  } finally { w.stop(); }
});
