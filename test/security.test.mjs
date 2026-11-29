// Purchases by client-supplied names must only match real catalogue entries (not Object.prototype members such as
// "constructor"), money can never become NaN that way, and a character with non-finite money is never saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-security-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
const { FURNITURE } = await import('../server/game/econ.js');
const { ITEM_PRICES } = await import('../server/game/progress.js');
const { GOODS } = await import('../shared/data/cities.js');
await store.init();

const PROTO = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'];
const wealth = ch => ({ gold: ch.gold, items: JSON.stringify(ch.inventory), furniture: JSON.stringify(ch.furniture || {}), cargo: JSON.stringify(ch.cargo || {}) });

test('purchases: prototype names are rejected, normal purchases unchanged, bad money is never saved', async () => {
  const w = new World();
  try {
    const join = (user, name) => { const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} };
      const r = store.register(user, 'pass1234'); const s = w.attach(ws, r.account); w.handle(s, { t: 'create', name, wt: 1 });
      w.handle(s, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); return s; };
    const s = join('secbuyer', '検証者'), other = join('secother', '別人'); const ch = s.ch; ch.gold = 100000;
    const menu = m => w.handle(s, { t: 'menu', ...m });

    // ── prototype member names: nothing is bought, money stays a finite, unchanged number
    for (const k of PROTO) {
      const before = wealth(ch);
      menu({ op: 'buyFurn', k });
      menu({ op: 'buy', kind: 'item', ref: k, n: 3 });
      w.econ.trade(s, k, 5, false); w.econ.trade(s, k, 5, true);
      assert.ok(Number.isFinite(ch.gold), `gold stays finite (${k})`);
      assert.deepEqual(wealth(ch), before, `no gold spent and nothing added (${k})`);
      assert.ok(!ch.inventory.some(i => PROTO.includes(i.ref)), `no "${k}" item`);
    }

    // ── normal purchases work exactly as before
    const fk = Object.keys(FURNITURE)[0]; let g = ch.gold;
    menu({ op: 'buyFurn', k: fk }); assert.equal(ch.gold, g - FURNITURE[fk].price); assert.equal(ch.furniture[fk], 1);
    g = ch.gold; const hpBefore = ch.inventory.find(i => i.ref === 'hp')?.n || 0;
    menu({ op: 'buy', kind: 'item', ref: 'hp', n: 3 }); assert.equal(ch.gold, g - ITEM_PRICES.hp * 3); assert.equal(ch.inventory.find(i => i.ref === 'hp').n, hpBefore + 3);
    if (s.actor.zone.cityId) { const good = Object.keys(GOODS)[0]; g = ch.gold; w.econ.trade(s, good, 2, false); assert.equal(ch.cargo[good], 2); assert.ok(ch.gold < g && Number.isFinite(ch.gold), 'trade goods bought'); }
    g = ch.gold; menu({ op: 'buyFurn', k: fk }); assert.equal(ch.furniture[fk], 2); menu({ op: 'buy', kind: 'item', ref: 'hp', n: 1 }); assert.equal(ch.gold, g - FURNITURE[fk].price - ITEM_PRICES.hp);

    // ── a character whose money is not a finite number is not saved; the last good save stays; no automatic repair
    w.save(s); const good = store.loadChar(ch.id).gold; assert.equal(good, ch.gold);
    for (const bad of [NaN, Infinity, undefined, null, '5000']) {
      ch.gold = bad; assert.equal(store.saveChar(ch), false, `refused gold=${bad}`); w.save(s);
      assert.equal(store.loadChar(ch.id).gold, good, 'last good save kept'); assert.equal(ch.gold, bad, 'not changed to 0 or anything else');
    }
    ch.gold = good; ch.bank = { bal: NaN, day: 0 }; assert.equal(store.saveChar(ch), false, 'bank balance checked too'); ch.bank = { bal: 10, day: 0 };
    // other characters keep saving normally, and the refused one saves again once its money is valid
    other.ch.gold = 777; assert.equal(store.saveChar(other.ch), true); assert.equal(store.loadChar(other.ch.id).gold, 777);
    ch.gold = good + 1; assert.equal(store.saveChar(ch), true); assert.equal(store.loadChar(ch.id).gold, good + 1);
  } finally { w.stop(); }
});
