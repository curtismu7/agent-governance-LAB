// The console host is reachable only while Real is being loaded: the netguard door for it is opened around the console fetch (app.js
// POST /api/mode) and shut again after it, so in Mock and in Live the console host is refused and recorded like any other host.
// Runs under the REAL runtime netguard (src/netguard.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createApp, startHttpServer } from '../src/app.js';
import { allowedHosts, installNetguard } from '../src/netguard.js';

const TEN = '0123abcd-0123-4abc-8abc-0123456789ab';
const HOST = 'console.lab.example';
const guard = installNetguard();

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
const post = (url, path, body) => fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: url.replace(/\/$/, '') }, body: JSON.stringify(body) });
const consoleTry = (port) => fetch(`https://${HOST}:${port}/`, { signal: AbortSignal.timeout(3000) }).then(() => 'reached', (e) => String(e.message));

async function withLab(mode, fn) {
  const port = await freePort(); // nothing listens here: a call that is let through ends in a refused connection on loopback, never on the network
  const env = { AGL_PRIV_CONSOLE_URL: `https://${HOST}:${port}`, AGL_PRIV_TENANT: TEN, AGL_PRIV_API_KEY: 'test-key-1234', AGL_PRIV_API_SECRET: 'test-secret-5678' };
  const was = process.env.AGL_LAB_MODE; process.env.AGL_LAB_MODE = mode;
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app: createApp({ env }) });
  if (was === undefined) delete process.env.AGL_LAB_MODE; else process.env.AGL_LAB_MODE = was;
  try { await fn(url, port); } finally { await new Promise((r) => server.close(r)); }
}

for (const mode of ['mock', 'live']) {
  test(`${mode}: with usable Real settings the console host is still refused and recorded, and nothing is permitted`, async () => {
    await withLab(mode, async (url, port) => {
      guard.attempts.length = 0;
      assert.deepEqual(allowedHosts(), [], 'no door is open at start');
      assert.equal((await (await fetch(`${url}api/info`)).json()).mode, mode);
      assert.match(await consoleTry(port), /network blocked/, 'the console host is blocked');
      assert.ok(guard.attempts.includes(`fetch:${HOST}`), 'and recorded');
      guard.attempts.length = 0;
      // The lab itself works in this mode with zero attempts.
      const st = await fetch(`${url}api/state?mode=${mode}&vertical=finance`);
      assert.equal(st.status, 200);
      if (mode === 'live') assert.equal((await post(url, 'api/sync', { mode: 'live', vertical: 'finance' })).status, 200);
      assert.deepEqual(guard.attempts, [], `a ${mode} session makes zero outbound attempts`);
    });
  });
}

test('real: the console host is permitted only while the console is fetched; afterwards it is refused again', async () => {
  await withLab('mock', async (url, port) => {
    guard.attempts.length = 0;
    const r = await post(url, 'api/mode', { source: 'real' });
    assert.equal(r.status, 502, 'nothing listens on the console port, so the console is unreachable');
    assert.equal((await r.json()).error, 'console_unreachable');
    assert.deepEqual(guard.attempts, [], 'the netguard let the console host through (the failure is the refused connection, not the guard)');
    assert.deepEqual(allowedHosts(), [], 'the door is shut again, also after a failure');
    assert.match(await consoleTry(port), /network blocked/);
    assert.ok(guard.attempts.includes(`fetch:${HOST}`));
    guard.attempts.length = 0;
    // Switching to Mock afterwards changes nothing about the door.
    assert.equal((await post(url, 'api/mode', { source: 'mock' })).status, 200);
    assert.deepEqual(allowedHosts(), []);
  });
});
