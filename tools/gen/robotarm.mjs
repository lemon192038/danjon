// ロボットアーム skills: each of the 100 names gets an effect that matches it (beam / artillery / melee / control / support /
// finisher). Built on the generic skill (id, cost, mastery requirement), only the effect, kind and timings are set here.
import { RA_BEAM } from '../../shared/data/robotarm.js';
const r2 = v => Math.round(v * 100) / 100;
const beam = (l, w, m, o = {}) => ({ t: 'hit', shape: { s: 'beam', l, w, ...(o.rot ? { rot: o.rot } : {}) }, m: r2(m), ...o.x });
const proj = (sh, m, o = {}) => ({ t: 'hit', shape: { s: 'proj', spd: 9, rng: 240, sz: 5, ...sh }, m: r2(m), ...o });
const melee = (sh, m, o = {}) => ({ t: 'hit', shape: sh, m: r2(m), ...o });
export function robotArmSkill(sk, name, i) {
  const has = re => re.test(name); const tier = Math.floor(i / 20); const b = (1.5 + i * 0.032) * (i >= 85 ? 1.6 : 1);
  const el = has(/プラズマ|フォトン|エネルギー|レイ|ビーム|レーザー|マグネ/) ? 'thunder' : has(/バーニング|ミサイル|ロケット|グレネード|シェル|メテオ|バースト|キャノン|ファイア/) ? 'fire' : has(/グラビティ|ディメンション|ゼロ|オメガ|テレキネシス|フォース|アブソリュート/) ? 'void' : null;
  let eff, kind, cd = 6000 + tier * 900, cast = 0;
  if (i === 0) return Object.assign(sk, { kind: 'beam', el: null, eff: [{ t: 'armbeam', charge: RA_BEAM.charge, dur: RA_BEAM.dur, l: RA_BEAM.l, w: RA_BEAM.w, m: 0.36 }], cd: 9000, cast: 0 });
  if (i < 20) { kind = 'beam'; const l = 220 + i * 6, w = 12 + Math.floor(i / 3) * 2;
    if (has(/ツイン/)) eff = [beam(l, w, b * 0.8, { rot: -6 }), beam(l, w, b * 0.8, { rot: 6 })];
    else if (has(/スイープ|アーク/)) eff = [-40, -20, 0, 20, 40].map((rot, k) => ({ ...beam(l, w, b * 0.4, { rot }), delay: k * 90 }));
    else if (has(/クロス/)) eff = [beam(l * 0.7, w, b * 0.8, { rot: 45 }), beam(l * 0.7, w, b * 0.8, { rot: -45 })];
    else if (has(/シャワー|ストーム|メテオ/)) eff = [{ t: 'barrage', n: 8 + tier * 2, r: 24, spread: 90, delay: 400, interval: 90, m: r2(b * 0.4), el: el || 'thunder' }];
    else if (has(/バースト/)) eff = [melee({ s: 'circle', r: 70 }, b * 1.2, { kb: 60, st: 4 })];
    else if (has(/チャージ|メガ|ギガント|デストラクション|アルティメット|フォトン/)) { eff = [beam(l * 1.15, w + 10, b * 1.8, { x: { st: 4, pen: 0.3 } })]; cast = 350; }
    else eff = [{ ...beam(l, w, b * 0.55), h: 3, interval: 120 }];
  } else if (i < 35) { kind = 'proj';
    if (has(/ホーミング/)) eff = [proj({ n: 4, sp: 22, hom: 0.1, aoe: 26 }, b * 0.5)];
    else if (has(/ランチャー|マルチ/)) eff = [proj({ n: 3, sp: 14, aoe: 30 }, b * 0.7)];
    else if (has(/ガトリング/)) eff = [{ ...proj({ sz: 3, spd: 13 }, b * 0.22), h: 10, interval: 60 }];
    else if (has(/スプレッド/)) eff = [proj({ n: 7, sp: 11, sz: 4 }, b * 0.45)];
    else if (has(/ロケットパンチ/)) eff = [proj({ sz: 9, spd: 11, pierce: 3, kb: 80 }, b * 1.5, { st: 5 })];
    else if (has(/メテオ/)) { kind = 'barrage'; eff = [{ t: 'barrage', n: 8, r: 30, spread: 100, delay: 500, interval: 110, m: r2(b * 0.5), el: 'fire' }]; }
    else if (has(/フル|デュアル/)) eff = [proj({ n: 5, sp: 18, aoe: 28 }, b * 0.55), { ...proj({ n: 2, sp: 6, sz: 7 }, b * 0.7), delay: 200 }];
    else eff = [proj({ sz: 7, spd: 8, aoe: 40 + tier * 6 }, b * 1.3, { st: 3 })];
    cd = 5000 + tier * 900;
  } else if (i < 50) { kind = 'melee';
    if (has(/ドリル/)) eff = [{ ...melee({ s: 'thrust', l: 70, w: 16 }, b * 0.45, { pen: 0.4 }), h: 5, interval: 80 }];
    else if (has(/スピン/)) { kind = 'spin'; eff = [{ ...melee({ s: 'circle', r: 54 }, b * 0.4), h: 5, interval: 110 }]; }
    else if (has(/パイル|スラスト/)) eff = [melee({ s: 'thrust', l: 80, w: 14 }, b * 1.6, { pen: 0.5, st: 5, lg: 20 })];
    else if (has(/スラッシュ|リッパー/)) eff = [{ ...melee({ s: 'arc', r: 46, a: 160 }, b * 0.75, { status: ['bleed', 0.4, 3000] }), h: 2, interval: 120 }];
    else if (has(/グリップ|バイス|クロー/)) eff = [melee({ s: 'circle', r: 42 }, b * 1.2, { pull: 30, status: ['bind', 0.8, 1500] })];
    else if (has(/プレス|スマッシュ|インパクト|クラッシュ|ナックル/)) eff = [melee({ s: 'slam', d: 30, r: 50 + tier * 6 }, b * 1.6, { st: 6, kb: 70, status: ['stun', 0.35, 1200] })];
    else eff = [{ ...melee({ s: 'arc', r: 46, a: 160 }, b * 0.75, { status: ['bleed', 0.4, 3000] }), h: 2, interval: 120 }];
  } else if (i < 65) { kind = 'control';
    if (has(/フィールド/)) eff = [{ t: 'zone', at: 'target', r: 80, dur: 4000, tick: 400, m: r2(b * 0.2), pull: 2, status: ['slow', 0.6, 1500], el: 'thunder' }];
    else if (has(/フック|アンカー|チェイン|ワイヤー|スネア/)) eff = [melee({ s: 'chain', l: 160, w: 12, pull: 1 }, b * 0.9, { pull: 60, status: ['bind', 0.7, 1800] })];
    else if (has(/ディメンション|グラビティ|テレキネシス|フォース|マグネット/)) eff = [{ t: 'zone', at: 'target', r: 70, dur: 1600, tick: 200, pull: 3, m: 0.05, el: el || 'void' }, { t: 'barrage', n: 1, r: 70, spread: 0, delay: 1500, m: r2(b * 1.3), status: ['bind', 0.8, 1500], el: el || 'void' }];
    else if (has(/パペット/)) eff = [melee({ s: 'circle', r: 90 }, b * 0.6, { status: ['fear', 0.6, 2500], pull: 20 })];
    else eff = [melee({ s: 'circle', r: 60 }, b * 0.8, { status: ['bind', 0.8, 2200], st: 4 })]; /* hold / lock / suppression */
    cd = 9000 + tier * 1000;
  } else if (i < 80) { kind = 'support'; cd = 15000 + tier * 1500;
    if (has(/リペアフィールド/)) eff = [{ t: 'zone', at: 'self', r: 80, dur: 8000, tick: 1000, heal: 0.04, ally: 1, el: 'holy' }];
    else if (has(/リペア/)) eff = has(/オート/) ? [{ t: 'buff', mods: { regen: 0.02 }, dur: 15000 }] : [{ t: 'heal', amt: 0.25, r: 0 }];
    else if (has(/カウンター|リフレクト/)) { kind = 'counter'; eff = [{ t: 'counter', win: 900, m: r2(b * 2), shape: { s: 'circle', r: 56 }, reflect: has(/リフレクト/) ? 1 : 0 }]; cd = 7000; }
    else if (has(/リミット|オーバードライブ/)) eff = [{ t: 'buff', mods: { atk: 0.25, aspd: 0.3, cdr: 0.2 }, dur: 10000 }];
    else if (has(/ブーストステップ/)) { kind = 'dash'; eff = [{ t: 'dash', d: 130, inv: 300, hit: null, m: 0 }, { t: 'buff', mods: { move: 0.3 }, dur: 3000 }]; cd = 4000; }
    else if (has(/マルチデプロイ/)) eff = [{ t: 'summon', kind: 'turret', n: 2, dur: 12000, m: r2(b * 0.3), el: 'thunder' }];
    else if (has(/吸収/)) eff = [{ t: 'shield', amt: 0.2, dur: 5000 }, { t: 'buff', mods: { ls: 0.15 }, dur: 8000 }];
    else if (has(/アーマー/)) eff = [{ t: 'buff', mods: { dr: 0.3, kbImmune: 1 }, dur: 8000 }];
    else eff = [{ t: 'shield', amt: r2(0.15 + tier * 0.03), dur: 5000 }, { t: 'buff', mods: { dr: 0.2, kbImmune: 1 }, dur: 5000 }]; /* guards, shields, barriers */
  } else { kind = 'ult'; cd = 24000 + (i - 80) * 600; cast = 300;
    const L = 320, ring = n => Array.from({ length: n }, (_, k) => beam(L * 0.8, 16, b * 0.5, { rot: Math.round(k * 360 / n) }));
    if (has(/クロスファイア/)) eff = [beam(L, 18, b * 0.9, { rot: -10 }), beam(L, 18, b * 0.9, { rot: 10 }), { ...proj({ n: 4, sp: 16, aoe: 30 }, b * 0.5), delay: 200 }];
    else if (has(/アポカリプスレイ|オメガキャノン|ラグナロク/)) eff = [{ t: 'armbeam', charge: 600, dur: 2400, l: 360, w: 40, m: r2(b * 0.22) }];
    else if (has(/アームズレイン|アルマゲドン|ワールドブレイカー/)) eff = [{ t: 'barrage', n: 16, r: 36, spread: 150, delay: 600, interval: 90, m: r2(b * 0.5), el: 'fire' }];
    else if (has(/ゼロディメンション|アブソリュートゼロ/)) eff = [{ t: 'zone', at: 'target', r: 90, dur: 1500, tick: 200, pull: 3.5, m: 0.05, el: 'void' }, { t: 'barrage', n: 1, r: 100, spread: 0, delay: 1500, m: r2(b * 2), status: ['freeze', 0.6, 2000], el: has(/アブソリュート/) ? 'ice' : 'void' }];
    else if (has(/デウスエクスマキナ|メカニカル|ドミネ/)) eff = [...ring(8), { t: 'barrage', n: 10, r: 30, spread: 130, delay: 500, interval: 80, m: r2(b * 0.4), el: 'void' }];
    else if (has(/ギガント|オーバーアーム|フルアームズ|セカンドフレーム/)) eff = [melee({ s: 'slam', d: 40, r: 80 }, b * 2.2, { st: 8, kb: 90 }), { ...melee({ s: 'circle', r: 110 }, b * 0.8), delay: 300 }];
    else eff = [...ring(6), { ...melee({ s: 'circle', r: 90 }, b * 1.2, { st: 6 }), delay: 400 }];
    if (i >= 85) sk.ult = 1;
  }
  for (const e of eff) if (el && !e.el && (e.t === 'hit' || e.t === 'barrage')) e.el = el;
  return Object.assign(sk, { kind, eff, el: el || sk.el, cd: Math.round(cd), cast });
}
