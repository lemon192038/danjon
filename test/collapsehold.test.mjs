// Time collapse: enemies' (and duel opponents') attacks already in motion keep their pose but deal no damage
// while time is stopped; their pending hits, damage areas and the attack itself resume and land only afterwards.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-collapsehold-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { makeMonster } = await import('../server/game/monsters.js');
const { dealDamage } = await import('../server/game/combat.js');
await store.init();

function player(w, name) { const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} }; const r = store.register(name, 'pass1234'); const s = w.attach(ws, r.account);
  w.handle(s, { t: 'create', name: name + '名', wt: 1 }); w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); return s; }
const ticks = (z, n) => { for (let i = 0; i < n; i++) z.tick(50); };

test('time collapse holds enemy attacks: motion kept, no damage until time resumes', () => {
  const w = new World();
  try {
    const s = player(w, 'holder'); const z = w.zones.get('field_greatwood'); w.enterZone(s, z); const a = s.actor;
    for (const x of [...z.actors.values()]) if (x.kind === 'monster') z.remove(x);
    a.x = 400; a.y = 300; a.maxHp = a.hp = 1e7; a.stats.dr = 0; a.invulnUntil = 0; a.dodgeCd = 1e15;
    const m = makeMonster('golem', 30, 'NORMAL'); m.x = 430; m.y = 300; m.maxHp = m.hp = 1e9; z.add(m);
    // an attack in motion: wind-up pose + a hit scheduled by the monster for 300 ms later (as monster casts do)
    m.action = { type: 'cast', until: z.now + 450, lockMove: true }; z.curActor = m; let landed = 0; z.schedule(z.now + 300, () => { landed++; dealDamage(z, m, a, { m: 3 }, z.now); }); z.curActor = null;
    // and a damage area the monster left on the ground
    z.addArea({ owner: m, x: a.x, y: a.y, r: 40, until: z.now + 1500, tick: 200, next: z.now + 200, orbit: true, opt: { m: 1 }, e: {} });
    m.stats.atk = 0; // its own AI must not start new attacks during the check (only the pending ones are under test)
    z.collapseUntil = z.now + 3000; z.collapseTeam = a.team; const hp0 = a.hp, until0 = m.action.until;
    ticks(z, 50); // 2.5 s inside the collapse
    assert.equal(a.hp, hp0, 'no damage from the enemy while its time is stopped');
    assert.equal(landed, 0, 'its scheduled hit waits');
    assert.ok(m.action && m.action.type === 'cast', 'the attack motion is kept (not cancelled)');
    assert.equal(dealDamage(z, m, a, { m: 5 }, z.now), 0, 'a stopped attacker deals nothing');
    assert.ok(z.areas.some(r => r.owner === m), 'its damage area is kept for later');
    ticks(z, 12); // collapse over (3 s) + 100 ms
    assert.ok(m.action && m.action.until > until0, 'the attack resumes with its remaining time');
    ticks(z, 10);
    assert.equal(landed, 1, 'the held hit lands after the collapse'); assert.ok(a.hp < hp0, 'damage arrives only after time resumes');
    const hp1 = a.hp; ticks(z, 30); assert.ok(a.hp < hp1, 'the damage area works again afterwards');
  } finally { w.stop(); }
});

test('duel: the opponent\'s attack is held during the collapse and lands afterwards', () => {
  const w = new World();
  try {
    const A = player(w, 'dueler1'), B = player(w, 'dueler2'); const z = w.zones.get('field_greatwood'); w.enterZone(A, z); w.enterZone(B, z);
    for (const x of [...z.actors.values()]) if (x.kind === 'monster') z.remove(x);
    const a = A.actor, b = B.actor; z.pvp = { id: 'test' }; a.team = 'pvpA_t'; b.team = 'pvpB_t'; a.x = 400; a.y = 300; b.x = 418; b.y = 300; b.facing = Math.PI; b.aimX = a.x; b.aimY = a.y;
    a.maxHp = a.hp = 1e6; a.invulnUntil = 0; a.dodgeCd = 1e15; a.stats.dr = 0;
    b.input = { atk: true }; ticks(z, 1); b.input = {}; assert.ok(b.action?.type === 'attack', 'opponent mid-swing');
    const hit0 = b.action.hitAt; z.collapseUntil = z.now + 2000; z.collapseTeam = a.team; const hp0 = a.hp;
    ticks(z, 30); assert.equal(a.hp, hp0, 'no damage from the stopped opponent'); assert.ok(b.action?.type === 'attack', 'its swing is kept');
    ticks(z, 20); assert.ok(b.action == null || b.action.hitAt > hit0, 'the swing resumed later'); assert.ok(a.hp < hp0, 'its hit lands after the collapse');
  } finally { w.stop(); }
});
