// 人間専用キャラクタークリエイト: every item has valid choices and defaults, the server keeps only valid values, colours are
// a palette index or #rrggbb, the in-game sprite fields are derived, and appearance never changes stats.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = '/tmp/claude-0/abyss-appearance-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
const { TABS, ITEMS, PALETTES, defaultLook, sanitizeLook } = await import('../shared/data/appearance.js');
const { World } = await import('../server/game/world.js');
const { store } = await import('../server/store.js');
await store.init();

test('appearance data, validation and character creation', () => {
  assert.deepEqual(TABS.map(t => t.name), ['基本', '髪', '目', '肌', '顔', '身体', '特徴', '装飾']);
  const keys = new Set(); for (const it of ITEMS) { assert.ok(!keys.has(it.k), 'unique ' + it.k); keys.add(it.k); if (it.pal) assert.ok(PALETTES[it.pal].length > 0); else assert.ok(it.opts.length >= 2, it.k); }
  assert.equal(PALETTES.hair.length, 25); assert.equal(PALETTES.eye.length, 20); assert.equal(PALETTES.skin.length, 15);
  assert.equal(ITEMS.find(i => i.k === 'hairStyle').opts.length, 26); assert.equal(ITEMS.find(i => i.k === 'bangs').opts.length, 14); assert.equal(ITEMS.find(i => i.k === 'expr').opts.length, 13);
  for (const side of ['eyeColorR', 'hairColR', 'browShapeR', 'earDecoR', 'accEyeR']) assert.ok(keys.has(side), 'left/right: ' + side);
  const D = defaultLook(); const s = sanitizeLook({ ...D, hairCol: '#A0B0C0', eyeColor: 999, gender: 1, hairStyle: -1, evil: '<script>', skinColor: 'red', expr: 1.5 });
  assert.equal(s.hairCol, '#a0b0c0'); assert.equal(s.eyeColor, D.eyeColor); assert.equal(s.gender, 1); assert.equal(s.hairStyle, D.hairStyle); assert.equal(s.skinColor, D.skinColor); assert.equal(s.expr, D.expr); assert.ok(!('evil' in s));
  assert.equal(s.hairC, '#a0b0c0'); assert.match(s.skinC, /^#[0-9a-f]{6}$/); assert.ok([0, 1, 2].includes(s.body)); assert.equal(s.v, 2);
  const w = new World(); w.stop();
  try {
    const mk = (u, look) => { const out = []; const ws = { readyState: 1, bufferedAmount: 0, send: x => out.push(JSON.parse(x)), close() {} }; const ss = w.attach(ws, store.register(u, 'pass1234').account);
      w.handle(ss, { t: 'create', name: u, wt: 1, look }); w.handle(ss, { t: 'play', id: [...out].reverse().find(m => m.t === 'chars').list[0].id }); return ss; };
    const plain = mk('lookA', D), fancy = mk('lookB', { ...D, gender: 2, age: 5, build: 7, height: 6, beard: 5, scar: 3, accEye: 4, eyeLR: 1, eyeColorR: 15, hairLR: 1, hairColR: '#ff00ff' });
    assert.equal(fancy.ch.look.beard, 5); assert.equal(fancy.ch.look.hairColR, '#ff00ff'); assert.equal(fancy.ch.look.eyeColorR, 15);
    for (const k of ['atk', 'matk', 'def', 'maxHp', 'maxSp', 'crit', 'aspd', 'move']) assert.equal(fancy.actor.stats[k], plain.actor.stats[k], `appearance does not change ${k}`);
    const saved = store.loadChar(fancy.ch.id); assert.equal(saved.look.scar, 3, 'saved with the character');
    const old = mk('lookC', { body: 2, skin: 3, hair: 4, hairColor: 5, outfit: 6 }); assert.ok(old.ch.look.v === 2, 'an old client look is replaced by a valid default look');
  } finally { w.stop(); }
});
