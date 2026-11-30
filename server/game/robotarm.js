// ロボットアーム (weapon type 107): the arms' channelled front beam (special action and the フロントビーム skill) and the
// grab of the third combo step. Damage goes through the normal server pipeline (meleeHit → dealDamage); the beam is a straight
// line from the player in the facing direction that walls do not stop, re-aimed every tick while the player keeps moving.
import { meleeHit } from './skillExec.js';
import { applyStatus } from './combat.js';
import { RA_BEAM } from '../../shared/data/robotarm.js';

export function armBeam(z, a, o, now) {
  const charge = o.charge ?? RA_BEAM.charge, dur = o.dur ?? RA_BEAM.dur, every = RA_BEAM.every, l = o.l ?? RA_BEAM.l, w = o.w ?? RA_BEAM.w;
  if (a.autoAim) { const t = a.lockTarget(z, true); if (t) a.facing = Math.atan2(t.y - a.y, t.x - a.x); }
  const act = { type: 'armbeam', t0: now, until: now + charge + dur, moveMul: 0.6 }; a.action = act;
  const el = o.el || a.weaponEl || null; // no element: the arms' own blue energy
  z.fx({ t: 'armbeam', id: a.id, c: charge, d: dur, l, w, e: el || 'phys' });
  for (let t = charge; t < charge + dur; t += every) z.schedule(now + t, () => {
    if (a.action !== act || a.dead) return;
    if (t === charge) z.shake?.(3);
    meleeHit(z, a, { s: 'beam', l, w }, { m: o.m ?? RA_BEAM.m, st: 1, ...(el ? { el } : {}), isSkill: o.isSkill ? 1 : 0, noFx: 1 }, z.now);
  });
  z.schedule(now + charge + dur, () => { if (a.action === act) a.action = null; });
}
// 両腕掴み: small enemies are held for a moment; bosses, elites and players only take the damage
export function armGrab(z, a, hits, ms, now) { for (const t of hits || []) if (t.kind === 'monster' && !t.boss && !t.elite && !(t.mass > 2)) applyStatus(z, a, t, ['bind', 1, ms], now); }
