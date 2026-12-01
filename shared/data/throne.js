// ボスの玉座 (Throne of Bosses): a boss-rush tower, independent from the regular dungeons. One boss per floor, each with
// its own rules (server/game/throne.js RULES[rule]). Progress is per character and saved on the server after every floor.
// To add a floor: append an entry here (floor = previous + 1) and implement RULES[<rule>] on the server; raise maxFloor.
export const THRONE = { id: 'throne', name: 'ボスの玉座', maxFloor: 10, recLv: 40,
  desc: '一階層に一体、戦いのルールそのものが違うボスが待つ連戦の塔。一人でしか挑めず、ボスは挑戦者の強さに合わせて体力が変わる。初見では理不尽に見えても、仕組みを理解すれば必ず攻略できる。' };
export const THRONE_TYPES = { barrage: '弾幕型', gimmick: 'ギミック型', meta: 'メタ型' };
// base: existing boss entry used for stats · hp: HP multiplier · lv: boss level · img/portrait: illustration (client/img/throne)
const I = n => ({ img: `/img/throne/s${n}.png`, portrait: `/img/throne/p${n}.jpg` });
export const THRONE_FLOORS = [
  { floor: 1, rule: 'gearKing', name: '歯車の王', type: 'barrage', base: 'golemKing', sprite: 'golem', lv: 40, hp: 5, ...I(1),
    desc: '玉座から一歩も動かない機械仕掛けの王。戦場を埋め尽くす赤と青の歯車、何本も同時に走る大ビームで攻め立てる。初めて倒すとロボットアームの初期武器が手に入る。', hint: '赤い歯車は避ける。青い歯車は「動かなければ」当たらない。歯車とビームは触れている間ずっと削られる。凌ぎ切ると王は10秒間完全に止まる――攻撃できるのはその時だけ。' },
  { floor: 2, rule: 'clockExec', name: '逆さ時計の処刑人', type: 'gimmick', base: 'timeWarden', sprite: 'golem', lv: 48, hp: 6, ...I(2),
    desc: '時計の針が次の処刑の範囲を告げる。12時は周囲、3時は右、6時は床全体、9時は左。針の一撃が縦に走り、時間停止の間に針が宙に並ぶ。', hint: '針の向きで次の攻撃を予測する。6時は回避の無敵で抜ける。時間停止の後、並んだ針が一斉に動き出す。終盤、時計は逆回りになる。' },
  { floor: 3, rule: 'fakeHero', name: '偽りの英雄', type: 'meta', base: 'knightLord', sprite: 'humanoid', lv: 56, hp: 6.5, ...I(3),
    desc: 'あなたの動きを写し取る影の英雄。少し前のあなたの位置を連続で斬りつけ、分身を呼び、全方位から剣を降らせる。', hint: '同じ行動を繰り返すと読まれる。回復すると次の一撃が呪いを帯びる。剣の輪は一か所だけ隙間がある。' },
  { floor: 4, rule: 'spears', name: '1000本の槍', type: 'barrage', base: 'seraph', sprite: 'angel', lv: 64, hp: 6.5, ...I(4),
    desc: '空を埋め尽くす槍の天使。槍は今の位置ではなく「少し先のあなた」を狙う。放射・渦・一斉発射。', hint: '真っ直ぐ逃げると先読みされる。渦の中心は危険。一斉発射の最後の一本だけは追ってくる。' },
  { floor: 5, rule: 'blackWhite', name: '黒白の審判者', type: 'gimmick', base: 'abyssLord', sprite: 'angel', lv: 72, hp: 7, ...I(5),
    desc: '戦場を黒と白に裁く審判者。黒い裁きは白い床でしか、白い裁きは黒い床でしか避けられない。交互の光柱も走る。', hint: '攻撃の色を見て、反対の色の床へ。床は数秒ごとに反転し、終盤は高速で入れ替わる。' },
  { floor: 6, rule: 'soundEater', name: '音喰らい', type: 'gimmick', base: 'observer', sprite: 'eye', lv: 80, hp: 7, ...I(6),
    desc: '全ての攻撃が拍子に乗る音の怪物。音符弾、音波ビーム、そして音楽の衝撃波。', hint: '♪の間隔で次の拍を数える。無音は大技の予兆。HPが減るほどテンポが速くなる。' },
  { floor: 7, rule: 'divider', name: '分裂する神', type: 'gimmick', base: 'godShard', sprite: 'angel', lv: 88, hp: 6.5, ...I(7),
    desc: '傷つくたびに二体、四体、八体と分かれる神。本物は常に一体だけ。分裂の瞬間、全方位に刃が飛ぶ。', hint: '偽物を攻撃しても本体は減らない。本物の予兆は金色、偽物は紫がかっている。本物は時々入れ替わる。' },
  { floor: 8, rule: 'blankKing', name: '白紙の魔王', type: 'meta', base: 'beneathKing', sprite: 'humanoid', lv: 96, hp: 7, ...I(8),
    desc: '世界を白紙に戻す魔王。白い領域の中ではスキルが使えない。黒い呪いの弾と禁忌の領域。', hint: '白紙の中では通常攻撃だけが通じる。後半は戦場の端が消え、最後に魔王は白紙の中にしか姿を現さない。' },
  { floor: 9, rule: 'mirrorTwins', name: '鏡界の双子', type: 'gimmick', base: 'vampire', sprite: 'humanoid', lv: 104, hp: 4.5, ...I(9),
    desc: '左右の鏡の世界に立つ双子。片方への攻撃はもう片方を癒し、弾幕は左右対称に降り注ぐ。鏡の反射と鏡の世界（ワープ）。', hint: '左右のHPを揃えて削る。鏡の構えの間は攻撃が跳ね返る。片方だけ倒すと3秒後に蘇る――二体をほぼ同時に倒す。' },
  { floor: 10, rule: 'emptyThrone', name: '無人の王座', type: 'meta', base: 'edgeWatcher', sprite: 'eye', lv: 112, hp: 8, ...I(10),
    desc: '主を失った玉座。王座の光弾、虚空の柱、絶対の領域――そしてこれまでの九体の力を呼び出す。', hint: '光弾は円形に広がる。虚空の柱は縦に並んで落ちる。絶対の領域が展開したら、光の隙間へ。HPが3割を切ると二体分の力が重なる。' },
];
