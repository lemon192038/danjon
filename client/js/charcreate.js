// 人間専用キャラクタークリエイト screen: tabs 基本・髪・目・肌・顔・身体・特徴・装飾・武器, a live preview with face /
// upper body / full body zoom, random generation, per-tab and full reset, left/right items, colour presets with
// hue / saturation / lightness adjustment and presets saved on this device (plus a code to move them to another device).
import { TABS, ITEM, ITEMS, PALETTES, defaultLook, shown, colorOf, withLegacy } from '/shared/data/appearance.js';
import { WEAPON_TYPES, WEAPON_CATEGORIES, WT_BY_ID } from '/shared/data/weaponTypes.js';
import { STAT_NAMES } from '/shared/constants.js';
import { drawPortrait } from './portrait.js';
import { charSprite, weaponSprite } from './sprites.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PKEY = 'aef_look_presets';
const loadPresets = () => { try { const v = JSON.parse(localStorage.getItem(PKEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const savePresets = v => { try { localStorage.setItem(PKEY, JSON.stringify(v.slice(0, 10))); return true; } catch { return false; } };
// colour helpers for the adjustment sliders
function hexToHsl(h) { const n = parseInt(h.slice(1), 16); let r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let H = 0, S = 0; const L = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; S = L > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); H = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; H *= 60; } return [H, S * 100, L * 100]; }
function hslToHex(h, s, l) { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l); const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))); return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join(''); }

export function createScreen({ $, screen, net }) {
  let look = defaultLook(), wt = 1, cat = 'sword', tab = 'basic', view = 'full', adjust = null;
  screen(`<div class="create card cc"><div class="cchead"><h2>CHARACTER CREATION</h2><small>HUMAN · APPEARANCE CUSTOMIZATION</small></div>
    <div class="cgrid"><div class="cleft"><canvas id="pview" width="360" height="460"></canvas>
      <div class="ccrow" id="zoom"><button data-v="face">顔</button><button data-v="upper">上半身</button><button data-v="full">全身</button><canvas id="prev" width="48" height="60" title="ゲーム内の姿"></canvas></div>
      <div class="ccrow"><button id="crand">🎲 ランダム</button><button id="creset">全項目を初期化</button></div>
      <div class="ccrow"><select id="pslot"></select><button id="psave">保存</button><button id="pload">呼出</button><button id="pdel">削除</button></div>
      <div class="ccrow"><button id="pexp">コードを書き出す</button><button id="pimp">コードを読み込む</button></div>
      <input id="cname" maxlength="12" placeholder="名前 (2〜12文字)"><button id="cgo" class="primary">冒険を始める</button><button id="cback" class="ghost">戻る</button></div>
    <div class="cright"><div class="tabs" id="ctabs">${TABS.map(t => `<button data-t="${t.id}">${t.name}</button>`).join('')}<button data-t="weapon">武器</button></div><div id="cpanel" class="cpanel"></div>
      <p class="hint">外見によって能力値は変わりません。プリセットはこの端末に保存されます（コードで別の端末へ移せます）。</p></div></div></div>`);
  const cv = $('#pview'), root = $('.cc');
  const draw = () => { if (!cv.isConnected) return; drawPortrait(cv, look, view, performance.now());
    const pv = $('#prev'), g = pv.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 48, 60); g.save(); g.scale(2, 2); g.drawImage(charSprite(withLegacy({ ...look }), 0, Math.floor(performance.now() / 200) % 4), 4, 4); g.translate(15, 18); g.rotate(0.6); if (!WT_BY_ID[wt].arms) g.drawImage(weaponSprite(WT_BY_ID[wt].vis), -2, -12); g.restore(); };
  const timer = setInterval(() => { if (!cv.isConnected) return clearInterval(timer); draw(); }, 100);
  const swatches = it => { const pal = PALETTES[it.pal], v = look[it.k], custom = typeof v === 'string';
    return `<div class="sw">${pal.map((c, i) => `<button class="swc ${!custom && v === i ? 'sel' : ''}" style="background:${c.hex}" title="${esc(c.name)}" data-k="${it.k}" data-pi="${i}"></button>`).join('')}</div>
      <div class="ccrow"><small>${custom ? 'カスタム ' + v : esc(pal[v]?.name)}</small><button data-adj="${it.k}">色調整</button></div>
      ${adjust?.k === it.k ? `<div class="adj">${['色相', '彩度', '明度'].map((n, j) => `<label>${n}<input type="range" data-hsl="${j}" min="${j ? 0 : 0}" max="${j ? 100 : 359}" value="${Math.round(adjust.hsl[j])}"></label>`).join('')}</div>` : ''}`; };
  const itemHtml = it => { if (!shown(it, look)) return ''; const lr = it.side ? `<span class="lr">${it.side === 'L' ? '左' : '右'}</span>` : '';
    if (it.pal) return `<div class="citem"><label>${lr}${esc(it.name)}</label>${swatches(it)}</div>`;
    return `<div class="citem"><label>${lr}${esc(it.name)}</label><div class="ccrow"><button data-step="${it.k}" data-d="-1">◀</button><select data-k="${it.k}">${it.opts.map((o, i) => `<option value="${i}" ${look[it.k] === i ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select><button data-step="${it.k}" data-d="1">▶</button></div></div>`; };
  const weaponHtml = () => `<div class="tabs" id="cats">${WEAPON_CATEGORIES.filter(c => c.id !== 'myth').map(c => `<button data-c="${c.id}" class="${c.id === cat ? 'sel' : ''}">${c.name}</button>`).join('')}</div>
    <div id="wlist" class="wlist">${WEAPON_TYPES.filter(w => { const c = WEAPON_CATEGORIES.find(x => x.id === cat); return w.id >= c.range[0] && w.id <= c.range[1]; }).map(w => `<button class="wbtn ${w.id === wt ? 'sel' : ''}" data-w="${w.id}">${w.id}. ${esc(w.name)}</button>`).join('')}</div>
    <div id="wdet" class="wdet">${(w => `<h3>${esc(w.name)}</h3><p>◎ ${esc(w.pros)}</p><p>△ ${esc(w.cons)}</p><p>得意: ${w.good.map(s => STAT_NAMES[s]).join('・') || 'なし'} / 苦手: ${w.weak.map(s => STAT_NAMES[s]).join('・') || 'なし'}</p><p>コンボ ${(w.alt ? w.combo.length + '+' + w.alt.length : w.combo.length)}段 ・ 回避:${{ roll: 'ローリング', dash: 'ダッシュ', step: 'ステップ', blink: 'ブリンク', slide: 'スライド', hop: 'ホップ' }[w.dodge]} ・ 移動${Math.round(w.move * 100)}%</p>`)(WT_BY_ID[wt])}</div>
    <p class="hint">※ 神話・超常武器系（77〜86）は特別なコンテンツでのみ獲得できます。職業は武器種と独立しており、どの職業でも全武器を装備できます。</p>`;
  const render = () => { for (const b of document.querySelectorAll('#ctabs button')) b.classList.toggle('sel', b.dataset.t === tab); for (const b of document.querySelectorAll('#zoom button')) b.classList.toggle('sel', b.dataset.v === view);
    const T = TABS.find(t => t.id === tab); $('#cpanel').innerHTML = T ? `<div class="citems">${T.items.map(itemHtml).join('')}</div><div class="ccrow"><button data-tabreset="${T.id}">「${T.name}」を初期化</button></div>` : weaponHtml(); };
  const set = (k, v) => { look[k] = v; if (adjust?.k === k && typeof v === 'number') adjust = null; render(); draw(); };
  // one delegated handler: touch friendly (works the same for mouse and touch)
  root.onclick = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.t) { tab = d.t; adjust = null; return render(); } if (d.v) { view = d.v; render(); return draw(); }
    if (d.step) { const it = ITEM[d.step]; return set(d.step, (look[d.step] + +d.d + it.opts.length) % it.opts.length); }
    if (d.pi != null) return set(d.k, +d.pi);
    if (d.adj) { adjust = adjust?.k === d.adj ? null : { k: d.adj, hsl: hexToHsl(colorOf(look, d.adj)) }; return render(); }
    if (d.tabreset) { const D = defaultLook(); for (const it of TABS.find(t => t.id === d.tabreset).items) look[it.k] = D[it.k]; adjust = null; render(); return draw(); }
    if (d.c) { cat = d.c; return render(); } if (d.w) { wt = +d.w; render(); return draw(); } };
  root.onchange = e => { const s = e.target; if (s.matches('select[data-k]')) set(s.dataset.k, +s.value); };
  root.oninput = e => { const s = e.target; if (!s.matches('input[data-hsl]') || !adjust) return; adjust.hsl[+s.dataset.hsl] = +s.value; look[adjust.k] = hslToHex(...adjust.hsl); draw(); const lab = s.closest('.citem')?.querySelector('small'); if (lab) lab.textContent = 'カスタム ' + look[adjust.k]; };
  // random / reset
  $('#crand').onclick = () => { for (const it of ITEMS) { if (it.k === 'outfit' || it.pal) look[it.k] = Math.floor(Math.random() * (it.pal ? PALETTES[it.pal].length : it.opts.length)); else { const n = it.opts.length; const skew = ['scar', 'trait', 'beard', 'accHead', 'accHair', 'accEye', 'accEyeR', 'accFace', 'paint', 'skinScar', 'mesh', 'inner', 'tips', 'hairLR', 'eyeLR', 'gray'].includes(it.k); look[it.k] = skew && Math.random() < 0.65 ? 0 : Math.floor(Math.random() * n); } } adjust = null; render(); draw(); };
  $('#creset').onclick = () => { look = defaultLook(); adjust = null; render(); draw(); };
  // presets (this device) and codes (any device)
  const slots = () => { const P = loadPresets(); $('#pslot').innerHTML = P.length ? P.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('') : '<option value="">（保存なし）</option>'; };
  const clean = v => { const D = defaultLook(); const L = {}; for (const it of ITEMS) { const x = v?.[it.k]; L[it.k] = (it.pal && typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)) || (Number.isInteger(x) && x >= 0 && x < (it.pal ? PALETTES[it.pal].length : it.opts.length)) ? x : D[it.k]; } return L; };
  $('#psave').onclick = () => { const P = loadPresets(); const name = (prompt('プリセット名', `外見${P.length + 1}`) || '').trim().slice(0, 16); if (!name) return; P.unshift({ name, look: { ...look } }); if (!savePresets(P)) alert('この端末では保存できません（プライベートブラウズなど）。コードの書き出しを使ってください'); slots(); };
  $('#pload').onclick = () => { const p = loadPresets()[+$('#pslot').value]; if (!p) return; look = clean(p.look); adjust = null; render(); draw(); };
  $('#pdel').onclick = () => { const P = loadPresets(); const i = +$('#pslot').value; if (!P[i] || !confirm(`「${P[i].name}」を削除しますか？`)) return; P.splice(i, 1); savePresets(P); slots(); };
  $('#pexp').onclick = () => { const code = btoa(unescape(encodeURIComponent(JSON.stringify(look)))); prompt('このコードをコピーして保存してください', code); };
  $('#pimp').onclick = () => { const code = prompt('外見コードを貼り付けてください'); if (!code) return; try { look = clean(JSON.parse(decodeURIComponent(escape(atob(code.trim()))))); adjust = null; render(); draw(); } catch { alert('コードを読み込めませんでした'); } };
  $('#cgo').onclick = () => net.send({ t: 'create', name: $('#cname').value, wt, look });
  $('#cback').onclick = () => net.send({ t: 'chars' });
  slots(); render(); draw();
}
