// TRANSFORMATION look (weapon types 87–106): the character always stays visible; each stage adds the type's
// signature effects around it — partial (stage 1) small, half (stage 2) larger, full (stage 3) a large glowing
// form: wings, spirits, halos, rings, crystals, tentacles… Drawn as a BACK layer (behind the sprite) and a FRONT
// layer (over it), local coords: feet at (0,0), facing right. Visual only — no effect on hitboxes or gameplay.
const TAU = Math.PI * 2;
const rgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgba = (h, a) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`; };
const mix = (h1, h2, k) => { const a = rgb(h1), b = rgb(h2); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
// palettes after the reference sheet: [main, light, deep]
const PAL = {
  beast: ['#c890ff', '#fff0ff', '#ff8ad0'], dragon: ['#58c0ff', '#e8fbff', '#2f68ff'], insect: ['#c070ff', '#ffd8ff', '#7a34d0'], phantom: ['#8fdcff', '#ffffff', '#5a9cff'],
  abyss: ['#46a8ff', '#d0f4ff', '#2050c0'], aberrant: ['#a848ff', '#ff90ff', '#3c0c60'], demon: ['#ff3048', '#ffb090', '#2a0610'], spirit: ['#a8ff88', '#fff4b0', '#ff98e0'],
  shadow: ['#7a46e0', '#c8a0ff', '#1a0830'], doom: ['#ff2a48', '#ffa060', '#3a0012'], mech: ['#bfe0ff', '#ffffff', '#5a7cff'], crystal: ['#b48cff', '#ece0ff', '#5a5cff'],
  fluid: ['#5cc4ff', '#e4faff', '#2e7cff'], star: ['#c4a8ff', '#ffffff', '#fff0a8'], arms: ['#ff5cc4', '#ffd8f4', '#9a40ff'], divine: ['#ffd25c', '#fffae0', '#ff9c3c'],
  ghost: ['#5ca8ff', '#e4f2ff', '#3a56ff'], dream: ['#d4b4ff', '#ffffff', '#ffb0ff'], time: ['#ffc23c', '#fff2b8', '#b87818'], chimera: ['#ffd25c', '#6a88ff', '#ffffff'],
};
export const morphPalette = theme => PAL[theme] || PAL.beast;

// ---------- drawing helpers
function glow(g, x, y, r, col, a) { if (r <= 0) return; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(0.5, rgba(col, a * 0.45)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
function spark(g, x, y, s, col, a = 1) { g.globalAlpha = a; g.fillStyle = col; g.fillRect(x - s | 0, y | 0, s * 2 + 1, 1); g.fillRect(x | 0, y - s | 0, 1, s * 2 + 1); g.globalAlpha = 1; }
function sparkles(g, P, n, rx, ry, cy, col, sz = 1) { for (let i = 0; i < n; i++) { const a = P.t * (0.6 + (i % 3) * 0.25) + i * 2.399; const tw = 0.5 + 0.5 * Math.sin(P.t * 5 + i * 1.7); spark(g, Math.cos(a) * rx * (0.55 + (i % 4) * 0.15), cy + Math.sin(a * 1.3) * ry, sz + (tw > 0.8 ? 1 : 0), col, 0.35 + tw * 0.65); } }
const mirror = (g, fn) => { for (const s of [-1, 1]) { g.save(); g.scale(s, 1); fn(s); g.restore(); } };
function poly(g, pts, fill, stroke, lw = 1) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } }
// feathered wing (angelic / spirit): two rows of feathers fanning from the shoulder
function featherWing(g, span, flap, cA, cB, cEdge, rows = 2) { mirror(g, () => { g.save(); g.translate(3, -15); g.rotate(-0.18 * flap);
  for (let r = rows - 1; r >= 0; r--) { const n = 7; for (let i = 0; i < n; i++) { const k = i / (n - 1), ang = -1.15 + k * 1.3 + flap * 0.05, L = span * (1 - 0.5 * k) * (r ? 0.62 : 1), bx = k * 3, by = k * 6, tx = bx + Math.cos(ang) * L, ty = by + Math.sin(ang) * L * 0.85;
    poly(g, [[bx, by - 2], [tx, ty], [bx + 2, by + 2]], r ? cB : cA, cEdge, 0.6); } }
  g.restore(); }); }
// membrane wing (bat / demon)
function batWing(g, span, flap, cFill, cBone) { mirror(g, () => { g.save(); g.translate(3, -16); g.rotate(-0.25 * flap); const T = [[span * 0.45, -span * 0.8], [span, -span * 0.38], [span * 0.95, span * 0.12], [span * 0.62, span * 0.42]];
  g.beginPath(); g.moveTo(0, 0); g.lineTo(T[0][0], T[0][1]); for (let i = 1; i < T.length; i++) { const p = T[i - 1], q = T[i]; g.quadraticCurveTo((p[0] + q[0]) / 2 * 0.72, (p[1] + q[1]) / 2 * 0.72 + 2, q[0], q[1]); } g.quadraticCurveTo(T[3][0] * 0.4, T[3][1] * 0.3 + 3, 0, 5); g.closePath(); g.fillStyle = cFill; g.fill();
  g.strokeStyle = cBone; g.lineWidth = 1; for (const p of T) { g.beginPath(); g.moveTo(0, 0); g.lineTo(p[0], p[1]); g.stroke(); } g.fillStyle = cBone; g.fillRect(T[0][0] - 1, T[0][1] - 2, 2, 3); g.restore(); }); }
// butterfly / fairy wing: upper and lower lobes with veins and spots
function lobeWing(g, span, flap, cA, cB, cEdge, P, spots = 3) { mirror(g, () => { g.save(); g.translate(2, -14); g.scale(1 - flap * 0.18, 1);
  for (const [rx, ry, rot, cy, c] of [[span * 0.62, span * 0.4, -0.75, -span * 0.32, cA], [span * 0.42, span * 0.3, 0.55, span * 0.22, cB]]) { g.save(); g.translate(Math.cos(rot) * rx * 0.85, cy); g.rotate(rot); const gr = g.createLinearGradient(-rx, 0, rx, 0); gr.addColorStop(0, rgba(c, 0.25)); gr.addColorStop(1, rgba(c, 0.85)); g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.fill(); g.strokeStyle = cEdge; g.lineWidth = 1; g.stroke();
    g.globalAlpha = 0.55; g.beginPath(); for (let v = -1; v <= 1; v++) { g.moveTo(-rx * 0.9, 0); g.lineTo(rx * 0.85, v * ry * 0.6); } g.stroke(); g.globalAlpha = 1; g.restore(); }
  for (let i = 0; i < spots; i++) spark(g, span * (0.35 + 0.22 * i), -span * (0.55 - 0.18 * i), 1, cEdge, 0.6 + 0.4 * Math.sin(P.t * 4 + i));
  g.restore(); }); }
// fan of shards (crystal / energy / mech plates / sword wings)
function shardFan(g, n, span, spread, flap, cFill, cEdge, shape = 'kite', start = -1.25) { mirror(g, () => { g.save(); g.translate(3, -15); g.rotate(-0.12 * flap);
  for (let i = 0; i < n; i++) { const k = n > 1 ? i / (n - 1) : 0, ang = start + k * spread, L = span * (1 - 0.35 * Math.abs(k - 0.35)), w = shape === 'blade' ? 1.6 : 2.6; g.save(); g.rotate(ang);
    if (shape === 'blade') poly(g, [[2, -w], [L - 4, -w], [L, 0], [L - 4, w], [2, w]], cFill, cEdge, 0.7), g.fillStyle = cEdge, g.fillRect(1, -w - 1, 2, w * 2 + 2);
    else if (shape === 'plate') poly(g, [[2, -2], [L, -w - 1], [L - 3, w + 1], [2, 2]], cFill, cEdge, 0.8);
    else poly(g, [[3, 0], [L * 0.55, -w], [L, 0], [L * 0.55, w]], cFill, cEdge, 0.7);
    g.restore(); }
  g.restore(); }); }
function tentacle(g, x, y, len, ang, P, ph, col, w = 3, curl = 1) { let px = x, py = y, a = ang; const seg = 8; for (let i = 0; i < seg; i++) { a += Math.sin(P.t * 2.4 + ph + i * 0.7) * 0.28 * curl; const nx = px + Math.cos(a) * len / seg, ny = py + Math.sin(a) * len / seg; g.strokeStyle = col; g.lineWidth = Math.max(0.8, w * (1 - i / seg)); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny; } return [px, py]; }
function ring(g, cy, rx, ry, tilt, col, w, P, beads, beadCol, speed = 0.8) { g.save(); g.translate(0, cy); g.rotate(tilt); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.stroke();
  for (let i = 0; i < beads; i++) { const a = P.t * speed + i / beads * TAU; glow(g, Math.cos(a) * rx, Math.sin(a) * ry, 4, beadCol, 0.9); g.fillStyle = '#ffffff'; g.fillRect(Math.cos(a) * rx - 1 | 0, Math.sin(a) * ry - 1 | 0, 2, 2); } g.restore(); }
function gear(g, x, y, r, teeth, rot, col, w = 1.2) { g.save(); g.translate(x, y); g.rotate(rot); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); g.beginPath(); g.arc(0, 0, r * 0.45, 0, TAU); g.stroke(); g.fillStyle = col;
  for (let i = 0; i < teeth; i++) { g.save(); g.rotate(i / teeth * TAU); g.fillRect(r - 0.5, -1, 2.5, 2); g.restore(); } for (let i = 0; i < 4; i++) { g.save(); g.rotate(i * Math.PI / 2); g.fillRect(r * 0.45, -0.4, r * 0.5, 0.8); g.restore(); } g.restore(); }
function halo(g, y, r, col, P) { g.strokeStyle = col; g.lineWidth = 1.4; g.beginPath(); g.ellipse(0, y + Math.sin(P.t * 2) * 0.8, r, r * 0.3, 0, 0, TAU); g.stroke(); }
function flames(g, P, n, rx, cy, h, col, colHot) { for (let i = 0; i < n; i++) { const k = (P.t * 1.2 + i / n) % 1, x = Math.sin(i * 2.7 + P.t * 0.7) * rx * (1 - k * 0.3), y = cy - k * h, s = 2.4 * (1 - k) + 0.8;
  g.globalAlpha = (1 - k) * 0.85 * Math.min(1, k * 6); g.fillStyle = k < 0.3 ? colHot : col; g.beginPath(); g.moveTo(x, y - s * 2.3); g.quadraticCurveTo(x + s * 1.2, y - s * 0.2, x, y + s * 0.7); g.quadraticCurveTo(x - s * 1.2, y - s * 0.2, x, y - s * 2.3); g.fill(); } g.globalAlpha = 1; }
function lightning(g, P, x0, y0, x1, y1, col) { const seed = Math.floor(P.t * 14); g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y0); for (let i = 1; i <= 5; i++) { const k = i / 5, j = i < 5 ? Math.sin(seed * 12.9898 + i * 78.233) * 4 : 0; g.lineTo(x0 + (x1 - x0) * k + j, y0 + (y1 - y0) * k - j * 0.5); } g.stroke(); }
function crystal(g, x, y, h, w, lean, cFill, cEdge) { g.save(); g.translate(x, y); g.rotate(lean); poly(g, [[0, -h], [w, -h * 0.72], [w * 0.8, 0], [-w * 0.8, 0], [-w, -h * 0.72]], cFill, cEdge, 0.8); g.fillStyle = rgba('#ffffff', 0.55); g.fillRect(-w * 0.35, -h * 0.85, 1, h * 0.6); g.restore(); }
// head spirits for the full forms
function beastHead(g, P, cy, k, cFill, cLine, eye) { g.save(); g.translate(0, cy); g.scale(k, k); const br = Math.sin(P.t * 2) * 0.6;
  poly(g, [[-11, -2], [-14, -16 - br], [-6, -9], [6, -9], [14, -16 - br], [11, -2], [7, 6], [0, 10], [-7, 6]], cFill, cLine, 1);
  poly(g, [[-12, -13], [-8, -9], [-11, -6]], cLine); poly(g, [[12, -13], [8, -9], [11, -6]], cLine);
  for (const s of [-1, 1]) { glow(g, s * 4.5, -1, 4, eye, 0.9); g.fillStyle = '#ffffff'; g.fillRect(s * 4.5 - 1, -2, 2, 2); } g.fillStyle = cLine; g.fillRect(-1, 5, 2, 2); g.restore(); }
function serpent(g, P, cBody, cMane, eye) { const pts = []; for (let i = 0; i <= 26; i++) { const k = i / 26, a = -2.6 + k * 3.6 + Math.sin(P.t * 1.2) * 0.15; pts.push([Math.cos(a) * (20 + k * 6) + Math.sin(P.t * 2 + k * 6) * 2, -20 + Math.sin(a) * (16 + k * 4)]); }
  for (let i = 0; i < pts.length; i++) { const r = 2 + Math.sin(i / pts.length * Math.PI) * 3.2; g.fillStyle = cBody; g.beginPath(); g.arc(pts[i][0], pts[i][1], r, 0, TAU); g.fill(); if (i % 3 === 0) { g.fillStyle = cMane; g.fillRect(pts[i][0] - 0.5, pts[i][1] - r - 3, 1, 3); } }
  const [hx, hy] = pts[pts.length - 1]; poly(g, [[hx - 4, hy - 4], [hx + 9, hy - 1], [hx + 7, hy + 3], [hx - 4, hy + 4]], cBody, cMane, 0.8); poly(g, [[hx - 2, hy - 4], [hx - 7, hy - 11], [hx, hy - 5]], cMane); glow(g, hx + 3, hy - 1, 3, eye, 1); }

// ---------- per-type looks. P: { t, a (attack 0..1 or -1), mv, lv 1..3, c: [main, light, deep], sc (species colour), si (species index) }
// back(g,P) is drawn behind the character, front(g,P) over it.
const LOOK = {
  beast: { back(g, P) { const [m, l, d] = P.c; if (P.lv >= 2) { g.save(); g.translate(-5, -8); g.rotate(-0.6 + Math.sin(P.t * 5) * 0.25); poly(g, [[0, 0], [-10, -4], [-15, -11], [-9, -6], [-3, -3]], rgba(m, 0.9), l); g.restore(); }
      if (P.lv === 3) { glow(g, 0, -20, 34, m, 0.45); beastHead(g, P, -31, 1.3, rgba(m, 0.32), rgba(l, 0.8), P.sc); flames(g, P, 10, 16, -4, 30, rgba(m, 0.8), l); } },
    front(g, P) { const [m, l, d] = P.c; mirror(g, s => { for (let i = 0; i < 3; i++) poly(g, [[7 + i * 1.5, -10 + i], [12 + i * 1.5 + P.lv, -13 + i * 2], [8 + i * 1.5, -9 + i]], l); });
      if (P.lv >= 2) mirror(g, () => poly(g, [[-5, -21], [-7, -28], [-2, -22]], m, l, 0.6));
      if (P.lv === 3 && P.a >= 0) { g.strokeStyle = rgba(l, 1 - P.a); g.lineWidth = 1.2; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(14, -12, 10 + i * 3, -1.2, 0.8); g.stroke(); } } sparkles(g, P, P.lv * 3, 16 + P.lv * 4, 10, -14, l); } },
  dragon: { back(g, P) { const [m, l, d] = P.c; const n = P.lv === 3 ? 7 : P.lv + 2; shardFan(g, n, 10 + P.lv * 7, 1.6, P.flap, rgba(m, 0.55), l, 'kite', -1.35); if (P.lv === 3) { glow(g, 0, -18, 30, d, 0.5); shardFan(g, 5, 18, 1.4, P.flap, rgba(P.sc, 0.35), rgba(l, 0.6), 'kite', -1.0); } },
    front(g, P) { const [m, l, d] = P.c; const k = P.lv; for (let i = 0; i < k * 3; i++) { const a = P.t * 1.4 + i / (k * 3) * TAU, r = 12 + k * 5; crystal(g, Math.cos(a) * r, -14 + Math.sin(a) * r * 0.6, 4 + k, 1.8, a, rgba(m, 0.75), l); }
      if (Math.sin(P.t * 9) > 0.2 || P.a >= 0) for (let i = 0; i < k; i++) { const a = P.t * 3 + i * 2.1; lightning(g, P, 0, -14, Math.cos(a) * (14 + k * 6), -14 + Math.sin(a) * (10 + k * 4), l); } } },
  insect: { back(g, P) { const [m, l, d] = P.c; const span = [0, 12, 17, 25][P.lv]; lobeWing(g, span, P.flap, m, d, l, P, P.lv + 1); if (P.lv === 3) { glow(g, 0, -18, 30, m, 0.4); shardFan(g, 4, 30, 1.0, P.flap, rgba(l, 0.25), rgba(l, 0.7), 'kite', -1.1); } },
    front(g, P) { const [m, l] = P.c; mirror(g, () => { g.strokeStyle = l; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-2, -21); g.quadraticCurveTo(-5, -28, -8, -30 - P.lv); g.stroke(); spark(g, -8, -30 - P.lv, 1, l); }); sparkles(g, P, P.lv * 3, 18 + P.lv * 4, 12, -16, l); } },
  phantom: { back(g, P) { const [m, l, d] = P.c; if (P.lv < 3) featherWing(g, 6 + P.lv * 4, P.flap, rgba(m, 0.7), rgba(l, 0.6), l, 1);
      else { glow(g, 0, -20, 36, m, 0.45); serpent(g, P, rgba(m, 0.5), rgba(l, 0.85), P.sc); featherWing(g, 16, P.flap, rgba(m, 0.55), rgba(l, 0.45), l, 2); } },
    front(g, P) { const [m, l] = P.c; poly(g, [[-1, -22], [1, -30 - P.lv * 2], [2, -22]], l); sparkles(g, P, 2 + P.lv * 3, 18 + P.lv * 5, 12, -18, l); } },
  abyss: { back(g, P) { const [m, l, d] = P.c; const n = P.lv * 2; for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1; tentacle(g, s * 3, -10, 10 + P.lv * 7, s > 0 ? 0.3 : Math.PI - 0.3, P, i, rgba(i % 4 < 2 ? m : l, 0.7), 2 + P.lv * 0.6); }
      if (P.lv === 3) { glow(g, 0, -16, 32, m, 0.45); g.fillStyle = rgba(m, 0.35); g.beginPath(); g.arc(0, -22, 15, Math.PI, 0); g.quadraticCurveTo(15, -14, 10, -12); g.lineTo(-10, -12); g.quadraticCurveTo(-15, -14, -15, -22); g.fill(); g.strokeStyle = l; g.lineWidth = 1; g.stroke(); } },
    front(g, P) { const [m, l] = P.c; for (let i = 0; i < 2 + P.lv * 2; i++) { const k = (P.t * 0.5 + i * 0.37) % 1; g.strokeStyle = rgba(l, 1 - k); g.lineWidth = 0.8; g.beginPath(); g.arc(Math.sin(i * 2.3) * (10 + P.lv * 5), -4 - k * 30, 1.2 + (i % 3) * 0.6, 0, TAU); g.stroke(); } } },
  aberrant: { back(g, P) { const [m, l, d] = P.c; const n = 2 + P.lv * 2; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.8; const [ex, ey] = tentacle(g, Math.cos(a) * 4, -12 + Math.sin(a) * 4, 10 + P.lv * 7, a, P, i * 1.3, rgba(i % 2 ? m : d, 0.85), 2.2 + P.lv * 0.5, 1.6);
        if (P.lv >= 2 && i % 2 === 0) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ex, ey, 1.8, 0, TAU); g.fill(); g.fillStyle = l; g.fillRect(ex - 0.5 | 0, ey - 0.5 | 0, 1, 1); } }
      if (P.lv === 3) glow(g, 0, -16, 32, m, 0.5); },
    front(g, P) { const [m, l] = P.c; if (P.lv >= 2) for (let i = 0; i < P.lv; i++) { const a = P.t * 0.9 + i * 2.1; const x = Math.cos(a) * 14, y = -16 + Math.sin(a) * 9; g.strokeStyle = rgba(l, 0.9); g.lineWidth = 1; g.beginPath(); g.arc(x, y, 3.5, P.t * 2 + i, P.t * 2 + i + 4.5); g.stroke(); } } },
  demon: { back(g, P) { const [m, l, d] = P.c; const span = [0, 10, 16, 27][P.lv]; if (P.lv === 3) { glow(g, 0, -14, 34, m, 0.5); glow(g, 0, -2, 22, d, 0.6); } batWing(g, span, P.flap, rgba(mix(d, m, 0.38), 0.92), m); if (P.lv === 3) flames(g, P, 8, 14, -2, 18, rgba(m, 0.8), l); },
    front(g, P) { const [m, l, d] = P.c; mirror(g, () => { g.fillStyle = '#2a1a1a'; poly(g, [[-3, -21], [-7 - P.lv, -27 - P.lv * 2], [-5, -24], [-1, -20]], P.lv === 3 ? m : '#3a2020', l, 0.6); }); if (P.lv >= 2) sparkles(g, P, P.lv * 3, 18, 12, -10, m); } },
  spirit: { back(g, P) { const [m, l, d] = P.c; const span = [0, 11, 16, 24][P.lv]; if (P.lv === 3) { glow(g, 0, -18, 34, l, 0.45); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + P.t * 0.3; g.strokeStyle = rgba(l, 0.25); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -16); g.lineTo(Math.cos(a) * 34, -16 + Math.sin(a) * 26); g.stroke(); } }
      lobeWing(g, span, P.flap, m, d, l, P, P.lv); },
    front(g, P) { const [m, l, d] = P.c; sparkles(g, P, 3 + P.lv * 3, 18 + P.lv * 5, 13, -16, l, P.lv === 3 ? 1 : 0); for (let i = 0; i < P.lv; i++) { const a = P.t * 2 + i * 2.1; glow(g, Math.cos(a) * 12, -14 + Math.sin(a) * 7, 3, [m, l, d][i % 3], 0.9); } } },
  shadow: { back(g, P) { const [m, l, d] = P.c; glow(g, 0, -10, 12 + P.lv * 6, d, 0.75); flames(g, P, 4 + P.lv * 3, 8 + P.lv * 4, 0, 12 + P.lv * 6, rgba(m, 0.85), l);
      if (P.lv >= 2) { g.save(); g.translate(-5, -7); g.rotate(-0.5 + Math.sin(P.t * 4) * 0.3); poly(g, [[0, 0], [-12, -3], [-17, -10], [-10, -5], [-3, -3]], rgba(d, 0.9), m); g.restore(); }
      if (P.lv === 3) { beastHead(g, P, -31, 1.25, rgba(mix(d, m, 0.25), 0.6), rgba(m, 0.9), l); batWing(g, 19, P.flap, rgba(mix(d, m, 0.3), 0.75), m); } },
    front(g, P) { const [m, l, d] = P.c; mirror(g, () => poly(g, [[-5, -21], [-7, -27], [-2, -22]], d, m, 0.6)); mirror(g, () => { for (let i = 0; i < 3; i++) poly(g, [[7 + i * 1.5, -10 + i], [12 + i * 1.5 + P.lv, -13 + i * 2], [8 + i * 1.5, -9 + i]], m); }); } },
  doom: { back(g, P) { const [m, l, d] = P.c; glow(g, 0, -12, 14 + P.lv * 7, m, 0.55); flames(g, P, 5 + P.lv * 4, 9 + P.lv * 5, 0, 14 + P.lv * 7, rgba(m, 0.9), l); if (P.lv === 3) batWing(g, 18, P.flap * 0.5, rgba(mix(d, m, 0.3), 0.85), m); },
    front(g, P) { const [m, l, d] = P.c; mirror(g, () => poly(g, [[-3, -21], [-9 - P.lv, -25 - P.lv * 3], [-5, -23], [-1, -20]], d, m, 0.7));
      for (let c = 0; c < P.lv; c++) { g.save(); g.translate(0, -12); g.rotate(P.t * 0.6 * (c % 2 ? -1 : 1) + c); g.strokeStyle = rgba('#c8c0c0', 0.85); g.lineWidth = 1; for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; g.beginPath(); g.ellipse(Math.cos(a) * (13 + c * 4), Math.sin(a) * (7 + c * 2), 1.4, 0.8, a, 0, TAU); g.stroke(); } g.restore(); }
      sparkles(g, P, P.lv * 2, 16, 14, -16, l); } },
  mech: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) { glow(g, 0, -18, 32, d, 0.45); shardFan(g, 6, 30, 1.5, P.flap * 0.4, rgba('#f4f8ff', 0.9), d, 'plate', -1.3); shardFan(g, 3, 18, 0.9, P.flap * 0.4, rgba(m, 0.7), l, 'plate', -0.4); }
      else shardFan(g, P.lv + 1, 8 + P.lv * 5, 1.0, 0, rgba('#f0f4ff', 0.9), d, 'plate', -1.0); },
    front(g, P) { const [m, l, d] = P.c; g.fillStyle = '#e8f0ff'; mirror(g, () => { g.fillRect(5, -15, 3, 3); g.fillStyle = d; g.fillRect(6, -14, 1, 1); g.fillStyle = '#e8f0ff'; }); if (P.lv >= 2) halo(g, -28, 6 + P.lv * 2, rgba(l, 0.9), P); if (P.lv === 3) { mirror(g, () => { glow(g, 6, -3, 4, d, Math.sin(P.t * 20) > 0 ? 0.9 : 0.5); }); sparkles(g, P, 4, 24, 10, -18, l); } } },
  crystal: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) glow(g, 0, -16, 34, m, 0.45); const n = P.lv + 2; mirror(g, () => { for (let i = 0; i < n; i++) crystal(g, 7 + i * 3.5, 0, 5 + P.lv * 4 + (i % 2 ? 3 : 7) - i * 1.5, 2.2 + P.lv * 0.4, 0.12 + i * 0.13, rgba(i % 2 ? m : d, 0.8), l); });
      if (P.lv === 3) mirror(g, () => { for (let i = 0; i < 3; i++) crystal(g, 9 + i * 4, -18 - i * 6, 11 - i, 2.8, 0.45 + i * 0.2, rgba(m, 0.6), l); }); },
    front(g, P) { const [m, l] = P.c; for (let i = 0; i < P.lv * 2; i++) { const a = P.t * 1.1 + i / (P.lv * 2) * TAU; crystal(g, Math.cos(a) * 14, -8 + Math.sin(a) * 5, 5, 1.8, 0, rgba(l, 0.7), m); } sparkles(g, P, P.lv * 2, 18, 12, -16, l); } },
  fluid: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) { glow(g, 0, -16, 34, m, 0.45); g.strokeStyle = rgba(l, 0.6); g.lineWidth = 2; for (let k = 0; k < 2; k++) { g.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU * 1.4 + P.t * (k ? -1.2 : 1.2); const r = 14 + i * 0.35; const x = Math.cos(a) * r, y = -16 + Math.sin(a) * r * 0.55; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); } } },
    front(g, P) { const [m, l, d] = P.c; const n = [0, 3, 6, 11][P.lv]; for (let i = 0; i < n; i++) { const a = P.t * (0.8 + (i % 3) * 0.2) + i * 2.4, r = 10 + (i % 4) * 4 + P.lv * 2, x = Math.cos(a) * r, y = -14 + Math.sin(a * 1.2) * r * 0.65, s = 1.5 + (i % 3) + (P.lv === 3 ? 1 : 0);
      const gr = g.createRadialGradient(x - s * 0.4, y - s * 0.4, 0, x, y, s); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, rgba(m, 0.85)); gr.addColorStop(1, rgba(d, 0.4)); g.fillStyle = gr; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); } } },
  star: { back(g, P) { const [m, l, d] = P.c; ring(g, -14, 10 + P.lv * 6, 3 + P.lv, -0.2, rgba(m, 0.8), 1, P, P.lv, d); if (P.lv === 3) { glow(g, 0, -16, 34, m, 0.4); ring(g, -14, 28, 9, 0.25, rgba(l, 0.6), 1, P, 3, l, -0.5); } },
    front(g, P) { const [m, l, d] = P.c; sparkles(g, P, 3 + P.lv * 4, 16 + P.lv * 6, 14, -16, l, P.lv === 3 ? 1 : 0); if (P.lv === 3) for (let i = 0; i < 3; i++) { const a = P.t * 0.7 + i * 2.1; glow(g, Math.cos(a) * 22, -14 + Math.sin(a) * 7, 4, d, 0.9); } } },
  arms: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) { glow(g, 0, -16, 32, m, 0.45); shardFan(g, 7, 28, 1.7, P.flap * 0.3, rgba(m, 0.85), l, 'blade', -1.45); } else shardFan(g, P.lv + 2, 10 + P.lv * 5, 1.1, 0, rgba(m, 0.85), l, 'blade', -1.2); },
    front(g, P) { const [m, l, d] = P.c; if (P.lv >= 2) halo(g, -27, 5 + P.lv, rgba(l, 0.9), P); g.fillStyle = l; g.fillRect(6, -13, 4 + P.lv * 2, 2); if (P.lv === 3) sparkles(g, P, 5, 22, 12, -18, l); } },
  divine: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) { glow(g, 0, -18, 36, m, 0.5); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + P.t * 0.2; g.strokeStyle = rgba(l, 0.3); g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 8, -18 + Math.sin(a) * 8); g.lineTo(Math.cos(a) * 32, -18 + Math.sin(a) * 26); g.stroke(); } }
      if (P.lv >= 2) featherWing(g, [0, 0, 13, 25][P.lv], P.flap, rgba(l, 0.95), rgba(m, 0.85), d, P.lv === 3 ? 2 : 1); },
    front(g, P) { const [m, l] = P.c; halo(g, -27, 4 + P.lv * 1.5, l, P); if (P.lv === 3) { g.strokeStyle = rgba(m, 0.7); g.beginPath(); g.arc(0, -27, 9, 0, TAU); g.stroke(); } sparkles(g, P, P.lv * 3, 18 + P.lv * 4, 12, -18, l); } },
  ghost: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) glow(g, 0, -16, 34, m, 0.45); flames(g, P, 2 + P.lv * 3, 8 + P.lv * 3, 0, 10 + P.lv * 6, rgba(m, 0.7), l); },
    front(g, P) { const [m, l, d] = P.c; const n = [0, 2, 4, 7][P.lv]; for (let i = 0; i < n; i++) { const a = P.t * 0.9 + i / n * TAU, r = 12 + P.lv * 4, x = Math.cos(a) * r, y = -14 + Math.sin(a) * r * 0.55; const s = P.lv === 3 ? 4 : 3;
      glow(g, x, y, s + 3, m, 0.7); poly(g, [[x - s * 0.7, y + 1], [x, y - s * 1.6 - Math.sin(P.t * 8 + i)], [x + s * 0.7, y + 1], [x, y + s * 0.7]], rgba(l, 0.9)); g.fillStyle = d; g.fillRect(x - 1 | 0, y - 1 | 0, 1, 1); g.fillRect(x + 1 | 0, y - 1 | 0, 1, 1); } } },
  dream: { back(g, P) { const [m, l, d] = P.c; const span = [0, 11, 17, 26][P.lv]; if (P.lv === 3) glow(g, 0, -18, 34, d, 0.45); lobeWing(g, span, P.flap * 0.6, m, d, l, P, P.lv + 1); },
    front(g, P) { const [m, l, d] = P.c; for (let i = 0; i < P.lv * 4; i++) { const k = (P.t * 0.25 + i * 0.173) % 1, x = Math.sin(i * 1.9 + P.t) * (12 + P.lv * 5), y = -30 + k * 34; g.globalAlpha = Math.sin(k * Math.PI); g.fillStyle = i % 2 ? d : l; g.save(); g.translate(x, y); g.rotate(P.t + i); g.fillRect(-1.5, -0.7, 3, 1.4); g.restore(); } g.globalAlpha = 1; } },
  time: { back(g, P) { const [m, l, d] = P.c; if (P.lv === 3) { glow(g, 0, -18, 34, m, 0.45); gear(g, 0, -18, 26, 24, P.t * 0.3, rgba(m, 0.85), 1.4); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.fillStyle = l; g.fillRect(Math.cos(a) * 22 - 0.5 | 0, -18 + Math.sin(a) * 22 - 0.5 | 0, 1, 2); } }
      const sm = [0, 1, 2, 4][P.lv]; for (let i = 0; i < sm; i++) { const s = i % 2 ? 1 : -1; gear(g, s * (14 + (i >> 1) * 8), -28 + (i >> 1) * 22, 5 + P.lv, 10, P.t * (s > 0 ? 1 : -1), rgba(i % 2 ? m : d, 0.9)); } },
    front(g, P) { const [m, l] = P.c; if (P.lv >= 2) { g.strokeStyle = l; g.lineWidth = 1; for (const [r, sp] of [[9, 0.5], [6, 4]]) { g.beginPath(); g.moveTo(0, -18); g.lineTo(Math.cos(P.t * sp) * r, -18 + Math.sin(P.t * sp) * r); g.stroke(); } } sparkles(g, P, P.lv * 2, 16, 12, -16, l); } },
  chimera: { back(g, P) { const [m, l, d] = P.c; if (P.lv >= 2) ring(g, -16, 14 + P.lv * 4, 5 + P.lv, 0.35, rgba(m, 0.85), 1.2, P, P.lv + 1, l); if (P.lv === 3) { glow(g, 0, -16, 34, m, 0.45); glow(g, 0, -10, 14, '#20184a', 0.8); ring(g, -16, 30, 10, -0.4, rgba(m, 0.75), 1.2, P, 4, l, -0.6); } },
    front(g, P) { const [m, l, d] = P.c; for (let i = 0; i < P.lv * 2; i++) { const a = P.t * 1.2 + i / (P.lv * 2) * TAU, r = 14 + P.lv * 3; crystal(g, Math.cos(a) * r, -14 + Math.sin(a) * r * 0.5, 5, 2, 0, rgba(i % 2 ? l : '#e080ff', 0.85), d); } } },
};

const tintCache = new WeakMap();
// the character's own sprite with the form's colour washed over it (full form) — cached per sprite and colour
export function tintedSprite(spr, col, a) { let m = tintCache.get(spr); if (!m) { m = new Map(); tintCache.set(spr, m); } const k = col + a; let c = m.get(k); if (c) return c;
  c = document.createElement('canvas'); c.width = spr.width; c.height = spr.height; const x = c.getContext('2d'); x.drawImage(spr, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = rgba(col, a); x.fillRect(0, 0, c.width, c.height); m.set(k, c); return c; }
function params(M, lv, e, now) { const theme = M.T.theme; const a = e.atk && now - e.atk.t0 < e.atk.dur ? (now - e.atk.t0) / e.atk.dur : -1; const mv = Math.hypot(e.vx || 0, e.vy || 0) > 0.02; const t = now / 1000;
  const base = PAL[theme] || PAL.beast; const sc = M.sp.col || base[0]; return { t, a, mv, lv, c: [mix(base[0], sc, 0.25), base[1], base[2]], sc, flap: Math.sin(t * (mv ? 7 : 2.5)) * (lv === 3 ? 1 : 0.6) + (a >= 0 ? 0.6 : 0) }; }
// draw one layer ('back' or 'front') for stage lv (1..3); k scales the whole effect (transform transition)
export function drawMorphLayer(g, layer, M, lv, e, now, k = 1) { const L = LOOK[M.T.theme]; if (!L || lv < 1) return; const P = params(M, lv, e, now);
  g.save(); if (k !== 1) { g.translate(0, -12); g.scale(k, k); g.translate(0, 12); } L[layer](g, P); g.restore(); }
export const LOOK_THEMES = Object.keys(LOOK);
