// Character creation preview: a detailed human drawn from every appearance item (shared/data/appearance.js), with three
// zoom levels (face / upper body / full body). Pure canvas drawing, no images, so it stays light on iPad.
import { colorOf, MAKEUP, OUTFIT_NAMES } from '/shared/data/appearance.js';
import { OUTFIT } from './sprites.js';
const TAU = Math.PI * 2;
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => { const A = hexRgb(a), B = hexRgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const dark = (c, t) => mix(c, '#000000', t), light = (c, t) => mix(c, '#ffffff', t);
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; }

// body measurements from the look (units ≈ pixels at full-body zoom 1)
function measure(L) {
  const ageF = [0.62, 0.82, 1, 1, 0.99, 0.96][L.age], S = 228 * [0.84, 0.89, 0.94, 1, 1.05, 1.1, 1.16][L.height] * ageF;
  const hr = 17 * (L.age === 0 ? 1.12 : L.age === 1 ? 1.04 : 1), bw = [0.78, 0.86, 1, 1.02, 1.12, 1.18, 1.14, 1.3][L.build];
  const fem = L.gender === 1 ? 1 : L.gender === 2 ? 0.5 : 0;
  const neckL = [4, 8, 12][L.neck] * ageF, headH = hr * 2.25; const rest = S - headH - neckL;
  const torsoL = rest * ([0.42, 0.45, 0.48][L.torso] - [0, 0, 0.03][L.legLen] + [0.03, 0, 0][L.legLen]);
  return { S, hr, bw, fem, neckL, headH, torsoL, legL: rest - torsoL, sw: [19, 23, 27][L.shoulder] * bw * (1 - fem * 0.1) * ageF, armW: [4, 5.4, 7][L.arm] * bw, handR: [3.4, 4.1, 5][L.hand], legW: [6, 7.4, 9][L.leg] * bw };
}
const VIEWS = { face: { cy: 'head', h: 70 }, upper: { cy: 'chest', h: 150 }, full: { cy: 'all', h: 280 } };

export function drawPortrait(cv, L, view = 'full', now = 0) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#241b3e'); bg.addColorStop(1, '#120d20'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const M = measure(L), V = VIEWS[view] || VIEWS.full; const headCy = -M.S + M.hr * 1.15;
  const focus = V.cy === 'head' ? headCy : V.cy === 'chest' ? headCy + M.hr * 2.2 : -M.S / 2, span = V.cy === 'all' ? Math.max(M.S + 20, 150) : V.h;
  const k = H / span * 0.92; g.translate(W / 2, H / 2); g.scale(k, k); g.translate(0, -focus);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const skin0 = colorOf(L, 'skinColor'), skin = [skin0, dark(skin0, 0.06), dark(skin0, 0.13), dark(skin0, 0.22)][L.tan] || skin0, skinD = dark(skin, 0.16);
  const hairC = colorOf(L, 'hairCol'), hairR = L.hairLR ? colorOf(L, 'hairColR') : hairC; const [o1, o2] = OUTFIT[L.outfit] || OUTFIT[0];
  const R = rng(1234 + L.skinColor * 7 + L.freckles * 13 + L.moles * 29 + L.gray * 31);
  const breathe = Math.sin(now / 900) * 0.6;
  // ---------- back hair (behind everything)
  drawHair(g, L, M, headCy, hairC, hairR, 'back', now);
  // ---------- legs and feet
  const hipY = -M.legL, waist = M.sw * (0.78 + M.fem * 0.12);
  for (const s of [-1, 1]) { g.fillStyle = o2; g.beginPath(); g.roundRect(s * waist * 0.5 - M.legW / 2 - (s < 0 ? 0 : 0), hipY - 2, M.legW, M.legL - 4, 3); g.fill();
    g.fillStyle = '#2a1e18'; g.beginPath(); g.ellipse(s * waist * 0.5 + s * 2, -2, M.legW * 0.75, 3.4, 0, 0, TAU); g.fill(); }
  if (L.scar === 9) { g.strokeStyle = dark(o2, 0.4); g.lineWidth = 1; g.beginPath(); g.moveTo(waist * 0.5 - 3, hipY + M.legL * 0.5); g.lineTo(waist * 0.5 + 3, hipY + M.legL * 0.55); g.stroke(); }
  // ---------- torso
  const shY = headCy + M.hr * 1.05 + M.neckL + breathe * 0.3; g.fillStyle = o1; g.beginPath();
  g.moveTo(-M.sw, shY + 4); g.quadraticCurveTo(-M.sw, shY, -M.sw + 6, shY); g.lineTo(M.sw - 6, shY); g.quadraticCurveTo(M.sw, shY, M.sw, shY + 4);
  g.lineTo(waist, hipY + 2); g.lineTo(-waist, hipY + 2); g.closePath(); g.fill();
  g.fillStyle = dark(o1, 0.2); g.fillRect(-1.5, shY + 3, 3, hipY - shY - 2); g.fillStyle = o2; g.fillRect(-waist, hipY - 4, waist * 2, 5); g.fillStyle = light(o1, 0.15); g.fillRect(-M.sw + 4, shY, M.sw * 2 - 8, 2);
  // ---------- arms and hands
  const armL = M.torsoL * 0.92; for (const s of [-1, 1]) { const ax = s * (M.sw + M.armW * 0.3); g.fillStyle = o1; g.beginPath(); g.roundRect(ax - M.armW / 2, shY + 2, M.armW, armL * 0.55, M.armW / 2); g.fill();
    g.fillStyle = skin; g.beginPath(); g.roundRect(ax - M.armW / 2 + 0.5, shY + armL * 0.5, M.armW - 1, armL * 0.5, M.armW / 2); g.fill();
    const hy = shY + armL + M.handR * 0.6; g.beginPath(); g.ellipse(ax, hy, M.handR, M.handR * [1.1, 1.25, 1.4][L.finger], 0, 0, TAU); g.fill();
    if (MAKEUP.nail[L.nail]) { g.fillStyle = MAKEUP.nail[L.nail]; for (let f = -1; f <= 1; f++) g.fillRect(ax + f * M.handR * 0.5 - 0.6, hy + M.handR * 1.05, 1.2, 1.2); }
    if (L.accHand === 1 && s > 0) { g.fillStyle = '#e0c060'; g.fillRect(ax - 1, hy + M.handR * 0.3, 2.4, 1.4); }
    if ((L.accHand === 2 || L.accHand === 3) && s < 0) { g.fillStyle = L.accHand === 2 ? '#c8c8e0' : '#d0a040'; g.fillRect(ax - M.armW / 2, shY + armL - (L.accHand === 3 ? armL * 0.35 : 2), M.armW, 2.2); }
    if (L.scar === 7 && s > 0 || L.scar === 8 && s < 0 || L.trait === 8 && s < 0) { g.strokeStyle = dark(skin, 0.35); g.lineWidth = 0.8; g.beginPath(); g.moveTo(ax - 2, (L.scar === 7 ? shY + armL * 0.7 : hy)); g.lineTo(ax + 2, (L.scar === 7 ? shY + armL * 0.75 : hy + 1.5)); g.stroke(); } }
  if (L.bodyHair === 2 && L.gender !== 1) { g.strokeStyle = dark(hairC, 0.1); g.globalAlpha = 0.35; g.lineWidth = 0.4; for (let i = 0; i < 14; i++) { const x = (R() - 0.5) * M.sw * 2.4, y = shY + armL * (0.55 + R() * 0.4); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.8, y + 1); g.stroke(); } g.globalAlpha = 1; }
  // ---------- neck and neck accessories
  g.fillStyle = skinD; g.fillRect(-M.hr * 0.32, headCy + M.hr * 0.8, M.hr * 0.64, M.neckL + 6); if (L.scar === 6) { g.strokeStyle = dark(skin, 0.4); g.lineWidth = 0.8; g.beginPath(); g.moveTo(-3, shY - 3); g.lineTo(4, shY - 2); g.stroke(); }
  if (L.moles === 2) { g.fillStyle = dark(skin, 0.55); g.beginPath(); g.arc(M.hr * 0.18, shY - 2, 0.7, 0, TAU); g.fill(); }
  if (L.accNeck) { g.strokeStyle = L.accNeck === 2 ? '#202024' : '#e0c060'; g.lineWidth = L.accNeck === 2 ? 2 : 0.8; g.beginPath(); if (L.accNeck === 2) { g.moveTo(-M.hr * 0.32, shY - 4); g.lineTo(M.hr * 0.32, shY - 4); } else g.arc(0, shY - 8, 9, 0.35 * Math.PI, 0.65 * Math.PI); g.stroke(); if (L.accNeck === 3) { g.fillStyle = '#6ac8ff'; g.beginPath(); g.arc(0, shY + 1.5, 1.8, 0, TAU); g.fill(); } }
  // ---------- head
  drawHead(g, L, M, headCy, skin, skinD, hairC, hairR, R, now);
  drawHair(g, L, M, headCy, hairC, hairR, 'front', now);
  drawHeadAcc(g, L, M, headCy, hairC);
  g.setTransform(1, 0, 0, 1, 0, 0);
}

function faceOutline(L, M) {
  // half-widths (× hr) at forehead / cheek / jaw and chin depth, per face shape
  const F = [[0.9, 0.95, 0.72, 1.08], [0.95, 1.02, 0.86, 1.0], [0.84, 0.88, 0.7, 1.18], [0.94, 0.96, 0.92, 1.02], [0.98, 0.92, 0.6, 1.08], [0.86, 0.96, 0.95, 1.02], [0.8, 1.0, 0.68, 1.1], [0.98, 0.96, 0.62, 1.1]][L.faceShape];
  const ch = [[0.9, 0], [1, 0], [0.98, 0.25], [1, -0.2], [1.12, 0], [1.02, -0.1]][L.chin]; const full = [0.06, 0, -0.04, -0.08, 0, 0][L.cheek];
  const youth = L.age <= 1 ? 0.05 : 0; return { fw: F[0], cw: F[1] + full + youth, jw: F[2] + (L.gender === 0 ? 0.03 : 0), cd: F[3] * ch[0], pointy: ch[1] };
}
function drawHead(g, L, M, cy, skin, skinD, hairC, hairR, R, now) {
  const r = M.hr, O = faceOutline(L, M); const pts = [[0, -r * 1.05], [O.fw * r, -r * 0.55], [O.cw * r, r * 0.05], [O.jw * r, r * 0.6], [r * 0.25 * (1 - O.pointy), r * O.cd], [0, r * O.cd + r * 0.04 * O.pointy]];
  const path = () => { g.beginPath(); g.moveTo(0, cy + pts[0][1]); for (const sg of [1, -1]) { const P = sg > 0 ? pts : [...pts].reverse(); for (let i = 1; i < P.length; i++) { const [x, y] = P[i], [px, py] = P[i - 1]; g.quadraticCurveTo(sg * px, cy + py, sg * (x + px) / 2, cy + (y + py) / 2); } } g.closePath(); };
  // ears
  for (const s of [-1, 1]) { const es = [1, 0.8, 1.25, 1, 1, 1.05, 0.95][L.ear], ex = s * (O.cw * r + (L.ear === 5 ? 2 : L.ear === 6 ? -1 : 0)), ey = cy + r * 0.08;
    g.fillStyle = skinD; g.beginPath(); g.ellipse(ex, ey, r * 0.16 * es, r * 0.26 * es, 0, 0, TAU); g.fill(); if (L.ear === 4) { g.beginPath(); g.moveTo(ex - s * 1, ey - r * 0.2); g.lineTo(ex + s * r * 0.12, ey - r * 0.42); g.lineTo(ex + s * r * 0.1, ey - r * 0.1); g.fill(); }
    const deco = s < 0 ? L.earDeco : L.earDecoR; if (deco) { g.fillStyle = deco === 3 ? '#c8c8d8' : '#e0c060'; if (deco === 2) { g.fillRect(ex - 0.5, ey + r * 0.22, 1, 3); g.beginPath(); g.arc(ex, ey + r * 0.22 + 4, 1.4, 0, TAU); g.fill(); } else if (deco === 3) g.fillRect(ex - 1, ey - r * 0.1, 2, 3); else { const n = deco === 4 ? 3 : 1; for (let i = 0; i < n; i++) { g.beginPath(); g.arc(ex + s * i * 0.5, ey + r * 0.2 - i * 2.2, 0.8, 0, TAU); g.fill(); } } } }
  g.fillStyle = skin; path(); g.fill();
  if (L.skinGloss) { g.fillStyle = 'rgba(255,255,255,' + [0, 0.08, 0.15][L.skinGloss] + ')'; g.beginPath(); g.ellipse(-r * 0.35, cy - r * 0.45, r * 0.25, r * 0.12, -0.4, 0, TAU); g.fill(); }
  if (L.cheek === 3 || L.cheek === 4) { g.strokeStyle = dark(skin, 0.18); g.lineWidth = 0.6; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.75, cy + r * 0.05); g.quadraticCurveTo(s * r * 0.62, cy + r * 0.3, s * r * 0.7, cy + r * 0.5); g.stroke(); } }
  if (L.age >= 4) { g.strokeStyle = dark(skin, 0.2); g.lineWidth = 0.5; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.25, cy + r * 0.42); g.quadraticCurveTo(s * r * 0.4, cy + r * 0.58, s * r * 0.32, cy + r * 0.7); g.stroke(); if (L.age === 5) { g.beginPath(); g.moveTo(s * r * 0.5, cy - r * 0.05); g.lineTo(s * r * 0.65, cy - r * 0.02); g.stroke(); } } if (L.age === 5) { g.beginPath(); g.moveTo(-r * 0.3, cy - r * 0.62); g.lineTo(r * 0.3, cy - r * 0.62); g.stroke(); } }
  // expression drives eyes, brows and mouth
  const ex = L.expr, smile = [0, 0.4, 1, 0, -0.1, -0.5, -0.6, -0.3, 0, 0.5, 0.3, 0.5, 0.45][ex], browAng = [0, 0, 0.05, 0, 0.12, 0.35, -0.3, -0.25, -0.05, 0.1, 0.15, -0.05, 0.12][ex];
  const sleepy = ex === 8, closedHappy = ex === 2, blink = (now % 4200) < 120;
  // eyes
  const eyeY = cy + r * 0.12, gap = r * 0.38, sh = L.eyeShape, ew = r * [0.27, 0.3, 0.28, 0.28, 0.32, 0.3, 0.29, 0.28, 0.28, 0.34, 0.22, 0.28, 0.28, 0.29, 0.3][sh] * (L.age <= 1 ? 1.1 : 1);
  const ehBase = r * [0.24, 0.17, 0.16, 0.18, 0.12, 0.07, 0.11, 0.17, 0.2, 0.26, 0.14, 0.15, 0.13, 0.18, 0.19][sh] * (L.age <= 1 ? 1.2 : 1), tilt = [0, 0.05, 0.22, -0.2, 0.15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0][sh];
  for (const s of [-1, 1]) { const x = s * gap, side = s < 0 ? 'L' : 'R'; const col = s > 0 && L.eyeLR ? colorOf(L, 'eyeColorR') : colorOf(L, 'eyeColor');
    const hidden = L.bangs === 11 || (L.bangs === 10 && s > 0) || (L.accEye === 4 && s < 0) || (L.accEyeR === 4 && s > 0);
    const eh = blink || closedHappy ? 0.6 : ehBase * (sleepy || sh === 6 ? 0.55 : 1);
    g.save(); g.translate(x, eyeY); g.rotate(-s * tilt);
    if (L.shadow) { g.fillStyle = MAKEUP.shadow[L.shadow]; g.globalAlpha = 0.45; g.beginPath(); g.ellipse(0, -ehBase * 0.9, ew * 1.1, ehBase * 0.8, 0, Math.PI, TAU); g.fill(); g.globalAlpha = 1; }
    if (L.eyeMark === 1) { g.strokeStyle = 'rgba(80,50,90,.35)'; g.lineWidth = 0.9; g.beginPath(); g.arc(0, ehBase * 0.5, ew * 0.8, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    if (L.eyeMark === 2) { g.strokeStyle = dark(skin, 0.12); g.lineWidth = 0.6; g.beginPath(); g.arc(0, ehBase * 0.4, ew * 0.85, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
    if (eh < 1) { g.strokeStyle = '#2a1e22'; g.lineWidth = 0.9; g.beginPath(); if (closedHappy) g.arc(0, eh + 1, ew * 0.8, 1.15 * Math.PI, 1.85 * Math.PI); else { g.moveTo(-ew, 0); g.lineTo(ew, 0); } g.stroke(); }
    else { g.fillStyle = '#fbf8f4'; g.beginPath(); g.ellipse(0, 0, ew, eh, 0, 0, TAU); g.fill(); g.save(); g.clip();
      const ir = Math.min(ew, ehBase) * ([7, 8].includes(sh) ? 0.62 : 0.85), iy = sh === 7 ? -eh * 0.25 : 0; g.fillStyle = col; g.beginPath(); g.arc(0, iy, ir, 0, TAU); g.fill();
      g.fillStyle = dark(col, 0.6); g.beginPath(); g.arc(0, iy, ir * [0.45, 0.3, 0.62][L.pupil], 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(-ir * 0.35, iy - ir * 0.35, ir * 0.22, 0, TAU); g.fill();
      if (sleepy || sh === 6) { g.fillStyle = skin; g.fillRect(-ew, -eh * 2, ew * 2, eh * 1.2); } g.restore();
      const lw = [0.8, 1.1, 1.5, 1.9][L.liner] || 0.8; g.strokeStyle = '#1e1418'; g.lineWidth = lw; g.beginPath(); g.ellipse(0, 0, ew, eh, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      const lid = L.lid; if (lid >= 1) { g.lineWidth = 0.5; g.strokeStyle = dark(skin, 0.3); g.beginPath(); g.ellipse(0, -eh * 0.15, ew * 0.95, eh * (lid === 1 ? 1.12 : lid === 2 ? 1.3 : 1.55), 0, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); } }
    const lashN = (L.lash + L.lashLen + (L.gender === 1 ? 1 : 0)); if (lashN > 1 && eh >= 1) { g.strokeStyle = '#1e1418'; g.lineWidth = 0.6; for (let i = 0; i < Math.min(4, lashN); i++) { const a = Math.PI * (1.15 + i * 0.08) * (s < 0 ? 1 : 1); const lx = Math.cos(s < 0 ? a : Math.PI * 3 - a) * ew, ly = Math.sin(a) * eh; g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx * 1.18, ly - 1.4 - L.lashLen * 0.5); g.stroke(); } }
    if (L.eyeMark === 3 && s > 0) { g.fillStyle = dark(skin, 0.6); g.beginPath(); g.arc(ew * 0.6, ehBase + 2.5, 0.6, 0, TAU); g.fill(); }
    g.restore();
    // brows
    const bshape = s < 0 ? L.browShape : L.browShapeR, bt = [0.7, 1.1, 1.7][L.brow] * [0.7, 1, 1.35][L.browDense], by = eyeY - ehBase - r * 0.17;
    g.strokeStyle = dark(hairC, 0.05); g.lineWidth = bt; g.beginPath(); const inner = s * gap * 0.35, outer = s * (gap + ew * 1.05); const ang = browAng + [0, 0.22, -0.22, 0][bshape];
    g.moveTo(inner, by + ang * 6); if (bshape === 3) g.quadraticCurveTo((inner + outer) / 2, by - 3, outer, by - ang * 4 + 0.5); else g.lineTo(outer, by - ang * 6 + (bshape === 2 ? 2 : 0)); g.stroke();
    if (L.trait === 6 && s > 0) { g.strokeStyle = skin; g.lineWidth = 0.8; g.beginPath(); g.moveTo(s * gap + 1, by - 2); g.lineTo(s * gap + 2.5, by + 2); g.stroke(); }
    // glasses / monocle / patch per side
    const ae = s < 0 ? L.accEye : L.accEyeR; if (ae && ae !== 4) { g.strokeStyle = ae === 2 ? '#101014' : '#b8a070'; g.lineWidth = 0.8; g.fillStyle = ae === 2 ? 'rgba(10,10,20,.75)' : 'rgba(200,230,255,.12)'; g.beginPath(); g.ellipse(x, eyeY, ew * 1.35, ehBase * 1.45 + 1.5, 0, 0, TAU); g.fill(); g.stroke();
      if (ae !== 3) { g.beginPath(); g.moveTo(x - s * ew * 1.35, eyeY); g.lineTo(s * (O.cw * r), eyeY - 1); g.stroke(); if (s < 0 && [1, 2].includes(L.accEyeR)) { g.beginPath(); g.moveTo(-gap + ew * 1.35, eyeY); g.lineTo(gap - ew * 1.35, eyeY); g.stroke(); } } else { g.beginPath(); g.moveTo(x + s * ew * 1.2, eyeY + ehBase); g.lineTo(x + s * ew * 1.6, eyeY + r * 0.9); g.stroke(); } }
    if (ae === 4) { g.fillStyle = '#18141c'; g.beginPath(); g.ellipse(x, eyeY, ew * 1.3, ehBase * 1.5 + 1, 0, 0, TAU); g.fill(); g.strokeStyle = '#18141c'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - ew * 1.2, eyeY - ehBase); g.lineTo(-s * r * 0.9, cy - r * 0.6); g.stroke(); }
  }
  // nose
  const nz = L.nose, ny = cy + r * 0.42, nw = r * [0.08, 0.11, 0.16, 0.11, 0.1, 0.1, 0.13, 0.16, 0.12, 0.1][nz]; g.strokeStyle = dark(skin, 0.28); g.lineWidth = 0.7; g.beginPath();
  if ([3, 5, 8].includes(nz)) { g.moveTo(-r * 0.04, cy + r * 0.1); g.lineTo(nz === 8 ? r * 0.06 : -r * 0.02, ny - 1); }
  if (nz === 9) { g.moveTo(0, ny - 3); g.quadraticCurveTo(nw * 1.2, ny - 2, nw * 0.6, ny); }
  g.moveTo(-nw, ny); g.quadraticCurveTo(0, ny + ([6, 7].includes(nz) ? 2.2 : 1.3), nw, ny); g.stroke();
  if (nz === 7 || nz === 2) { g.fillStyle = dark(skin, 0.08); g.beginPath(); g.ellipse(0, ny - 0.8, nw * 0.9, nw * 0.6, 0, 0, TAU); g.fill(); }
  if (L.scar === 4) { g.strokeStyle = dark(skin, 0.45); g.lineWidth = 0.7; g.beginPath(); g.moveTo(-r * 0.12, cy + r * 0.3); g.lineTo(r * 0.12, cy + r * 0.25); g.stroke(); }
  // cheeks: blush, freckles, moles, dimples, scars, paint
  if (L.blush || (L.accFace === 2)) { g.fillStyle = 'rgba(240,110,130,' + ([0, 0.18, 0.28, 0.4][L.blush] || 0.18) + ')'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * r * 0.55, cy + r * 0.42, r * 0.18, r * 0.09, 0, 0, TAU); g.fill(); } }
  const fr = Math.max(L.freckles, L.skinTex === 3 ? 2 : 0, L.trait === 2 ? 2 : 0); if (fr) { g.fillStyle = dark(skin, 0.3); for (let i = 0; i < fr * 6; i++) { const s = i % 2 ? 1 : -1; g.beginPath(); g.arc(s * r * (0.3 + R() * 0.35), cy + r * (0.28 + R() * 0.22), 0.4, 0, TAU); g.fill(); } }
  if (L.moles === 1 || L.trait === 1 || L.skinTex === 4) { g.fillStyle = dark(skin, 0.6); const n = L.skinTex === 4 ? 4 : 1; for (let i = 0; i < n; i++) { g.beginPath(); g.arc(r * (i ? (R() - 0.5) * 1.2 : 0.32), cy + r * (i ? 0.1 + R() * 0.6 : 0.68), 0.6, 0, TAU); g.fill(); } }
  if (L.cheek === 5 || L.trait === 3) { g.strokeStyle = dark(skin, 0.25); g.lineWidth = 0.5; for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * 0.42, cy + r * 0.66, 0.9, 0, Math.PI); g.stroke(); } }
  if (L.skinTex === 5) { g.strokeStyle = light(skin, 0.25); g.lineWidth = 0.3; for (let i = 0; i < 6; i++) { const x = (R() - 0.5) * r, y = cy + r * (R() * 0.6); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y + 0.5); g.stroke(); } }
  const scarAt = { 1: [0.1, -0.55, 0.35, -0.45], 2: [-0.55, 0.25, -0.3, 0.45], 3: [-0.48, -0.1, -0.3, 0.25], 5: [0.18, 0.68, 0.3, 0.8], 11: [0.45, -0.2, 0.62, 0.15], 12: [-0.2, 0.75, 0.2, 0.75] }[L.scar] || (L.skinTex === 7 || L.skinScar ? [0.3, 0.2, 0.3 + 0.1 * (L.skinScar || 1), 0.35 + 0.05 * (L.skinScar || 1)] : null);
  if (scarAt && L.accFace !== 3) { g.strokeStyle = dark(skin, 0.42); g.lineWidth = 0.8 + (L.skinScar || 0) * 0.2; g.beginPath(); g.moveTo(scarAt[0] * r, cy + scarAt[1] * r); g.lineTo(scarAt[2] * r, cy + scarAt[3] * r); g.stroke(); if (L.scar === 12) for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * r * 0.08, cy + r * 0.72); g.lineTo(i * r * 0.08, cy + r * 0.78); g.stroke(); } }
  if (L.scar === 10) { g.fillStyle = 'rgba(160,70,60,.35)'; g.beginPath(); g.ellipse(r * 0.45, cy + r * 0.35, r * 0.25, r * 0.18, 0.3, 0, TAU); g.fill(); }
  if (L.accFace === 3 && scarAt) { g.fillStyle = '#efe4d0'; g.fillRect(scarAt[0] * r - 2, cy + scarAt[1] * r - 1.5, Math.abs(scarAt[2] - scarAt[0]) * r + 4, 3); }
  if (L.paint || L.accFace === 1) { const pc = 'rgba(80,140,230,.55)'; g.fillStyle = pc; const p = L.paint || 1; if (p === 1 || p === 4) for (const s of [-1, 1]) for (let i = 0; i < 2; i++) g.fillRect(s * r * 0.62 - 2, cy + r * (0.3 + i * 0.12), 4, 0.9); if (p === 2 || p === 4) { g.beginPath(); g.arc(0, cy - r * 0.55, 1.6, 0, TAU); g.fill(); } if (p === 3 || p === 4) for (const s of [-1, 1]) g.fillRect(s * gap - 0.6, eyeY + ehBase + 0.5, 1.2, 4); }
  // mouth
  const mo = L.mouth, my = cy + r * 0.66, mw = r * [0.14, 0.2, 0.28, 0.2, 0.2, 0.21, 0.2, 0.2, 0.2, 0.2][mo] * (L.age <= 1 ? 0.85 : 1); const corner = smile * 2.2 + (mo === 8 ? 1.2 : mo === 9 ? -1.2 : 0);
  const lipC = MAKEUP.lip[L.lip] || (L.gender === 1 ? mix(skin, '#d07080', 0.35) : dark(skin, 0.25)); const upT = [0.6, 0.8, 0.9, 0.4, 0.8, 1.3, 1.5, 0.7, 0.8, 0.8][mo], loT = [0.7, 0.9, 1.0, 0.5, 0.9, 1.5, 0.8, 1.6, 0.9, 0.9][mo];
  if (closedHappy || ex === 9) { g.fillStyle = '#5a1e24'; g.beginPath(); g.moveTo(-mw, my - 0.5); g.quadraticCurveTo(0, my + mw * 0.9, mw, my - 0.5); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.fillRect(-mw * 0.7, my - 0.3, mw * 1.4, 1);
    if (L.trait === 4 || L.trait === 5) { g.beginPath(); g.moveTo(mw * 0.45, my); g.lineTo(mw * 0.55, my + (L.trait === 5 ? 2.2 : 1.4)); g.lineTo(mw * 0.65, my); g.fill(); } }
  else { g.strokeStyle = lipC; g.lineWidth = 0.7 + upT * 0.5; g.beginPath(); g.moveTo(-mw, my - corner * (ex === 10 || ex === 12 ? 0.3 : 1)); g.quadraticCurveTo(0, my + corner * 0.6, mw, my - corner); g.stroke();
    if (loT > 0.8) { g.strokeStyle = mix(lipC, skin, 0.4); g.lineWidth = loT * 0.6; g.beginPath(); g.moveTo(-mw * 0.6, my + 1.3); g.quadraticCurveTo(0, my + 1.6 + loT * 0.4, mw * 0.6, my + 1.3); g.stroke(); }
    if ((L.trait === 4 || L.trait === 5) && smile > 0.3) { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(mw * 0.45, my); g.lineTo(mw * 0.55, my + (L.trait === 5 ? 1.8 : 1.1)); g.lineTo(mw * 0.65, my); g.fill(); } }
  if (L.trait === 7 || L.scar === 5) { g.strokeStyle = dark(skin, 0.42); g.lineWidth = 0.6; g.beginPath(); g.moveTo(mw * 0.3, my - 2); g.lineTo(mw * 0.45, my + 2); g.stroke(); }
  if (ex === 6) { g.fillStyle = 'rgba(140,200,255,.7)'; g.beginPath(); g.ellipse(-gap, eyeY + ehBase + 3, 0.7, 1.5, 0, 0, TAU); g.fill(); }
  // beard
  if (L.beard) { const bc = colorOf(L, 'beardColor'), bl = [0.08, 0.16, 0.3][L.beardLen] * r; g.fillStyle = bc; g.strokeStyle = bc;
    if (L.beard === 4) { g.globalAlpha = 0.35; for (let i = 0; i < 40; i++) { const a = Math.PI * (0.1 + 0.8 * R()), rr = r * (0.55 + R() * 0.45); g.fillRect(Math.cos(a) * rr * O.jw, cy + r * 0.3 + Math.sin(a) * r * 0.55, 0.5, 0.5); } g.globalAlpha = 1; }
    if (L.beard === 1 || L.beard === 5) { g.beginPath(); g.moveTo(-mw * 1.1, my - 0.8); g.quadraticCurveTo(0, my - 3.5 - bl * 0.3, mw * 1.1, my - 0.8); g.quadraticCurveTo(0, my - 1.5, -mw * 1.1, my - 0.8); g.fill(); }
    if (L.beard === 2 || L.beard === 5) { g.beginPath(); g.moveTo(-mw * (L.beard === 5 ? 1.8 : 0.8), my + 2); g.quadraticCurveTo(0, cy + r * O.cd + bl * 1.6, mw * (L.beard === 5 ? 1.8 : 0.8), my + 2); g.quadraticCurveTo(0, my + 3.5, -mw * (L.beard === 5 ? 1.8 : 0.8), my + 2); g.fill(); }
    if (L.beard === 3 || L.beard === 5) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * O.cw * r * 0.98, cy); g.quadraticCurveTo(s * O.jw * r * 1.05, my + bl * 0.4, s * mw * 1.6, my + 3); g.lineTo(s * O.jw * r * 0.75, cy + r * 0.25); g.closePath(); g.fill(); } }
}

// hair: back layer (behind the body) and front layer (scalp, bangs, ties)
function drawHair(g, L, M, cy, c, cR, layer, now) {
  const r = M.hr, len = L.hairLen, st = L.hairStyle; if (len === 0 && layer === 'front') return; const vol = [0.94, 1, 1.08][L.hairVol] * (L.hairTex === 2 ? 1.04 : 1);
  const fill = (path, x0) => { path(); if (L.hairLR && cR !== c) { const gr = g.createLinearGradient(-1, 0, 1, 0); gr.addColorStop(0, c); gr.addColorStop(0.5, c); gr.addColorStop(0.5, cR); gr.addColorStop(1, cR); g.save(); g.clip(); g.fillStyle = c; g.fillRect(-200, -400, 200, 800); g.fillStyle = cR; g.fillRect(0, -400, 200, 800); g.restore(); } else { g.fillStyle = c; g.fill(); } };
  const tipC = L.tips ? colorOf(L, 'tipsColor') : null, innerC = L.inner ? colorOf(L, 'innerColor') : null, meshC = L.mesh ? colorOf(L, 'meshColor') : null;
  // length in head radii below the crown
  const drop = [0, 0, 0.9, 1.1, 1.45, 1.7, 2.3, 2.9, 3.8, 5.2, 6.5, 9.5][len] * r * (L.hairTex === 3 ? 0.92 : 1);
  const up = [12, 14, 15, 13, 22].includes(st), tied = [13, 14, 15, 16, 17, 19, 20, 22].includes(st);
  if (layer === 'back') {
    if (len >= 4 && !up && !tied || st === 18) { const w = r * 1.12 * vol, y0 = cy - r * 0.3, y1 = cy - r + drop; fill(() => { g.beginPath(); g.moveTo(-w, y0);
        if ([3, 4, 5, 6].includes(st) || L.hairTex === 3) { for (let i = 0; i <= 8; i++) { const t = i / 8; g.lineTo(-w - Math.sin(t * Math.PI * 4 + now / 800) * 2.2 - t * 3, y0 + (y1 - y0) * t); } } else g.lineTo(-w - (st === 2 ? 0 : 3), y1);
        if (st === 9) for (let i = 0; i < 6; i++) g.lineTo(-w + (i + 0.5) * w / 3, y1 - (i % 2 ? 6 : 0)); else if (st === 1) g.quadraticCurveTo(0, y1 + 4, w + 3, y1 - 2); else if (st === 2) { g.lineTo(-w - 5, y1 - 3); g.lineTo(w + 5, y1 - 3); } else g.lineTo(w + 3, y1);
        g.lineTo(w, y0); g.closePath(); });
      if (innerC) { g.fillStyle = innerC; g.globalAlpha = 0.85; g.fillRect(-r * 0.9, cy + r * 0.5, r * 1.8, Math.max(0, drop - r * 1.6)); g.globalAlpha = 1; }
      if (tipC) { const gr = g.createLinearGradient(0, cy - r + drop - r * 1.2, 0, cy - r + drop); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, tipC); g.fillStyle = gr; g.fillRect(-r * 1.4, cy - r + drop - r * 1.2, r * 2.8, r * 1.3); }
      if (st === 11) { g.fillStyle = c; for (const s of [-1, 1]) g.fillRect(s * r * 1.05 - (s > 0 ? r * 0.25 : 0), cy - r * 0.2, r * 0.25, r * 1.1); } /* hime cut side locks */ }
    if (st === 7) for (const s of [-1, 1]) { g.fillStyle = s > 0 ? cR : c; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(s * r * 1.15, cy + r * (0.2 + i * 0.45), r * 0.28, r * 0.25, 0, 0, TAU); g.fill(); } } // drills
    if (st === 23) { g.strokeStyle = c; g.lineWidth = 2.4; for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(i * r * 0.24, cy - r * 0.6); g.lineTo(i * r * 0.3, cy - r + Math.max(drop, r * 2)); g.stroke(); } }
    return; }
  // ---- front: scalp
  const top = cy - r * 1.08 - (L.hairVol - 1) * 1.5 - (st === 25 ? 0 : 0), hl = cy - r * (st === 12 ? 0.75 : 0.45);
  if (len === 1) { g.fillStyle = c; g.globalAlpha = 0.55; g.beginPath(); g.ellipse(0, cy - r * 0.35, r * 1.02, r * 0.75, 0, Math.PI, TAU); g.fill(); g.globalAlpha = 1; }
  else if (st === 25) { fill(() => { g.beginPath(); g.moveTo(-r * 0.25, cy - r * 0.6); g.lineTo(-r * 0.18, top - r * 0.55); g.lineTo(r * 0.18, top - r * 0.55); g.lineTo(r * 0.25, cy - r * 0.6); g.closePath(); }); g.fillStyle = dark(c, 0.3); g.globalAlpha = 0.4; g.beginPath(); g.ellipse(0, cy - r * 0.35, r * 1.02, r * 0.75, 0, Math.PI, TAU); g.fill(); g.globalAlpha = 1; }
  else { fill(() => { g.beginPath(); g.moveTo(-r * 1.08 * vol, cy + r * 0.05); g.quadraticCurveTo(-r * 1.15 * vol, top, 0, top - (st === 5 || st === 6 ? 3 : 0)); g.quadraticCurveTo(r * 1.15 * vol, top, r * 1.08 * vol, cy + r * 0.05); g.lineTo(r * 0.95, hl); g.quadraticCurveTo(0, hl - r * 0.35, -r * 0.95, hl); g.closePath(); });
    if (st === 24) { g.strokeStyle = dark(c, 0.35); g.lineWidth = 0.6; for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * r * 0.22, hl); g.lineTo(i * r * 0.18, top + 2); g.stroke(); } }
    if (st === 5 || st === 6 || L.hairTex === 3) { g.strokeStyle = dark(c, 0.25); g.lineWidth = 0.5; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(-r * 0.8 + i * r * 0.23, top + 4 + (i % 2) * 2, 2, 0, Math.PI); g.stroke(); } }
    if (st === 8) fill(() => { g.beginPath(); g.ellipse(0, cy - r * 0.45, r * 1.15 * vol, r * 0.75, 0, Math.PI, TAU); g.closePath(); }); }
  // bangs
  const B = L.bangs; if (len >= 2 && st !== 12 && st !== 25 && B !== 0 && B !== 12) { g.fillStyle = c; const by = cy - r * 0.62, bl = [0, 0.5, 0.42, 0.2, 0.3, 0.3, 0.45, 0.5, 0.5, 0.75, 0.9, 1.05, 0, 0.6][B] * r;
    const strands = (x0, x1, n, d, skew = 0) => fill(() => { g.beginPath(); g.moveTo(x0, by - 2); for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; g.lineTo(x + skew, by + d + (i % 2 ? -2 : 0)); g.lineTo(x0 + (x1 - x0) * (i + 0.5) / n, by + d * 0.6); } g.lineTo(x1, by - 2); g.closePath(); });
    if (B === 1 || B === 13) fill(() => { g.beginPath(); g.rect(-r * 0.92, by - 3, r * 1.84, bl + 3); });
    else if (B === 2) { g.globalAlpha = 0.85; strands(-r * 0.85, r * 0.85, 9, bl); g.globalAlpha = 1; }
    else if (B === 3) { strands(-r * 0.95, -r * 0.08, 3, bl, -2); strands(r * 0.08, r * 0.95, 3, bl, 2); }
    else if (B === 4 || B === 5) { strands(-r * 0.95, r * (B === 4 ? 0.25 : 0.4), 5, bl, -3); }
    else if (B === 6) { strands(-r * 0.9, -r * 0.2, 3, bl); strands(-r * 0.2, r * 0.2, 2, bl * 0.4); strands(r * 0.2, r * 0.9, 3, bl); }
    else if (B === 7) { strands(-r * 0.95, 0, 4, bl * 1.4, -2); strands(0, r * 0.95, 4, bl * 0.5); }
    else if (B === 8) strands(-r * 0.95, r * 0.95, 7, bl, 4);
    else if (B === 9) strands(-r * 0.95, r * 0.95, 7, bl);
    else if (B === 10) { strands(-r * 0.3, r * 1.0, 5, bl, 3); strands(-r * 0.95, -r * 0.3, 3, bl * 0.4); }
    else if (B === 11) strands(-r * 0.98, r * 0.98, 9, bl); }
  if (B === 12 || st === 12) { g.strokeStyle = dark(c, 0.25); g.lineWidth = 0.6; for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * r * 0.25, cy - r * 0.7); g.quadraticCurveTo(i * r * 0.3, top, i * r * 0.15, top + 1); g.stroke(); } }
  // ties: ponytails, twin / side tails, buns, braids, half-up
  const tail = (x, y, w, l, col, braid) => { g.fillStyle = col; if (braid) { for (let i = 0; i < l / (w * 0.9); i++) { g.beginPath(); g.ellipse(x, y + i * w * 0.9, w * 0.55, w * 0.55, 0, 0, TAU); g.fill(); } } else { g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w, y + l * 0.6, x, y + l); g.quadraticCurveTo(x + w, y + l * 0.6, x + w / 2, y); g.closePath(); g.fill(); } if (tipC) { g.fillStyle = tipC; g.beginPath(); g.ellipse(x, y + l * 0.92, w * 0.35, l * 0.1, 0, 0, TAU); g.fill(); } };
  const tl = Math.max(r * 1.4, drop * 0.85);
  if (st === 13) tail(r * 1.05, cy - r * 0.4, r * 0.55, tl, cR); if (st === 14) tail(r * 0.9, cy - r * 1.0, r * 0.55, tl, cR); if (st === 15) tail(r * 1.0, cy + r * 0.4, r * 0.5, tl * 0.8, cR);
  if (st === 16) { tail(-r * 1.15, cy - r * 0.55, r * 0.5, tl, c); tail(r * 1.15, cy - r * 0.55, r * 0.5, tl, cR); } if (st === 17) tail(r * 1.15, cy - r * 0.2, r * 0.55, tl, cR);
  if (st === 20) tail(r * 0.95, cy + r * 0.2, r * 0.45, tl, cR, true); if (st === 21) { tail(-r * 1.0, cy, r * 0.4, tl * 0.8, c, true); }
  if (st === 19 || st === 18) { g.fillStyle = cR; g.beginPath(); g.arc(0, top - r * (st === 19 ? 0.3 : 0.1), r * (st === 19 ? 0.45 : 0.25), 0, TAU); g.fill(); }
  if (st === 22) { g.fillStyle = cR; g.beginPath(); g.ellipse(r * 0.85, cy + r * 0.55, r * 0.42, r * 0.36, 0, 0, TAU); g.fill(); }
  // colour details: mesh, gray, gloss
  if (meshC) { g.strokeStyle = meshC; g.lineWidth = 1.6; for (const x of [-0.45, 0.35]) { g.beginPath(); g.moveTo(x * r, top + 2); g.quadraticCurveTo(x * r * 1.2, cy - r * 0.5, x * r * 1.3, cy - r * 0.2); g.stroke(); } }
  const gray = Math.max(L.gray, L.trait === 10 ? 2 : 0, L.age === 5 ? 2 : L.age === 4 ? 1 : 0); if (gray) { g.strokeStyle = '#dcdce0'; g.lineWidth = 0.4; g.globalAlpha = 0.8; const R = rng(77); for (let i = 0; i < [0, 5, 12, 30][gray]; i++) { const x = (R() - 0.5) * r * 1.8, y = top + 2 + R() * r * 0.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1.5, y + 2.5); g.stroke(); } g.globalAlpha = 1; }
  if (L.hairGloss) { g.strokeStyle = 'rgba(255,255,255,' + [0, 0.12, 0.22, 0.38][L.hairGloss] + ')'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, cy - r * 0.3, r * 0.82, 1.25 * Math.PI, 1.6 * Math.PI); g.stroke(); }
}
function drawHeadAcc(g, L, M, cy, hairC) {
  const r = M.hr, top = cy - r * 1.08;
  if (L.accHead === 1) { g.fillStyle = '#5a3a2a'; g.beginPath(); g.ellipse(0, top + r * 0.3, r * 1.55, r * 0.28, 0, 0, TAU); g.fill(); g.beginPath(); g.roundRect(-r * 0.85, top - r * 0.55, r * 1.7, r * 0.95, 4); g.fill(); g.fillStyle = '#b03a3a'; g.fillRect(-r * 0.85, top + r * 0.12, r * 1.7, 2.5); }
  if (L.accHead === 2) { g.strokeStyle = '#d04a6a'; g.lineWidth = 2; g.beginPath(); g.arc(0, cy - r * 0.2, r * 1.05, 1.1 * Math.PI, 1.9 * Math.PI); g.stroke(); }
  if (L.accHead === 3 || L.accHead === 4) { g.fillStyle = '#e0c060'; const h = L.accHead === 3 ? r * 0.55 : r * 0.3; g.beginPath(); g.moveTo(-r * 0.6, top + 3); for (let i = 0; i <= 4; i++) { g.lineTo(-r * 0.6 + i * r * 0.3, top + 3 - (i % 2 ? h * 0.5 : h)); if (i < 4) g.lineTo(-r * 0.45 + i * r * 0.3, top + 3 - h * 0.3); } g.lineTo(r * 0.6, top + 3); g.closePath(); g.fill(); g.fillStyle = '#d04060'; g.beginPath(); g.arc(0, top + 3 - h * 0.55, 1.4, 0, TAU); g.fill(); }
  if (L.accHead === 5) { g.fillStyle = '#f0a0c0'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(r * 0.6 + Math.cos(i * 1.26) * 2.2, top + r * 0.35 + Math.sin(i * 1.26) * 2.2, 1.6, 0, TAU); g.fill(); } }
  if (L.accHair === 1) { g.fillStyle = '#d0304a'; g.beginPath(); g.moveTo(-r * 0.7, top + r * 0.3); g.lineTo(-r * 1.1, top); g.lineTo(-r * 1.1, top + r * 0.6); g.closePath(); g.moveTo(-r * 0.7, top + r * 0.3); g.lineTo(-r * 0.3, top); g.lineTo(-r * 0.3, top + r * 0.6); g.closePath(); g.fill(); }
  if (L.accHair === 2) { g.fillStyle = '#e0e0f0'; g.fillRect(-r * 0.75, top + r * 0.45, r * 0.4, 1.4); g.fillRect(-r * 0.7, top + r * 0.6, r * 0.4, 1.4); }
  if (L.accHair === 3) { g.fillStyle = '#6ac8ff'; g.beginPath(); g.roundRect(r * 0.35, top + r * 0.35, r * 0.45, r * 0.22, 2); g.fill(); }
  if (L.accHair === 4) { g.strokeStyle = '#c0902a'; g.lineWidth = 1; g.beginPath(); g.moveTo(r * 0.3, top + r * 0.2); g.lineTo(r * 1.3, top - r * 0.3); g.stroke(); g.fillStyle = '#d04060'; g.beginPath(); g.arc(r * 1.3, top - r * 0.3, 1.8, 0, TAU); g.fill(); }
}
export { OUTFIT_NAMES };
