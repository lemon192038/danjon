// ボスの玉座 (Throne of Bosses): a boss-rush tower, independent from the regular dungeons. One boss per floor, each with
// its own rules (server/game/throne.js RULES[rule]). Progress is per character and saved on the server after every floor.
// To add a floor: append an entry here (floor = previous + 1) and implement RULES[<rule>] on the server; raise maxFloor.
export const THRONE = { id: 'throne', name: 'ボスの玉座', maxFloor: 10, recLv: 40,
  desc: '一階層に一体、戦いのルールそのものが違うボスが待つ連戦の塔。初見では理不尽に見えても、仕組みを理解すれば必ず攻略できる。' };
export const THRONE_TYPES = { barrage: '弾幕型', gimmick: 'ギミック型', meta: 'メタ型' };
// base: existing boss entry used for stats/sprite · hp: HP multiplier · lv: boss level (difficulty rises with the floor)
export const THRONE_FLOORS = [
  { floor: 1, rule: 'gearKing', name: '歯車の王', type: 'barrage', base: 'golemKing', sprite: 'golem', lv: 40, hp: 0.35,
    desc: '玉座から一歩も動かない機械仕掛けの王。赤い歯車・青い歯車・巨大な光線で攻め立てる。', hint: '赤い歯車は避ける。青い歯車は「動かなければ」当たらない。攻撃を凌ぎ切ると王は10秒間完全に止まる――攻撃できるのはその時だけ。' },
  { floor: 2, rule: 'clockExec', name: '逆さ時計の処刑人', type: 'gimmick', base: 'timeWarden', sprite: 'golem', lv: 48, hp: 0.4,
    desc: '時計の針が次の処刑の範囲を告げる。12時は周囲、3時は右、6時は床全体、9時は左。', hint: '針の向きで次の攻撃を予測する。6時は回避の無敵で抜ける。終盤、時計は逆回りになる。' },
  { floor: 3, rule: 'fakeHero', name: '偽りの英雄', type: 'meta', base: 'knightLord', sprite: 'humanoid', lv: 56, hp: 0.45,
    desc: 'あなたの動きを写し取る影の英雄。少し前のあなたの位置を正確に斬りつける。', hint: '同じ行動を繰り返すと読まれる。回復すると次の一撃が呪いを帯びる。立ち止まらず、行動を変え続ける。' },
  { floor: 4, rule: 'spears', name: '千本槍', type: 'barrage', base: 'seraph', sprite: 'angel', lv: 64, hp: 0.45,
    desc: '空を埋め尽くす槍の天使。槍は今の位置ではなく「少し先のあなた」を狙う。', hint: '真っ直ぐ逃げると先読みされる。円・直線・螺旋の流れを読み、最後の一本だけは追ってくる。' },
  { floor: 5, rule: 'blackWhite', name: '黒白の審判者', type: 'gimmick', base: 'abyssLord', sprite: 'demon', lv: 72, hp: 0.5,
    desc: '戦場を黒と白に裁く審判者。黒い裁きは白い床でしか、白い裁きは黒い床でしか避けられない。', hint: '攻撃の色を見て、反対の色の床へ。床は数秒ごとに反転し、終盤は高速で入れ替わる。' },
  { floor: 6, rule: 'soundEater', name: '音喰らい', type: 'gimmick', base: 'observer', sprite: 'eye', lv: 80, hp: 0.5,
    desc: '全ての攻撃が拍子に乗る音の怪物。低音は輪、高音は縦の光線、太鼓は床全体を打つ。', hint: '♪の間隔で次の拍を数える。無音は大技の予兆。HPが減るほどテンポが速くなる。' },
  { floor: 7, rule: 'divider', name: '分裂する神 ディバイド', type: 'gimmick', base: 'godShard', sprite: 'angel', lv: 88, hp: 0.45,
    desc: '傷つくたびに二体、四体、八体と分かれる神。本物は常に一体だけ。', hint: '偽物を攻撃しても本体は減らない。本物の予兆は金色、偽物は紫がかっている。本物は時々入れ替わる。' },
  { floor: 8, rule: 'blankKing', name: '白紙の魔王', type: 'meta', base: 'beneathKing', sprite: 'humanoid', lv: 96, hp: 0.5,
    desc: '世界を白紙に戻す魔王。白い領域の中ではスキルが使えない。', hint: '白紙の中では通常攻撃だけが通じる。後半は戦場の端が消え、最後に魔王は白紙の中にしか姿を現さない。' },
  { floor: 9, rule: 'mirrorTwins', name: '鏡界の双子', type: 'gimmick', base: 'vampire', sprite: 'humanoid', lv: 104, hp: 0.3,
    desc: '左右の鏡の世界に立つ双子。片方への攻撃はもう片方を癒し、攻撃は左右反転して降り注ぐ。', hint: '左右のHPを揃えて削る。片方だけ倒すと3秒後に蘇る――二体をほぼ同時に倒す。' },
  { floor: 10, rule: 'zero', name: '最終観測者 ZERO', type: 'meta', base: 'edgeWatcher', sprite: 'eye', lv: 112, hp: 0.55,
    desc: 'あなたの攻撃を観測し続ける存在。同じ攻撃を続けると全て見切られる。', hint: '攻撃の種類・タイミング・順番を変え続ける。安全地帯は狭まり、最後は攻撃を待つだけの存在になる――その攻撃を利用した反撃に注意。' },
];
