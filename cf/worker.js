// ABYSS : ETERNAL FRONTIER — Cloudflare Worker entry.
// Static files (client/ + shared/, built into dist/) are served by Workers Static Assets without running this
// code. Only /api/*, /ws and /healthz reach the Worker; everything stateful goes to ONE Durable Object ("main")
// that holds the whole World, exactly like the single Node process on Render.
export { WorldDO } from './world-do.js';

const QUOTA_MSG = '本日のサーバー利用上限に達しました。毎日 日本時間 9:00 に回復します。';
const BUSY_MSG = 'サーバーが一時的に利用できません。しばらくしてから再試行してください。';
const isQuota = e => /limit|exceed|quota|daily/i.test(String(e?.message || e));

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/healthz') return Response.json({ ok: true });
    if (url.pathname !== '/ws' && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    // test Worker only: pretend the Durable Object quota is used up, to check what players see
    if (env.TEST_MODE === '1' && url.searchParams.get('simulate') === 'quota') return fail(url, new Error('Durable Objects free tier daily limit exceeded (simulated)'));
    try { return await env.WORLD.get(env.WORLD.idFromName('main')).fetch(req); }
    catch (e) { console.error('[worker] durable object call failed:', e?.message || e); return fail(url, e); }
  },
};
// Always answer with something the client understands (JSON for /api, a plain status for /ws — the client then backs off).
function fail(url, e) {
  const quota = isQuota(e), status = quota ? 429 : 503;
  if (url.pathname === '/ws') return new Response(quota ? QUOTA_MSG : BUSY_MSG, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60' } });
  return Response.json({ error: quota ? QUOTA_MSG : BUSY_MSG, quota }, { status, headers: { 'retry-after': '60' } });
}
