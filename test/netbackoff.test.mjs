// Client reconnect policy and REST error handling (client/js/net.js) with fake browser globals.
import test from 'node:test';
import assert from 'node:assert/strict';

test('reconnect backs off exponentially, caps at 60s, gives up, and resets after success', async () => {
  const sockets = []; const timers = [];
  globalThis.location = { protocol: 'https:', host: 'example.test' };
  globalThis.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; sockets.push(this); } send() {} close() {} };
  const realST = globalThis.setTimeout, realSI = globalThis.setInterval;
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; }; globalThis.setInterval = () => 0;
  try {
    const { Net } = await import('../client/js/net.js?backoff');
    const net = new Net(); const ev = []; net.on('*', m => ev.push(m.t)); let gave = 0; net.on('giveup', () => gave++);
    net.connect('tok'); const delays = [];
    for (let i = 0; i < 20 && !gave; i++) { sockets.at(-1).onclose(); const t = timers.pop(); if (!t) break; delays.push(t.ms); t.fn(); }
    assert.equal(gave, 1, 'gives up');
    assert.equal(delays.length, 12);
    assert.ok(delays[0] >= 1700 && delays[0] <= 2300, 'first retry ~2s ' + delays[0]);
    for (let i = 1; i < 5; i++) assert.ok(delays[i] > delays[i - 1], 'grows');
    assert.ok(Math.max(...delays) <= 60000 * 1.15 + 1, 'capped');
    const total = delays.reduce((a, b) => a + b, 0); assert.ok(total > 5 * 60000 && total < 12 * 60000, 'gives up after several minutes: ' + Math.round(total / 1000) + 's');
    // manual retry starts over; a successful open resets the counter
    net.retry(); sockets.at(-1).onopen(); assert.equal(net.fails, 0); sockets.at(-1).onclose(); assert.ok(timers.pop().ms <= 2300);
    // a stale socket closing (already replaced) does not schedule anything
    const before = timers.length; const old = sockets.at(-2); old.onclose?.(); assert.equal(timers.length, before);
  } finally { globalThis.setTimeout = realST; globalThis.setInterval = realSI; delete globalThis.WebSocket; delete globalThis.location; }
});

test('api() turns non-JSON / error answers into readable messages', async () => {
  const { api } = await import('../client/js/net.js?api');
  const realFetch = globalThis.fetch; const answer = (status, body, ct) => { globalThis.fetch = async () => new Response(body, { status, headers: { 'content-type': ct } }); };
  try {
    answer(429, '<html>error code: 1027</html>', 'text/html'); assert.match((await api('/api/login', {})).error, /利用上限.*9:00/);
    answer(500, '<html>Error 1101</html>', 'text/html'); assert.match((await api('/api/login', {})).error, /一時的に利用できません（500）/);
    answer(503, JSON.stringify({ error: '本日のサーバー利用上限に達しました。' }), 'application/json'); assert.match((await api('/api/login', {})).error, /利用上限/);
    answer(200, JSON.stringify({ token: 't', account: 'a' }), 'application/json'); assert.equal((await api('/api/login', {})).token, 't');
    globalThis.fetch = async () => { throw new TypeError('network'); }; assert.match((await api('/api/login', {})).error, /接続できません/);
  } finally { globalThis.fetch = realFetch; }
});
