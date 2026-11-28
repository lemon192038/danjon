// ABYSS : ETERNAL FRONTIER — Cloudflare Worker entry.
// Static files (client/ + shared/, built into dist/) are served by Workers Static Assets without running this
// code. Only /api/*, /ws and /healthz reach the Worker; everything stateful goes to ONE Durable Object ("main")
// that holds the whole World, exactly like the single Node process on Render.
export { WorldDO } from './world-do.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/healthz') return Response.json({ ok: true });
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/')) return env.WORLD.get(env.WORLD.idFromName('main')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};
