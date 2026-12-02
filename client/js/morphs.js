// TRANSFORMATION state on the client: which form an entity shows (from its flags) and the transform transition.
// The look itself (wings, auras, spirits… around the always-visible character) is in client/js/morphfx.js.
import { MORPH_BY_ID } from '/shared/data/morph.js';
export const morphOf = (d, flags) => { const ti = (flags >> 21) & 31; const T = ti ? MORPH_BY_ID[86 + ti] : null; if (!T) return null; const st = (flags >> 16) & 3; const si = (flags >> 18) & 7; return { T, st, sp: T.species[si] || T.species[0] }; };
// transition: a burst of theme-coloured particles and a crossfade over ~450ms (start/finish/revert)
export const TRANS_MS = 450;
export function transitionAlpha(e, now) { const t = e.mTrans; if (!t) return null; const p = (now - t.t0) / TRANS_MS; if (p >= 1) { e.mTrans = null; return null; } return { p, from: t.from, to: t.to }; }
