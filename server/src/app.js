// One Express app. /api = health, info, story, diagram, state and the action endpoints (sync, proposals, campaign, succession, private network, gateways, reset).
// Server state per workspace id (X-Workspace) is one engine per vertical, so one visitor's Reset never touches another's.
// Mock reads generated tables and refuses every write; Live drives the engine. Both are loopback-only with zero outbound calls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { makeHostCheck, makeSameOriginWrites } from './safety.js';
import { createHealth } from './health.js';
import { loadCast, verticalFrom } from './cast.js';
import { defaultMode, modeOf } from './config.js';
import { buildStory } from './story.js';
import { DIAGRAM_NAMES, buildDiagram } from './diagramData.js';
import { InputError } from './errors.js';
import { MOCK_TABLE } from './mockTable.js';
import { createWorkspaces, workspaceFrom } from './workspaces.js';
import { liveState, mockState, runAction, privilegeState } from './service.js';
import { maskDeep } from './mask.js';
import { shelfInfo } from './shelfLink.js';
import { privilegeConfig } from './privilegeConfig.js';
import { createPrivilegeClient, fetchConsoleCert } from './privilegeClient.js';
import { permitHost } from './netguard.js';
import { mapApplications, mapGateways } from './privilegeMap.js';
import { buildAgentGraph, VIEW_IDS } from './agentGraph.js';
import { seedSensorFindings, SENSOR_REAL_MESSAGE } from './sensorFindings.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.WEB_DIST || path.resolve(HERE, '../../web/dist');
const CONFIG = process.env.CUSTOMER_CONFIG || path.resolve(HERE, '../../customer.config.json');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function createApp({ health = createHealth(), configFile = CONFIG, workspaces = createWorkspaces(), table = MOCK_TABLE, webDist = WEB_DIST, env = process.env, proxyHosts = new Set() } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(makeHostCheck(proxyHosts));
  app.use(makeSameOriginWrites(proxyHosts));
  app.use((_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });

  const api = express.Router();
  api.use(express.json({ limit: '32kb' }));
  // Defence in depth: every JSON answer is masked for credential-shaped values, whatever path produced it.
  api.use((_req, res, next) => { const send = res.json.bind(res); res.json = (b) => send(maskDeep(b)); next(); });
  api.use('/health', health.router);
  api.get('/shelf', (_req, res) => { noStore(res); res.json(shelfInfo(env)); });
  const verticalOf = (req) => verticalFrom(req.body?.vertical ?? req.query.vertical);
  const castFor = (req) => loadCast(configFile, verticalOf(req));
  const noStore = (res) => res.set('Cache-Control', 'no-store');
  const ws = (req, res) => { const id = workspaceFrom(req); if (!id) res.status(400).json({ error: 'bad_workspace' }); return id; };
  const bodyOf = (req) => (isObj(req.body) ? req.body : {});
  // Every route the API has, with its methods: a known route called with the wrong method answers 405 + Allow instead of a bare 404.
  const methodsOf = new Map();
  const known = (method, route) => methodsOf.set(route, [...(methodsOf.get(route) || []), method.toUpperCase()]);

  for (const r of ['/story', '/diagram', '/info', '/state', '/agent-graph', '/sensor-findings']) known('get', r);
  known('post', '/mode');
  api.get('/story', (req, res) => { noStore(res); res.json(buildStory(castFor(req), verticalOf(req))); });
  api.get('/diagram', (req, res) => { noStore(res); res.json(buildDiagram(castFor(req), DIAGRAM_NAMES.includes(req.query.name) ? req.query.name : DIAGRAM_NAMES[0])); });
  // Rule 19: the Mock/Real toggle reads this. The server holds the mode; mock and live are always available; privilege (Real in
  // the UI) is available when the AGL_PRIV_* settings are present (owner rule 2026-11-14). The wire value of source is mock|real;
  // the internal modes are mock|live|privilege, and "real" means privilege when it is configured, else live.
  let current = defaultMode();
  let privilegeWorld = null; // the live Privilege mapping, set when the toggle resolves Real to the privilege mode
  const privCfg = () => privilegeConfig(env);
  const realTarget = () => (privCfg().ok ? 'privilege' : 'live');
  const toSource = (m) => (m === 'live' ? 'real' : m === 'privilege' ? 'real' : m);
  const toMode = (s) => (s === 'real' ? realTarget() : s);
  const modeView = () => { const c = privCfg(); return { mode: current, source: toSource(current), realAvailable: true, realReason: c.ok ? null : c.problem }; };
  const infoView = () => ({ ...modeView(), modes: ['mock', 'live', ...(privCfg().ok ? ['privilege'] : [])], simulated: current !== 'privilege', release: '2026-11-02', unverified: true, version: null });
  api.get('/info', (_req, res) => { noStore(res); let version = null; try { version = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8')).version || null; } catch { /* no version */ } res.json({ ...infoView(), version }); });
  // Rule 19: switching is server-side. The body is exactly { source: "mock" | "real" }. Real is resolved at switch time: with the
  // AGL_PRIV_* settings present it opens the live Privilege mode (one read-only console fetch, pinned origin), without them it is
  // the loopback live engine, honestly labelled.
  api.post('/mode', async (req, res) => {
    noStore(res);
    const b = bodyOf(req);
    const next = b.source;
    if (next !== 'mock' && next !== 'real') return res.status(400).json({ error: 'bad_mode', detail: 'source must be exactly "mock" or "real"' });
    if (!Object.keys(b).every((k) => k === 'source')) return res.status(400).json({ error: 'unknown_field', detail: 'the body takes only source' });
    const cfg = privCfg();
    const target = next === 'real' ? (cfg.ok ? 'privilege' : 'live') : 'mock';
    if (next === 'real' && !cfg.ok) { current = 'live'; return res.json({ ...modeView(), note: 'real_without_privilege_settings' }); }
    if (target === 'privilege' && current !== 'privilege') {
      try {
        // The local console serves a self-signed chain whose root is pinned on first use (AGL_PRIV_CA names a PEM to trust
        // instead); either way the lab trusts exactly that chain for this origin and nothing else. A plain-http origin
        // (tests, loopback) needs no certificate.
        // The netguard door for the console host is open only for these two calls and shut again after them, whatever happens.
        const release = permitHost(cfg.host);
        let raw;
        try {
          const ca = cfg.ca || (new URL(cfg.origin).protocol === 'https:' ? await fetchConsoleCert(cfg.host, new URL(cfg.origin).port || 443) : null);
          const client = createPrivilegeClient({ origin: cfg.origin, tenant: cfg.tenant, key: cfg.key, secret: cfg.secret, ca });
          raw = await client.fetchAll();
        } finally { release(); }
        privilegeWorld = { agents: mapApplications(raw), gateways: mapGateways(raw), fetchedAt: new Date().toISOString(), origin: cfg.origin };
      } catch (e) {
        return res.status(502).json({ error: 'console_unreachable', detail: e.detail || 'the Privilege console did not answer' });
      }
    }
    current = target;
    if (target !== 'privilege') privilegeWorld = null;
    return res.json({ ...modeView(), fetchedAt: privilegeWorld?.fetchedAt || null });
  });

  // The state a page reads, from the mode's source. Mock reads a table, Live the workspace's engine, Privilege the engine over the live tenant.
  const loadState = (req, res) => {
    const id = ws(req, res); if (!id) return null;
    noStore(res);
    const mode = modeOf(req.query.mode); if (!mode) { res.status(400).json({ error: 'bad_mode', detail: 'mode must be mock, live or privilege' }); return null; }
    const vertical = verticalOf(req);
    if (mode === 'mock') return { id, mode, vertical, ...mockState(table, vertical, req.query.scenario) };
    if (mode === 'privilege') return { id, mode, vertical, state: privilegeState(id, workspaces, vertical, castFor(req), privilegeWorld) };
    return { id, mode, vertical, state: liveState(id, workspaces, vertical, castFor(req)) };
  };
  api.get('/state', (req, res) => {
    const r = loadState(req, res); if (!r) return;
    const { id, mode, vertical, ...rest } = r;
    return res.json({ mode, vertical, workspace: id, ...rest });
  });
  // Independent of /api/state: sensor findings are neither a source nor a Mock-table field. Mock is an isolated seeded view;
  // only Live (simulated) has proposals. Privilege deliberately never reads a sensor or returns its illustrative data.
  api.get('/sensor-findings', (req, res) => {
    const id = ws(req, res); if (!id) return;
    noStore(res);
    const mode = modeOf(req.query.mode); if (!mode) return res.status(400).json({ error: 'bad_mode', message: 'mode must be mock, live or privilege' });
    if (mode === 'privilege') return res.json({ mode, message: SENSOR_REAL_MESSAGE });
    const vertical = verticalOf(req);
    if (mode === 'mock') return res.json({ mode, vertical, workspace: id, readOnly: true, proposals: [], ...seedSensorFindings(castFor(req), liveState(id, workspaces, vertical, castFor(req)).agents) });
    const engine = workspaces.engine(id, vertical, castFor(req));
    return res.json({ mode, vertical, workspace: id, readOnly: false, ...engine.sensorState() });
  });
  // The cross-platform agent graph: a pure function of the same state the other tabs read (no second inventory). view = risky or one platform; agent = the
  // one in focus (its trail, and its arrows to walk). A bad value is refused with a fixed message that never echoes it.
  api.get('/agent-graph', (req, res) => {
    const r = loadState(req, res); if (!r) return;
    const { view = 'risky', agent } = req.query;
    if (typeof view !== 'string' || !VIEW_IDS.includes(view)) return res.status(400).json({ error: 'bad_view', detail: `view must be one of ${VIEW_IDS.join(', ')}` });
    if (agent !== undefined && (typeof agent !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(agent))) return res.status(400).json({ error: 'bad_agent', detail: 'agent must be an agent id from the inventory' });
    if (agent !== undefined && !(r.state?.agents ?? []).some((a) => a.id === agent)) return res.status(404).json({ error: 'unknown_agent', detail: 'no such agent in the inventory' });
    return res.json({ mode: r.mode, vertical: r.vertical, workspace: r.id, ...buildAgentGraph(r.state, { view, agent: agent ?? null }) });
  });

  // Every write: Live only, strict top-level keys, one trace, hops, and the whole fresh state back. Refusals keep their honest HTTP status.
  const write = (method, route, { op, keys, params }) => {
    known(method, route);
    api[method](route, (req, res, next) => {
      const id = ws(req, res); if (!id) return;
      noStore(res);
      try {
        if (!isObj(req.body)) return res.status(400).json({ error: 'bad_request' });
        const mode = modeOf(req.body.mode);
        if (!mode) return res.status(400).json({ error: 'bad_mode', detail: 'mode must be mock, live or privilege' });
        if (mode === 'mock') return res.status(409).json({ error: 'mock_is_read_only', detail: 'Mock mode only reads tables: switch to Live to act' });
        if (!Object.keys(req.body).every((k) => ['mode', 'vertical', ...keys].includes(k))) return res.status(400).json({ error: 'unknown_field', detail: 'the body carries a field the lab does not take' });
        const vertical = verticalOf(req);
        if (mode === 'privilege' && !privilegeWorld) return res.status(409).json({ error: 'privilege_not_loaded', detail: 'switch to Real again to load the live Privilege inventory' });
        const r = runAction({ ws: id, workspaces, vertical, cast: castFor(req), op, params: params(req), traceparent: req.headers.traceparent, route: { method: method.toUpperCase(), url: `/api${route}` }, privilegeWorld: mode === 'privilege' ? privilegeWorld : null });
        res.set('traceparent', r.traceparent);
        const common = { workspace: id, mode, vertical, hops: r.hops, hopsTruncated: r.hopsTruncated, traceId: r.traceId, state: r.state };
        if (r.outcome.ok) return res.json({ ok: true, result: r.outcome.result, ...common });
        return res.status(r.outcome.status || 400).json({ ok: false, error: r.outcome.code, message: r.outcome.detail, detail: r.outcome.detail, ...common });
      } catch (e) { return next(e); }
    });
  };
  const idParam = (req) => (typeof req.params.id === 'string' ? req.params.id : '');
  const obj = (v) => (isObj(v) ? v : { __bad: 1 });
  write('post', '/sync', { op: 'sync', keys: ['sync'], params: (req) => (req.body.sync === undefined ? {} : obj(req.body.sync)) });
  write('post', '/proposals', { op: 'propose', keys: ['proposal'], params: (req) => obj(req.body.proposal) });
  write('post', '/proposals/:id/decision', { op: 'decide', keys: ['decision'], params: (req) => ({ ...obj(req.body.decision), proposalId: idParam(req) }) });
  write('post', '/proposals/:id/execute', { op: 'execute', keys: ['execute'], params: (req) => ({ ...obj(req.body.execute), proposalId: idParam(req) }) });
  write('post', '/campaign', { op: 'campaign', keys: ['campaign'], params: (req) => obj(req.body.campaign) });
  write('post', '/campaign/items/:id/decision', { op: 'itemDecision', keys: ['decision'], params: (req) => ({ ...obj(req.body.decision), itemId: idParam(req) }) });
  write('post', '/custodians/depart', { op: 'depart', keys: ['depart'], params: (req) => obj(req.body.depart) });
  write('post', '/provider/change', { op: 'providerChange', keys: ['change'], params: (req) => obj(req.body.change) });
  write('put', '/org/onboarding', { op: 'onboarding', keys: ['onboarding'], params: (req) => obj(req.body.onboarding) });
  write('put', '/private-network/tenant', { op: 'privateTenant', keys: ['tenant'], params: (req) => obj(req.body.tenant) });
  // The connection fields sit beside the actor in the body; the engine takes them as a nested object.
  const connParams = (req, extra = {}) => { const b = obj(req.body.connection); const { actor, ...fields } = b; return { actor, connection: fields, ...extra }; };
  write('post', '/private-network/connections', { op: 'addConnection', keys: ['connection'], params: (req) => connParams(req) });
  write('put', '/private-network/connections/:id', { op: 'updateConnection', keys: ['connection'], params: (req) => connParams(req, { connectionId: idParam(req) }) });
  write('post', '/private-network/connector/poll', { op: 'poll', keys: ['poll'], params: (req) => obj(req.body.poll) });
  write('post', '/gateways/:id/actions', { op: 'gateway', keys: ['action'], params: (req) => ({ gatewayId: idParam(req), action: obj(req.body.action) }) });

  // Reset clears this workspace's engines (requests, grants, receipts, platform state, outbox, audit, the clock) and nothing else.
  known('post', '/reset');
  api.post('/reset', (req, res) => { const id = ws(req, res); if (!id) return; noStore(res); workspaces.reset(id); return res.json({ reset: 'ok', workspace: id }); });
  known('get', '/shelf');
  for (const [route, methods] of methodsOf) api.all(route, (_req, res) => res.set('Allow', [...new Set(methods)].join(', ')).status(405).json({ error: 'method_not_allowed' }));
  api.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  app.use('/api', api);
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    // Files are served only when they exist (a dotfile such as /.env is never served); a miss falls through to the fixed JSON 404 below.
    app.use(express.static(webDist, { dotfiles: 'ignore', index: false, redirect: false }));
    // The page is the answer for ROUTES only: a path whose segments carry no dot at all (so no file extension and no dotfile). /api and everything under it never gets here: the API router above answers it. A missing file
    // (/assets/nope.js, /favicon.ico, /robots.txt, /foo.map, /.env) is a fixed JSON 404, never the page. The page's own routes take GET and HEAD only: any other method
    // on "/" answers 405 with Allow, like a known API route.
    const isPageRoute = (p) => !p.includes('.');
    app.all(/^\/.*/, (req, res, next) => {
      if (!isPageRoute(req.path)) return next();
      if (req.method === 'GET' || req.method === 'HEAD') return res.sendFile(path.join(webDist, 'index.html'));
      if (req.path === '/') return res.set('Allow', 'GET, HEAD').status(405).json({ error: 'method_not_allowed' });
      return next();
    });
  }
  // The last two handlers catch everything that is left, for every method and every path: Express's default answers ("Cannot POST /<path>", or an
  // HTML stack trace with file paths) would echo the path the visitor typed, which may be a token. Fixed JSON, no path.
  app.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = Number(err?.status || err?.statusCode);
    if (err instanceof InputError) return res.status(err.status).json({ error: err.code, detail: err.message }); // the message is fixed text, never the caller's input
    if (status === 413) return res.status(413).json({ error: 'payload_too_large' });
    if (status >= 400 && status < 500) return res.status(status).json({ error: 'bad_request' });
    return res.status(500).json({ error: 'internal_error' });
  });
  return app;
}

export function startHttpServer({ port, host, app = createApp() } = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => resolve({ server, url: `http://${host}:${server.address().port}/` }));
    server.once('error', reject);
  });
}
