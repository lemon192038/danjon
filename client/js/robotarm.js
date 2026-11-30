// ロボットアーム: two mechanical arms floating behind the player, each with its own animation (idle bob, tilt while moving,
// stretched back on dash, spread up on jump, forward when hit, the 4-step combo), and the front beam effect.
// Everything is drawn from what every client already receives (facing, attack step, action, flags, fx), so other players
// see the same arms and beams. Rarity changes the plating, the glow colour and the claw count.
import { RARITIES, ELEMENT_COLORS } from '/shared/constants.js';
const TAU = Math.PI * 2;
const lerp = (a, b, k) => a + (b - a) * k;

// where each arm wants to be (relative to the player's feet) and where it points
function target(e, now, k) {
  const f = e.facing || 0, fx = Math.cos(f), fy = Math.sin(f), side = k ? 1 : -1, sx = -fy * side, sy = fx * side;
  const bob = Math.sin(now / 420 + k * 1.7) * 1.6; let x = -fx * 6 + sx * 10, y = -14 - fy * 3 + sy * 4 + bob, a = -Math.PI / 2 + side * 0.35, open = 0.4, front = false;
  const moving = Math.hypot(e.vx || 0, e.vy || 0) > 0.02;
  if (moving) { x -= fx * 3; a += Math.sign(Math.cos(f)) * 0.35; } // lean with the movement
  if (e.dodgeAt && now - e.dodgeAt < 320) { x = -fx * 16 + sx * 7; y = -12 - fy * 10 + sy * 3; a = f + Math.PI; } // dash: stretched backwards
  if (e.flags & 32) { x = sx * 13; y = -30 + bob; a = -Math.PI / 2 + side * 0.6; open = 0.8; } // jump: spread upwards
  if (e.flash && now - e.flash < 220) { x = fx * 10 + sx * 6; y = -12 + fy * 6; a = f; front = true; } // hit: arms jump in front
  const at = e.atk; if (at && now - at.t0 < at.dur) { const p = Math.min(1, (now - at.t0) / at.dur), sw = Math.min(1, p * 2.4); front = true;
    if (at.step === 0 || at.step === 1) { if ((at.step === 0) === (k === 1)) { const reach = Math.sin(Math.min(1, p * 1.6) * Math.PI); x = fx * (6 + 18 * reach) + sx * (12 - 22 * sw); y = -12 + fy * (6 + 18 * reach) + sy * (12 - 22 * sw) * 0.6; a = f - side * (0.9 - sw * 1.8); open = 1 - sw * 0.6; } }
    else if (at.step === 2) { const c = Math.min(1, p * 2); x = fx * 18 + sx * (14 - 9 * c); y = -12 + fy * 18 + sy * (14 - 9 * c) * 0.6; a = f + side * (0.6 - c * 0.6) * -1; open = 1 - c; }
    else { if (p < 0.45) { const u = p / 0.45; x = fx * 8 + sx * 9; y = -16 - 18 * u + fy * 8; a = -Math.PI / 2; open = 0.2; } else { const d = Math.min(1, (p - 0.45) / 0.15); x = fx * 16 + sx * 6; y = -34 + 26 * d + fy * 14; a = Math.PI / 2 * d + f * (1 - d); open = 0.1; } } }
  if (e.act === 'armbeam' || (e.beam && now < e.beam.end)) { x = fx * 10 + sx * 5; y = -12 + fy * 10 + sy * 3; a = f; open = 1; front = true; } // firing form
  return { x, y, a, open, front };
}
function plating(wr) { return wr >= 6 ? ['#f0d880', '#8a7030'] : wr >= 4 ? ['#e0e8ff', '#5a6a98'] : wr >= 3 ? ['#d0dcf0', '#4e6088'] : ['#c8d4e8', '#3c4a66']; }
function drawArm(g, s, wr, glow, now, k) {
  const [lt, dk] = plating(wr); g.save(); g.translate(s.x, s.y); g.scale(1.35, 1.35);
  g.globalAlpha *= 0.35; g.fillStyle = glow; g.beginPath(); g.ellipse(0, 6, 3.5, 1.4, 0, 0, TAU); g.fill(); g.globalAlpha /= 0.35; // hover thruster
  g.rotate(s.a); if (wr >= 5) { g.shadowColor = glow; g.shadowBlur = 5; }
  g.fillStyle = dk; g.fillRect(-6, -3, 8, 6); g.fillStyle = lt; g.fillRect(-6, -3, 8, 2); // housing
  g.fillStyle = dk; g.beginPath(); g.arc(-6, 0, 2.6, 0, TAU); g.fill(); // joint
  g.fillStyle = glow; g.fillRect(-3, -1, 2, 2); // core light
  const n = wr >= 6 ? 4 : 3, op = 0.25 + s.open * 0.55; g.strokeStyle = lt; g.lineWidth = 1.3;
  for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5) * 2 * op; g.beginPath(); g.moveTo(2, t * 2); g.lineTo(5, t * 4); g.lineTo(8, t * 3.2 + (t < 0 ? 1 : -1) * 0.8); g.stroke(); } // claws
  if (wr >= 4) { g.fillStyle = glow; g.fillRect(-5, -4, 1, 1); g.fillRect(-1, -4, 1, 1); }
  g.restore();
}
// layer 'back' before the body, 'front' after it; arms that attack or shield are drawn in front
export function drawArms(g, e, d, now, layer) {
  const wr = d.wr || 1, glow = RARITIES[wr]?.color || '#60c8ff';
  e.arms ||= [{ x: -10, y: -14, a: -1.9, open: 0.4 }, { x: 10, y: -14, a: -1.2, open: 0.4 }];
  if (layer === 'back') { const dt = Math.min(100, now - (e.armT || now)); e.armT = now; const kk = 1 - Math.exp(-dt / 55);
    for (let k = 0; k < 2; k++) { const t = target(e, now, k), s = e.arms[k]; s.x = lerp(s.x, t.x, kk); s.y = lerp(s.y, t.y, kk); let da = t.a - s.a; da = Math.atan2(Math.sin(da), Math.cos(da)); s.a += da * kk; s.open = lerp(s.open, t.open, kk); s.front = t.front || s.y > -8; } }
  for (let k = 0; k < 2; k++) { const s = e.arms[k]; if (!!s.front === (layer === 'front')) drawArm(g, s, wr, glow, now, k); }
}
// the front beam: charge between the arms, then a thick beam along the player's facing, sparks and smoke at the end
export function drawArmBeam(R, g, f, ox, oy, now) {
  const e = f.ent; if (!e) return; const t = now - f.t0, a = e.facing || 0, ca = Math.cos(a), sa = Math.sin(a);
  const x = e.x + ox + ca * 14, y = e.y + oy - 12 + sa * 10; const col = f.e && f.e !== 'phys' ? ELEMENT_COLORS[f.e] || '#60c8ff' : '#58b4ff';
  e.beam = { end: f.t0 + f.c + f.d };
  g.save();
  if (t < f.c) { const p = t / f.c; g.globalAlpha = 0.5 + p * 0.5; g.fillStyle = col; g.beginPath(); g.arc(x, y, 2 + p * 6, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 1 + p * 3, 0, TAU); g.fill();
    if (Math.random() < 0.6) { const r = 16, q = Math.random() * TAU; R.part(x + Math.cos(q) * r, y + Math.sin(q) * r, col, 6, 180); } }
  else if (t < f.c + f.d) { const p = (t - f.c) / f.d, fl = 0.85 + Math.sin(now / 30) * 0.15, w = f.w * (p < 0.1 ? p / 0.1 : p > 0.9 ? (1 - p) / 0.1 : 1);
    g.translate(x, y); g.rotate(a); g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.35 * fl; g.fillStyle = col; g.fillRect(0, -w * 0.8, f.l, w * 1.6);
    g.globalAlpha = 0.75 * fl; g.fillRect(0, -w * 0.45, f.l, w * 0.9);
    g.globalAlpha = 0.95; g.fillStyle = '#ffffff'; g.fillRect(0, -w * 0.18, f.l, w * 0.36);
    g.globalAlpha = 0.8; g.fillStyle = col; g.beginPath(); g.arc(0, 0, w * 0.75 * fl, 0, TAU); g.fill(); // muzzle flash
    if (Math.random() < 0.5) R.part(x + ca * Math.random() * f.l, y + sa * Math.random() * f.l, col, 30, 260); }
  else if (!f.smoke) { f.smoke = 1; for (let i = 0; i < 10; i++) { R.part(x, y, i % 2 ? '#9aa0aa' : '#ffd080', 25, 600, true); } }
  g.restore(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}
