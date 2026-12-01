// ボスの玉座 panel: current floor, best, cleared floors, the next boss (type, description, hint), save state, start /
// next / return buttons and the result of the last clear. Opened from the HUD「玉座」button; data comes from the server.
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SAVE = { saved: ['good', '保存済み'], none: ['dim', '記録なし'], saving: ['warn', '保存中…'], retry: ['warn', '保存を再試行中'], readonly: ['warn', '保存できません（サーバーが読み取り専用）'] };
const TCOL = { barrage: '#ff9a5a', gimmick: '#7ac8ff', meta: '#c89aff' };

export function installThrone(UI) {
  const P = UI.prototype; const prevPanel = P.cityPanel;
  P.cityPanel = function (s, data) { if (s === 'throne') { this.svc = data; if (this.panel !== 'throne' || !this.modalOpen) this.open('throne', 'throne'); else this.render(); return true; } return prevPanel.call(this, s, data); };
  const prevAct = P.cityAct;
  P.cityAct = function (a, t) {
    if (a === 'thsel') { this.thSel = +t.dataset.f; this.render(); return true; }
    if (a !== 'th') return prevAct.call(this, a, t); const d = t.dataset;
    if (d.do === 'start' || d.do === 'leave') this.closeModal();
    this.net.menu('throne', { act: d.do, floor: +d.f || 0 }); return true;
  };
  P.p_throne = function () {
    const D = this.svc; if (!D) return this.wrap('ボスの玉座', '<p class="dim">読み込み中…</p>');
    const [sc, sl] = SAVE[D.save.state] || SAVE.none; const pending = ['saving', 'retry', 'readonly'].includes(D.save.state);
    const inArena = D.where && typeof D.where === 'object', fightDone = inArena && D.where.done;
    const next = D.next ? D.floors[D.next - 1] : null;
    const sel = D.floors[(this.thSel || D.next || D.max) - 1] || next || D.floors[0];
    const canStart = (D.where === 'town' || fightDone) && !pending && !D.party;
    const why = D.party ? 'パーティーを組んだままでは挑めない（パーティーを離脱し、仲間のNPCも外す）' : pending ? '前の階層の保存を確認中' : inArena && !fightDone ? '戦闘中' : D.where !== 'town' && !inArena ? '街から挑戦できる' : '';
    const res = D.result ? `<div class="srow special"><div class="sh"><b>第${D.result.floor}層 突破！</b><small>${D.result.first ? '初回クリア' : '再挑戦（報酬・記録なし）'}</small></div>${D.result.reward ? `<p>報酬 ${(D.result.reward.gold || 0).toLocaleString()}G / EXP${(D.result.reward.xp || 0).toLocaleString()}${D.result.reward.title ? ` / 称号「${e(D.result.reward.title)}」` : ''}${D.result.reward.weapon ? ` / 武器「${e(D.result.reward.weapon)}」` : ''}</p>` : ''}</div>` : '';
    const stat = `<p>最高到達 <b>${D.best}</b>層 ・ クリア済み <b>${D.cleared}</b> / ${D.max}層 ・ セーブ <span class="${sc}">${sl}${D.save.floor ? `（第${D.save.floor}層まで）` : ''}</span></p>`;
    const card = f => `<div class="srow">${f.portrait ? `<img src="${e(f.portrait)}" alt="" loading="lazy" style="float:right;width:96px;height:131px;object-fit:cover;border-radius:6px;margin:0 0 6px 8px;border:1px solid #554">` : ''}<div class="sh"><b>第${f.floor}層 ${e(f.name)}</b><small style="color:${TCOL[f.tk] || '#ccc'}">${e(f.type)} ・ 推奨Lv${f.lv}〜</small></div><p>${e(f.desc)}</p><p class="dim">攻略: ${e(f.hint)}</p></div>`;
    const startBtn = next ? `<button class="primary" data-act="th" data-do="start" data-f="${next.floor}" ${canStart ? '' : 'disabled'}>第${next.floor}層に挑戦</button>` : '<span class="good">全階層踏破！</span>';
    const replay = sel && sel.cleared ? ` <button data-act="th" data-do="start" data-f="${sel.floor}" ${canStart ? '' : 'disabled'}>第${sel.floor}層に再挑戦</button>` : '';
    const leave = inArena ? ' <button data-act="th" data-do="leave">玉座から帰還</button>' : '';
    const list = D.floors.map(f => `<div class="irow ${sel && f.floor === sel.floor ? 'sel' : ''}" data-act="thsel" data-f="${f.floor}"><span>${f.cleared ? '✔' : f.floor === D.next ? '▶' : '🔒'} 第${f.floor}層 ${e(f.name)}</span><small style="color:${TCOL[f.tk] || '#ccc'}">${e(f.type)}</small></div>`).join('');
    return this.wrap('ボスの玉座', `${res}<p class="dim">${e(D.desc)}</p>${stat}
      <div class="split"><div class="list">${list}</div><div class="det">${next && (!sel || sel.floor === next.floor) ? '<h3>次のボス</h3>' : ''}${sel ? card(sel) : ''}
      <p>${startBtn}${replay}${leave}</p>${why ? `<p class="warn">${why}</p>` : ''}</div></div>`);
  };
}
