// 人間専用キャラクタークリエイト: every appearance item, its choices and colour presets. Used by the creation screen
// (client/js/charcreate.js), the portrait renderer (client/js/portrait.js), the in-game sprite (client/js/sprites.js) and the
// server, which validates a look with sanitizeLook before saving. Appearance never changes any stat.
const C = (name, hex) => ({ name, hex });
export const HAIR_COLORS = [C('漆黒', '#0c0a10'), C('黒', '#222026'), C('青黒', '#1c2538'), C('灰黒', '#36363c'), C('焦茶', '#3a2418'), C('茶', '#6a4228'), C('栗色', '#7a3e24'),
  C('赤茶', '#8e3e26'), C('金', '#d8b050'), C('蜂蜜', '#c89040'), C('銀', '#c8ccd4'), C('白', '#eeeae4'), C('灰', '#8a8a90'), C('アッシュ', '#9aa0a8'), C('赤', '#c02a2a'),
  C('深紅', '#7a1020'), C('橙', '#e07a28'), C('ピンク', '#f08ab0'), C('桜色', '#f6c4d2'), C('紫', '#7a3ab0'), C('藤色', '#b49ad8'), C('青', '#2a50c0'), C('水色', '#7ac8ec'),
  C('緑', '#2e8a48'), C('翡翠', '#3aa890')];
export const EYE_COLORS = [C('黒', '#141218'), C('焦茶', '#3a2418'), C('茶', '#6a4228'), C('琥珀', '#c08a2a'), C('金', '#e0b840'), C('青', '#2a5ad0'), C('水色', '#6ac0ec'), C('紺', '#1c2a6a'),
  C('灰青', '#6a8098'), C('緑', '#2e9a48'), C('深緑', '#1e5a32'), C('翡翠', '#2aa890'), C('オリーブ', '#6a7a2a'), C('灰', '#80848c'), C('銀', '#c0c6d0'), C('赤', '#c82a2a'),
  C('深紅', '#80101e'), C('紫', '#7a3ab8'), C('藤', '#a88ad0'), C('桃', '#ec8ab0')];
export const SKIN_COLORS = [C('乳白色', '#fbeee2'), C('象牙色', '#f6e2c8'), C('色白', '#f6d9c0'), C('薄桃色', '#f6d0c4'), C('ピーチ', '#f2c0a0'), C('ベージュ', '#e8c09a'), C('サンド', '#dcb084'),
  C('小麦色', '#d0a070'), C('キャラメル', '#b88050'), C('オリーブ', '#b89870'), C('ライトブラウン', '#a87850'), C('ブラウン', '#8a5a38'), C('赤褐色', '#8a4a32'), C('ダークブラウン', '#5e3a24'), C('深褐色', '#3e2618')];
export const BEARD_COLORS = [C('黒', '#222026'), C('茶', '#6a4228'), C('金', '#d8b050'), C('赤', '#a8402a'), C('灰', '#8a8a90'), C('白', '#eeeae4')];
export const OUTFIT_NAMES = ['青の旅装', '赤の旅装', '緑の旅装', '紫の旅装', '茶の旅装', '黒の旅装', '白の旅装', '金の旅装', '藍の旅装', '灰の旅装'];
export const PALETTES = { hair: HAIR_COLORS, eye: EYE_COLORS, skin: SKIN_COLORS, beard: BEARD_COLORS };
const O = (k, name, opts, x = {}) => ({ k, name, opts, ...x });           // choice item
const P = (k, name, pal, x = {}) => ({ k, name, pal, ...x });             // colour item: palette index or adjusted '#rrggbb'
const NUY = ['なし', 'あり'];
// tabs in the order of the screen; `when` shows an item only if another item has the given value; `side` pairs a left/right item
export const TABS = [
  { id: 'basic', name: '基本', items: [O('gender', '性別表現', ['男性', '女性', '中性的']), O('age', '年齢の外見', ['子供', '少年少女', '若者', '成人', '中年', '老年'], { def: 2 }),
    O('impress', '顔の印象', ['幼い', '中性的', '大人びた'], { def: 1 }), O('expr', '表情（待機時）', ['通常', '微笑み', '満面の笑顔', '無表情', '真剣', '怒り', '悲しみ', '困り顔', '眠そう', '自信満々', '冷笑', '優しい表情', '不敵な笑み']),
    O('outfit', '服装', OUTFIT_NAMES)] },
  { id: 'hair', name: '髪', items: [O('hairLen', '髪の長さ', ['スキンヘッド', '坊主', 'ベリーショート', 'ショート', 'ショートボブ', 'ボブ', 'ミディアム', 'セミロング', 'ロング', 'スーパーロング', '腰まで', '膝まで'], { def: 3 }),
    O('bangs', '前髪', ['前髪なし', 'ぱっつん', 'シースルーバング', 'センターパート', '七三分け', 'サイドパート', 'M字バング', 'アシンメトリー', '斜め前髪', '長めの前髪', '片目隠れ', '両目隠れ', 'かき上げ', '重め前髪'], { def: 8 }),
    O('hairStyle', '髪型（全体）', ['ストレート', '内巻き', '外ハネ', 'ウェーブ', 'ゆるふわ', 'パーマ', '天然パーマ', '縦ロール', 'マッシュ', 'ウルフカット', 'レイヤーカット', '姫カット', 'オールバック', 'ポニーテール', 'ハイポニーテール', 'ローポニーテール', 'ツインテール', 'サイドテール', 'ハーフアップ', 'お団子', '三つ編み', '編み込み', 'シニヨン', 'ドレッドヘア', 'コーンロウ', 'モヒカン']),
    P('hairCol', '髪色', 'hair', { def: 1 }), O('hairLR', '左右の色', ['同色', '左右別色']), P('hairColR', '髪色（右側）', 'hair', { def: 4, when: ['hairLR', 1], side: 'R' }),
    O('hairTex', '髪質', ['直毛', '柔らかい', '硬い', 'くせ毛']), O('hairVol', '毛量', ['少ない', '普通', '多い'], { def: 1 }), O('hairGloss', '光沢', ['なし', '弱い', '普通', '強い'], { def: 2 }),
    O('mesh', 'メッシュ', NUY), P('meshColor', 'メッシュ色', 'hair', { def: 10, when: ['mesh', 1] }), O('inner', 'インナーカラー', NUY), P('innerColor', 'インナーカラーの色', 'hair', { def: 21, when: ['inner', 1] }),
    O('tips', '毛先の色', ['単色', '別色']), P('tipsColor', '毛先の色', 'hair', { def: 8, when: ['tips', 1] }), O('gray', '白髪', ['なし', '少量', '部分的', '多量'])] },
  { id: 'eye', name: '目', items: [P('eyeColor', '目の色', 'eye', { def: 1 }), O('eyeLR', '左右の目', ['同色', 'オッドアイ']), P('eyeColorR', '右目の色', 'eye', { def: 5, when: ['eyeLR', 1], side: 'R' }),
    O('eyeShape', '目の形', ['丸目', 'アーモンドアイ', 'つり目', 'たれ目', '切れ長', '細目', '半目', '三白眼', '四白眼', '大きな目', '小さな目', '奥二重', '一重', '二重', '幅広二重'], { def: 1 }),
    O('pupil', '瞳孔', ['通常', '小さめ', '大きめ']), O('lash', 'まつ毛', ['短い', '普通', '長い'], { def: 1 }), O('brow', '眉毛', ['細い', '普通', '太い'], { def: 1 }),
    O('browShape', '眉の形（左）', ['平行', 'つり眉', 'たれ眉', 'アーチ'], { side: 'L' }), O('browShapeR', '眉の形（右）', ['平行', 'つり眉', 'たれ眉', 'アーチ'], { side: 'R' }),
    O('eyeMark', '目元の特徴', ['なし', '隈', '涙袋', 'ほくろ']), O('lid', 'まぶた', ['一重', '奥二重', '二重', '幅広二重'], { def: 2 })] },
  { id: 'skin', name: '肌', items: [P('skinColor', '肌の色', 'skin', { def: 4 }), O('skinTex', '肌質', ['滑らか', '普通', 'きめ細かい', 'そばかす', 'ほくろが多い', '乾燥肌風', '日焼け肌風', '傷跡あり'], { def: 1 }),
    O('skinGloss', '肌の光沢', ['なし', '弱い', '普通'], { def: 1 }), O('freckles', 'そばかす', ['なし', '少量', '普通', '多量']), O('moles', 'ほくろ', ['なし', '顔', '首', '身体']),
    O('tan', '日焼け', ['なし', '薄い', '普通', '濃い']), O('skinScar', '傷跡', ['なし', '小', '中', '大'])] },
  { id: 'face', name: '顔', items: [O('faceShape', '顔の輪郭', ['卵型', '丸顔', '面長', '四角顔', '逆三角形', 'ベース型', '菱形', 'ハート型']),
    O('nose', '鼻', ['小さい鼻', '普通の鼻', '大きい鼻', '高い鼻', '低い鼻', '鼻筋が通った鼻', '丸い鼻', '団子鼻', '鷲鼻', '反り鼻'], { def: 1 }),
    O('mouth', '口', ['小さい口', '普通の口', '大きい口', '薄い唇', '普通の唇', '厚い唇', '上唇が厚い', '下唇が厚い', '口角が上がっている', '口角が下がっている'], { def: 1 }),
    O('chin', '顎', ['小さい顎', '丸い顎', '尖った顎', '四角い顎', '長い顎', '幅広い顎'], { def: 1 }), O('cheek', '頬', ['ふっくら', '普通', 'シャープ', 'こけた頬', '頬骨が目立つ', 'えくぼあり'], { def: 1 }),
    O('ear', '耳の形', ['標準', '小さい耳', '大きい耳', '丸い耳', '尖った耳', '立ち耳', '寝耳']),
    O('earDeco', '耳の装飾（左）', ['なし', 'ピアス', 'イヤリング', 'イヤーカフ', '複数ピアス'], { side: 'L' }), O('earDecoR', '耳の装飾（右）', ['なし', 'ピアス', 'イヤリング', 'イヤーカフ', '複数ピアス'], { side: 'R' })] },
  { id: 'body', name: '身体', items: [O('height', '身長', ['非常に低い', '低い', 'やや低い', '標準', 'やや高い', '高い', '非常に高い'], { def: 3 }),
    O('build', '体型', ['華奢', '細身', '標準', '引き締まった体格', '筋肉質', 'がっしり', '骨太', '大柄'], { def: 2 }), O('shoulder', '肩幅', ['狭い', '普通', '広い'], { def: 1 }),
    O('arm', '腕', ['細い', '普通', '太い'], { def: 1 }), O('hand', '手', ['小さい', '普通', '大きい'], { def: 1 }), O('finger', '指', ['短い', '普通', '長い'], { def: 1 }),
    O('leg', '脚', ['細い', '普通', '筋肉質'], { def: 1 }), O('legLen', '脚の長さ', ['短い', '普通', '長い'], { def: 1 }), O('neck', '首', ['短い', '普通', '長い'], { def: 1 }), O('torso', '胴体', ['短い', '普通', '長い'], { def: 1 })] },
  { id: 'feature', name: '特徴', items: [O('scar', '傷跡', ['傷なし', '額の傷', '頬の傷', '目元の傷', '鼻の傷', '口元の傷', '首の傷', '腕の傷', '手の傷', '脚の傷', '火傷痕', '古傷', '手術痕']),
    O('trait', '身体的特徴', ['なし', 'ほくろ', 'そばかす', 'えくぼ', '八重歯', '長い犬歯', '眉の傷', '唇の傷', '指の傷', '爪の形', '白髪混じり']),
    O('beard', '髭', ['なし', '口髭', '顎髭', '頬髭', '無精髭', 'フルビアード']), O('beardLen', '髭の長さ', ['短い', '普通', '長い'], { def: 1, when: ['beard', -1] }), P('beardColor', '髭の色', 'beard', { when: ['beard', -1] }),
    O('browDense', '眉毛の濃さ', ['薄い', '普通', '濃い'], { def: 1 }), O('lashLen', 'まつ毛の長さ', ['短い', '普通', '長い'], { def: 1 }), O('bodyHair', '体毛', ['薄い', '普通', '濃い'], { def: 1 })] },
  { id: 'deco', name: '装飾', items: [O('accHead', '頭', ['なし', '帽子', 'カチューシャ', '王冠', 'ティアラ', '髪飾り']), O('accHair', '髪', ['なし', 'リボン', 'ヘアピン', '髪留め', 'かんざし']),
    O('accEye', '目（左）', ['なし', '眼鏡', 'サングラス', '片眼鏡', '眼帯'], { side: 'L' }), O('accEyeR', '目（右）', ['なし', '眼鏡', 'サングラス', '片眼鏡', '眼帯'], { side: 'R' }),
    O('accNeck', '首', ['なし', 'ネックレス', 'チョーカー', 'ペンダント']), O('accFace', '顔', ['なし', 'フェイスペイント', '化粧', '傷隠し']), O('accHand', '手', ['なし', '指輪', 'ブレスレット', '腕輪']),
    O('shadow', 'アイシャドウ', ['なし', '茶', '赤', '桃', '紫', '青', '緑', '黒']), O('liner', 'アイライン', ['なし', '細い', '普通', '太い']), O('blush', 'チーク', ['なし', '薄い', '普通', '濃い']),
    O('lip', 'リップ', ['なし', '桃', '赤', '茶', '紫']), O('nail', 'ネイル', ['なし', '透明', '赤', '黒', '白', '青', '緑', '紫']), O('paint', 'フェイスペイント', ['なし', '頬', '額', '目元', '顔全体'])] },
];
export const ITEMS = TABS.flatMap(t => t.items.map(i => ({ ...i, tab: t.id })));
export const ITEM = Object.fromEntries(ITEMS.map(i => [i.k, i]));
export const MAKEUP = { shadow: [null, '#8a5a3a', '#c03a3a', '#e88aa8', '#8a4ab0', '#3a6ac0', '#3a9a5a', '#202024'], lip: [null, '#e88aa0', '#c0202a', '#8a4a30', '#7a3a8a'],
  nail: [null, '#f0e8e8', '#c0202a', '#202024', '#f8f8f8', '#3a6ac0', '#3a9a5a', '#8a4ab0'] };
export function defaultLook() { const L = {}; for (const i of ITEMS) L[i.k] = i.def ?? 0; return L; }
export function shown(item, L) { if (!item.when) return true; const [k, v] = item.when; return v === -1 ? (L[k] | 0) > 0 : (L[k] | 0) === v; }
const HEX = /^#[0-9a-f]{6}$/i;
export function colorOf(L, k) { const it = ITEM[k], v = L[k]; if (typeof v === 'string' && HEX.test(v)) return v.toLowerCase(); const pal = PALETTES[it.pal]; return (pal[v | 0] || pal[it.def ?? 0]).hex; }
// server-side validation: only known keys, choice indices in range, colours as a palette index or '#rrggbb'.
// The legacy sprite fields (body / skin / hair / hairColor index / outfit) are kept for older code paths.
export function sanitizeLook(raw) {
  const L = {}, R = raw && typeof raw === 'object' ? raw : {};
  for (const it of ITEMS) { const v = R[it.k];
    if (it.pal) L[it.k] = typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : Number.isInteger(v) && v >= 0 && v < PALETTES[it.pal].length ? v : it.def ?? 0;
    else L[it.k] = Number.isInteger(v) && v >= 0 && v < it.opts.length ? v : it.def ?? 0; }
  return withLegacy(L);
}
// the 16×24 in-game sprite only has a few looks: derive them from the detailed appearance
export function withLegacy(L) {
  const st = L.hairStyle | 0, len = L.hairLen | 0, b = L.build | 0;
  const hair = [13, 14, 15, 17].includes(st) ? 3 : [19, 22].includes(st) ? 5 : [23, 25, 9, 5, 6].includes(st) ? 2 : len <= 1 || st === 12 ? 4 : len >= 7 || [16, 7, 11].includes(st) ? 1 : 0;
  const skinHex = colorOf(L, 'skinColor'); const skinIdx = (L.skinColor | 0) < 3 ? 0 : (L.skinColor | 0) < 8 ? 1 : (L.skinColor | 0) < 11 ? 2 : 3;
  return Object.assign(L, { body: b <= 1 ? 1 : b >= 4 ? 2 : 0, skin: typeof L.skinColor === 'number' ? skinIdx : 1, hair, hairColor: 0, outfit: L.outfit | 0, v: 2,
    skinC: skinHex, hairC: colorOf(L, 'hairCol'), eyeC: colorOf(L, 'eyeColor'), beardC: (L.beard | 0) ? colorOf(L, 'beardColor') : null, glasses: [1, 2, 3].includes(L.accEye | 0) || [1, 2, 3].includes(L.accEyeR | 0) ? 1 : 0 });
}
