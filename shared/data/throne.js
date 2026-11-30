// ボスの玉座 (Throne of Bosses): a boss-rush tower, independent from the regular dungeons. One boss per floor, each with
// its own rules (server/game/throne.js RULES[rule]). Progress is per character and saved on the server after every floor.
// To add a floor: append an entry here (floor = previous + 1) and implement RULES[<rule>] on the server; raise maxFloor.
export const THRONE = { id: 'throne', name: 'ボスの玉座', maxFloor: 10, recLv: 40,
  desc: '一階層に一体、戦いのルールそのものが違うボスが待つ連戦の塔。初見では理不尽に見えても、仕組みを理解すれば必ず攻略できる。' };
export const THRONE_TYPES = { barrage: '弾幕型', gimmick: 'ギミック型', meta: 'メタ型' };
// base: existing boss entry used for stats · hp: HP multiplier · lv: boss level · img/portrait: illustration (client/img/throne)
const I = n => ({ img: `/img/throne/s${n}.png`, portrait: `/img/throne/p${n}.jpg` });
export const THRONE_FLOORS = [
  { floor: 1, rule: 'gearKing', name: '歯車の王', type: 'barrage', base: 'golemKing', sprite: 'golem', lv: 40, hp: 0.35, ...I(1),
    desc: '玉座から一歩も動かない機械仕掛けの王。赤い歯車・青い歯車・雷の光線で攻め立てる。', hint: '赤い歯車は避ける。青い歯車は「動かなければ」当たらない。攻撃を凌ぎ切ると王は10秒間完全に止まる――攻撃できるのはその時だけ。' },
  { floor: 2, rule: 'puppetKing', name: '傀儡王', type: 'gimmick', base: 'vampire', sprite: 'humanoid', lv: 48, hp: 0.4, ...I(2),
    desc: '無数の糸で戦場を操る王。糸に絡まると操作が反転し、あなたと点対称の位置に立つ人形が爆ぜる。', hint: '糸の予兆線から外れる。絡まったら回避で糸を断ち切れる。人形はあなたの真反対に立つ――中央に寄ると人形も近づく。' },
  { floor: 3, rule: 'eyeWatcher', name: '千眼の観測者', type: 'meta', base: 'observer', sprite: 'eye', lv: 56, hp: 0.45, ...I(3),
    desc: '戦場を囲む眼が開き、あなたの「少し先」を視線で焼く。同じ攻撃を続けると見切られて当たらなくなる。', hint: '開いた眼から伸びる線を見て横へずれる。通常攻撃とスキルを織り交ぜる。終盤は全ての眼が同時に開く。' },
  { floor: 4, rule: 'mirrorKnight', name: '反逆の鏡騎士', type: 'gimmick', base: 'knightLord', sprite: 'humanoid', lv: 64, hp: 0.45, ...I(4),
    desc: '鏡写しの二連撃を放つ騎士。「鏡の構え」の間に与えた攻撃はそのまま跳ね返される。', hint: '斬撃は左右反転した位置にも落ちる。構え（光の輪）の間は手を止める。後半は鏡の向こうへ位置を入れ替えられる。' },
  { floor: 5, rule: 'hourglassExec', name: '砂時計の処刑人', type: 'gimmick', base: 'timeWarden', sprite: 'golem', lv: 72, hp: 0.5, ...I(5),
    desc: '時計の針が処刑の向きを告げ、時を巻き戻してあなたを過去の位置へ連れ戻す。砂が落ち切ると処刑が下る。', hint: '針: 12時は周囲・3時は右・6時は全体・9時は左。巻き戻し先には刃が落ちる。砂時計が回ったら20秒で十分に削れば処刑は止まる。' },
  { floor: 6, rule: 'perpetual', name: '永久機関', type: 'barrage', base: 'godShard', sprite: 'golem', lv: 80, hp: 0.5, ...I(6),
    desc: '炎の炉心で回り続ける機関。炉心が燃えている間は攻撃を吸収して回復し、排熱の間だけ装甲が開く。', hint: '燃焼中は攻撃せず、転がる車輪と火炎を避ける。排熱（蒸気）の間は被ダメージ1.5倍――ここで一気に削る。' },
  { floor: 7, rule: 'alchemist', name: '禁忌の調合師', type: 'meta', base: 'abyssLord', sprite: 'demon', lv: 88, hp: 0.45, ...I(7),
    desc: '毒と呪いの薬を撒き散らす調合師。飲んだ薬で効く攻撃が変わる。', hint: '赤の薬は通常攻撃だけ、青の薬はスキルだけが通る。毒の沼（緑）と呪いの沼（紫）に長居しない。' },
  { floor: 8, rule: 'shadowEater', name: '影喰らい', type: 'gimmick', base: 'beneathKing', sprite: 'humanoid', lv: 96, hp: 0.5, ...I(8),
    desc: '光を喰らう影の怪物。闇の中では体力を奪われ、攻撃も影に吸われて届かない。', hint: '光の輪の中に立って戦う。光は移動し、後半は小さくなる。画面端から伸びる鎖に注意。' },
  { floor: 9, rule: 'editor', name: '禁書の編集者', type: 'meta', base: 'edgeWatcher', sprite: 'eye', lv: 104, hp: 0.5, ...I(9),
    desc: '戦いの規則そのものを書き換える編集者。12秒ごとに新しい「条文」が戦場を支配する。', hint: '条文を読んで戦い方を変える（操作反転・スキル禁止・通常攻撃で回復・被ダメージ増…）。白紙のページの中ではスキルが使えない。' },
  { floor: 10, rule: 'emptyThrone', name: '無人の王座', type: 'meta', base: 'seraph', sprite: 'angel', lv: 112, hp: 0.6, ...I(10),
    desc: '主を失った玉座。これまでの九体の力を順に呼び出し、最後には二つを同時に振るう。', hint: '今までの攻略を思い出す。呼び出された力の名前が表示される。HPが3割を切ると二体分の規則が重なる。' },
];
