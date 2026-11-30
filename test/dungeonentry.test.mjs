// Dungeon entry from the gate panel: every start floor offered by the panel enters the dungeon, and a refused
// request always answers with a reason (never a silent no-op, which looks like a dead button on the client).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-dungeonentry-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { DATA } = await import('../server/data.js');
const { DIFFICULTIES } = await import('../shared/constants.js');
await store.init();

test('dungeon entry: offered start floors enter, refusals always explain', async () => {
  const w = new World();
  try {
    const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} };
    const r = store.register('dungeonentry', 'pass1234'); const s = w.attach(ws, r.account); w.handle(s, { t: 'create', name: '入場確認', wt: 1 });
    w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id });
    s.ch.level = 200; s.actor.refreshStats();
    const enter = (id, diff, floor) => { out.length = 0; w.handle(s, { t: 'menu', op: 'dungeon', id, diff, floor }); const z = s.actor.zone; const res = { kind: z.kind, floor: z.floor, zone: out.find(m => m.t === 'zone'), err: out.find(m => m.t === 'err') }; if (z.kind === 'dungeon') w.leaveDungeon(s); return res; };

    // the panel offers 1F, and 11F/21F/... once the previous ten floors are cleared (client/js/ui.js p_dungeon)
    s.ch.progress.clears.d01 = { EASY: 19, NORMAL: 10 };
    for (const [diff, floors] of [['EASY', [1, 11]], ['NORMAL', [1, 11]]]) for (const f of floors) {
      const res = enter('d01', diff, f); assert.equal(res.kind, 'dungeon', `d01 ${diff} ${f}F entered`); assert.equal(res.floor, f); assert.ok(res.zone && res.zone.kind === 'dungeon', 'client gets the dungeon zone');
      // entering the same start floor again (instance reused) still works
      assert.equal(enter('d01', diff, f).kind, 'dungeon', `d01 ${diff} ${f}F re-entered`);
    }
    for (const d of DATA.dungeonList) for (const diff of DIFFICULTIES.map(x => x.id)) { const res = enter(d.id, diff, 1); assert.ok(res.kind === 'dungeon' || res.err, `${d.id} ${diff}: entered or explained`); }

    // refusals: unknown dungeon / difficulty answer with a reason instead of doing nothing
    for (const [id, diff] of [['nope', 'NORMAL'], ['d01', 'NOPE'], [undefined, 'NORMAL']]) { const res = enter(id, diff, 1); assert.notEqual(res.kind, 'dungeon'); assert.ok(res.err?.v, `explained: ${id}/${diff}`); }
    // a floor beyond the cleared range falls back to 1F (unchanged behaviour)
    assert.equal(enter('d01', 'NORMAL', 31).floor, 1);
  } finally { w.stop(); }
});
