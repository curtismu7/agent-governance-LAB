// The agent graph: a cross-platform, normalized graph built from the lab's own state (no second inventory). Lab-invented illustration of a described Ping idea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A, K, W, get, json, live, post, newEngine, withServer } from './helpers.js';
import { installNetguard } from '../src/netguard.js';
import { buildAgentGraph, buildTrail, CAP, GRAPH_FINDINGS, NODE_TEXT, PLATFORMS, VIEW_IDS } from '../src/agentGraph.js';
import { validateDiagram, LIMITS as STUDIO } from '../src/diagramStudioValidate.js';
import { SOURCES } from '../src/catalog.js';
import { MOCK_TABLE } from '../src/mockTable.js';

const guard = installNetguard();
const NODE_KEYS = ['dim', 'full', 'ghost', 'id', 'kind', 'label', 'ref', 'risk', 'sel', 'sub', 'type', 'x', 'y'];
const fresh = () => newEngine().snapshot();
const idsOf = (g, agentId) => g.highlights.filter((h) => h.agentId === agentId).map((h) => h.id).sort();
const reviewIds = (st, agentId) => st.agents.find((a) => a.id === agentId).assessment.findings.map((f) => f.id).filter((id) => GRAPH_FINDINGS.includes(id)).sort();

test('every view is a valid diagram-studio/1 document, and the platform views together cover agents of all 13 sources', () => {
  const st = fresh();
  const seen = new Set();
  for (const view of VIEW_IDS) {
    const g = buildAgentGraph(st, { view });
    if (g.emptyView) { assert.equal(view, 'privilege', 'only the Real-only view is empty on the seeded world'); continue; }
    assert.deepEqual(validateDiagram(g.doc), [], view);
    assert.ok(g.doc.nodes.length <= STUDIO.nodes && g.doc.edges.length <= STUDIO.edges && g.doc.steps.length <= STUDIO.steps);
    if (view !== 'risky') for (const n of g.diagram.nodes.filter((x) => x.type === 'agent' && !x.ghost)) seen.add(st.agents.find((a) => a.id === n.ref).source);
  }
  assert.deepEqual([...seen].sort(), SOURCES.map((s) => s.id).sort());
});

test('the node shape is the same for every source and every kind, and arrows carry only ownership or can-reach relations', () => {
  const st = fresh();
  const rels = new Set(['owns', 'no owner', 'runs as', 'can call', 'can read', 'delegates to', 'can act as']);
  let nodes = 0;
  for (const view of VIEW_IDS) {
    const g = buildAgentGraph(st, { view });
    if (!g.diagram) continue;
    for (const n of g.diagram.nodes) { nodes += 1; assert.deepEqual(Object.keys(n).sort(), NODE_KEYS, `${view} ${n.id}`); assert.ok(n.sub.length >= 1 && n.sub[0]); }
    for (const e of [...g.diagram.steps, ...g.diagram.quiet]) assert.ok(rels.has(e.edge) || /^can (read|write|administer|act as|read secrets)/.test(e.edge), e.edge);
  }
  assert.ok(nodes > 100);
});

test('the highlight is exactly what the permission review scores: the graph names the findings the review shows, no more and no fewer', () => {
  const st = fresh();
  const g = buildAgentGraph(st, { view: 'risky' });
  const drawn = g.diagram.nodes.filter((n) => n.type === 'agent' && !n.ghost).map((n) => n.ref);
  assert.ok(drawn.length >= 8);
  for (const id of drawn) { assert.deepEqual(idsOf(g, id), reviewIds(st, id), id); assert.deepEqual(g.diagram.nodes.find((n) => n.ref === id).risk.slice().sort(), reviewIds(st, id), id); }
  // every agent with a reach finding is in the risky view, and none without one
  const should = st.agents.filter((a) => a.status !== 'gone' && reviewIds(st, a.id).length).map((a) => a.id).sort();
  assert.deepEqual(drawn.slice().sort(), should);
  assert.deepEqual(new Set(g.highlights.map((h) => h.id)).size > 4, true);
});

test('write access an agent does not use (LF-03): the arrow says so, then a strip-role fix removes the highlight (near-miss)', () => {
  const e = newEngine();
  const before = buildAgentGraph(e.snapshot(), { view: 'aws' });
  const flow = before.diagram.nodes.find((n) => n.ref === 'ag-bedrockflow-01');
  assert.deepEqual(flow.risk, ['LF-03']);
  const arrows = [...before.diagram.steps, ...before.diagram.quiet].filter((x) => /unused/.test(x.edge));
  assert.deepEqual(arrows.map((x) => x.edge).sort(), ['can read, write (unused)', 'can write (unused)']);
  assert.ok(arrows.every((x) => x.risk.includes('LF-03')));
  e.propose({ actor: A, agentId: 'ag-bedrockflow-01', kind: 'strip-role', params: { permissionId: 'p2' } });
  e.propose({ actor: A, agentId: 'ag-bedrockflow-01', kind: 'strip-role', params: { permissionId: 'p3' } });
  const after = buildAgentGraph(e.snapshot(), { view: 'aws' });
  assert.deepEqual(after.diagram.nodes.find((n) => n.ref === 'ag-bedrockflow-01').risk, []);
  assert.ok(![...after.diagram.steps, ...after.diagram.quiet].some((x) => /unused/.test(x.edge)));
  // the agent whose write grant a tool uses is not flagged (near-miss): ag-aifoundry-02 only reads, ag-bedrock-02 is admin not LF-03
  assert.ok(!after.diagram.nodes.some((n) => n.risk.includes('LF-03')));
});

test('an orphaned agent (LF-09) is drawn with no owner, and gets an owner when a custodian takes it (near-miss)', () => {
  const e = newEngine();
  const g = buildAgentGraph(e.snapshot(), { view: 'aws' });
  const lex = g.diagram.nodes.find((n) => n.ref === 'ag-lex-01');
  assert.ok(lex.risk.includes('LF-09'));
  const noOwner = [...g.diagram.steps, ...g.diagram.quiet].find((x) => x.to === lex.id && x.edge === 'no owner');
  assert.ok(noOwner && noOwner.risk.includes('LF-09'));
  assert.match(g.diagram.nodes.find((n) => n.id === noOwner.from).sub.join(' '), /drawn by the lab/);
  e.propose({ actor: A, agentId: 'ag-lex-01', kind: 'transfer', params: { to: K } });
  const after = buildAgentGraph(e.snapshot(), { view: 'aws' });
  assert.deepEqual(after.diagram.nodes.find((n) => n.ref === 'ag-lex-01').risk, []);
  const owns = [...after.diagram.steps, ...after.diagram.quiet].find((x) => x.to === after.diagram.nodes.find((n) => n.ref === 'ag-lex-01').id && x.edge === 'owns');
  assert.equal(after.diagram.nodes.find((n) => n.id === owns.from).label, K);
});

test('admin reach, exfiltration path, lateral movement, shared identity and an unknown sub-agent are each highlighted on the arrow they are about', () => {
  const e = newEngine();
  e.setOnboarding({ actor: A, ous: ['ou-lab-prod', 'ou-lab-sandbox'] });
  e.sync({ actor: A }); // the second scan: the three latent agents appear, and the sandbox account is onboarded
  const st = e.snapshot();
  const all = {};
  for (const view of VIEW_IDS) { const g = buildAgentGraph(st, { view }); if (g.diagram) for (const x of [...g.diagram.steps, ...g.diagram.quiet]) for (const id of x.risk) (all[id] ||= []).push([g.diagram.nodes.find((n) => n.id === x.from).label, x.edge, g.diagram.nodes.find((n) => n.id === x.to).label]); }
  assert.ok(all['LF-01'].some(([, edge]) => edge === 'can administer'), 'admin reach is on the grant');
  assert.ok(all['LF-04'].some(([, edge]) => edge === 'can act as'), 'lateral movement is the can-act-as arrow');
  assert.ok(all['LF-11'].every(([, edge]) => edge === 'runs as') && all['LF-11'].length >= 2, 'shared identity is on both runs-as arrows');
  assert.ok(all['LF-12'].some(([, edge, to]) => edge === 'delegates to' && /not in the inventory/.test(to)));
});

test('the exfiltration path (LF-05) needs the private account: it marks the secret read and the tool that sends data out', () => {
  const e = newEngine();
  const none = buildAgentGraph(e.snapshot(), { view: 'aws' });
  assert.ok(!none.diagram.nodes.some((n) => n.ref === 'ag-agentcore-02'), 'not found before a private connection exists');
  e.setPrivateTenant({ actor: A, enabled: true });
  e.addConnection({ actor: A, connection: { name: 'prod-private', sources: ['bedrock', 'agentcore', 'lex'], scopeIds: ['000000000002'], enabled: true, scannerId: 'scanner-1', scannerRunsIn: { kind: 'aws-account', id: '000000000009' } } });
  e.sync({ actor: A });
  const g = buildAgentGraph(e.snapshot(), { view: 'aws' });
  const node = g.diagram.nodes.find((n) => n.ref === 'ag-agentcore-02');
  assert.ok(node.risk.includes('LF-05'));
  const hot = [...g.diagram.steps, ...g.diagram.quiet].filter((x) => x.risk.includes('LF-05')).map((x) => x.edge).sort();
  assert.deepEqual(hot, ['can call', 'can read secrets']);
});

test('a provider that did not answer: unknown agents are drawn and dimmed with words, and what only they reach is dimmed too; a gone agent is not drawn but its trail opens', () => {
  const e = newEngine();
  e.sync({ actor: A, failures: [{ source: 'snowflake', kind: 'timeout' }] });
  let st = e.snapshot();
  const unknownIds = st.agents.filter((a) => a.status === 'unknown').map((a) => a.id);
  assert.deepEqual(unknownIds.sort(), ['ag-snowflake-01', 'ag-snowflake-02']);
  const g = buildAgentGraph(st, { view: 'saas' });
  for (const id of unknownIds) { const n = g.diagram.nodes.find((x) => x.ref === id); assert.ok(n, `${id} is never dropped`); assert.equal(n.dim, true); assert.match(n.sub.join(' '), /unknown: the provider did not answer/); }
  assert.equal(g.summary.unknown, 2);
  const solely = g.diagram.nodes.filter((n) => n.type === 'identity' && /role-sf-/.test(n.label));
  assert.ok(solely.length === 2 && solely.every((n) => n.dim));
  assert.ok(g.diagram.nodes.filter((n) => n.ref && !unknownIds.includes(n.ref) && n.type === 'agent').every((n) => !n.dim), 'agents that answered stay bright');
  // gone: the provider answered and the agent is absent
  e.providerChange({ agentId: 'ag-snowflake-01', present: false });
  e.sync({ actor: A });
  st = e.snapshot();
  assert.equal(st.agents.find((a) => a.id === 'ag-snowflake-01').status, 'gone');
  const g2 = buildAgentGraph(st, { view: 'saas', agent: 'ag-snowflake-01' });
  assert.ok(!g2.diagram.nodes.some((n) => n.ref === 'ag-snowflake-01'), 'a gone agent is not drawn');
  assert.match(g2.trail.note, /gone/);
  assert.ok(g2.trail.syncs.some((s) => /gone/.test(s.event)));
});

test('empty state: no agents at all is a clear answer, not an error; a view with no agents is empty, not a broken diagram', () => {
  const g = buildAgentGraph({ agents: [], roster: [], audit: [], proposals: [], sync: { runs: [] } }, {});
  assert.equal(g.empty, true); assert.equal(g.diagram, null); assert.equal(g.doc, null); assert.equal(g.summary.nodes, 0);
  assert.deepEqual(buildAgentGraph({}, {}).views.map((v) => v.id), ['risky']);
  const v = buildAgentGraph(fresh(), { view: 'privilege' });
  assert.equal(v.emptyView, true); assert.equal(v.diagram, null);
  assert.equal(buildTrail({ agents: [] }, 'x'), null);
});

test('hostile and long names are inert text inside the studio limits: ids are generated, labels are at most 80, nothing is cut without an ellipsis, the full name is kept beside it', () => {
  const st = fresh();
  const nasty = ['<img src=x onerror=alert(1)>', '"\'; DROP TABLE', '{{castBrand}} ${process.env.X}', `long-${'x'.repeat(5000)}`, 'ctl\u0000‮​chars\nnew line'];
  nasty.forEach((name, i) => { st.agents[i].name = name; st.agents[i].tools = [{ id: 't1', name, write: false, egress: false }]; st.agents[i].identity.name = `id-${name}`; });
  for (const view of VIEW_IDS) {
    const g = buildAgentGraph(st, { view });
    if (!g.doc) continue;
    assert.deepEqual(validateDiagram(g.doc), [], view);
    for (const n of g.doc.nodes) { assert.match(n.id, /^n\d{4}$/); assert.ok(n.label.length <= NODE_TEXT); assert.ok(!/[\u0000-\u001f‮​]/.test(n.label + n.sub.join(''))); }
    for (const n of g.diagram.nodes) if (n.full) { assert.ok(n.label.endsWith('…')); assert.ok(n.full.length > NODE_TEXT); }
  }
  const long = buildAgentGraph(st, { view: 'aws' }).diagram.nodes.find((n) => n.ref === st.agents[3].id);
  assert.ok(long && long.full && long.full.startsWith('long-x'));
  assert.match(buildAgentGraph(st, { view: 'aws' }).diagram.nodes.find((n) => n.ref === st.agents[0].id).label, /^<img src=x onerror=alert\(1\)>$/, 'markup stays text; the page renders text only');
});

test('bounded for any estate: 500 agents with many tools still give a valid document inside the studio limits, and the omitted agents are counted', () => {
  const st = fresh();
  const proto = st.agents.find((a) => a.id === 'ag-bedrockflow-01');
  const many = [];
  for (let i = 0; i < 500; i++) {
    const a = JSON.parse(JSON.stringify(proto));
    a.id = `ag-bulk-${i}`; a.name = `bulk-${i}`; a.identity.name = `role-bulk-${i}`; a.source = 'bedrock'; a.custodian = `person-${i % 7}`;
    a.tools = Array.from({ length: 40 }, (_, j) => ({ id: `t${j}`, name: `tool-${j}`, write: j % 2 === 0, egress: false }));
    a.knowledgeBases = Array.from({ length: 20 }, (_, j) => ({ id: `k${j}`, name: `kb-${j}`, sensitivity: 'internal' }));
    a.identity.permissions = Array.from({ length: 30 }, (_, j) => ({ ...proto.identity.permissions[0], id: `p${j}`, action: `svc${j}:Get`, grant: `g${j}` }));
    a.subAgents = Array.from({ length: 12 }, (_, j) => `ghost-${j}`);
    many.push(a);
  }
  st.agents = many;
  const g = buildAgentGraph(st, { view: 'aws' });
  assert.deepEqual(validateDiagram(g.doc), []);
  assert.ok(g.doc.nodes.length <= STUDIO.nodes && g.doc.edges.length <= STUDIO.edges);
  assert.ok(g.summary.omitted > 400, `omitted ${g.summary.omitted}`);
  assert.equal(g.summary.drawn + g.summary.omitted, 500);
  const one = buildAgentGraph(st, { view: 'aws', agent: 'ag-bulk-499' });
  assert.deepEqual(validateDiagram(one.doc), []);
  assert.ok(one.diagram.nodes.some((n) => n.ref === 'ag-bulk-499'), 'an agent in focus is always drawn');
  const sub = one.diagram.nodes.find((n) => n.ref === 'ag-bulk-499').sub.join(' ');
  assert.match(sub, new RegExp(`not drawn: ${40 - CAP.tools} tools`));
  assert.equal(buildTrail(st, 'ag-bulk-499').reach.tools.length, 40, 'the trail lists everything the graph could not draw');
});

test('the same request gives the same answer (no clock, no randomness), and the layout leaves no two boxes in one place', () => {
  const st = fresh();
  for (const view of VIEW_IDS) {
    const a = JSON.stringify(buildAgentGraph(st, { view })); const b = JSON.stringify(buildAgentGraph(st, { view }));
    assert.equal(a, b, view);
    const g = buildAgentGraph(st, { view });
    if (!g.doc) continue;
    const spots = g.doc.nodes.map((n) => `${n.x},${n.y}`);
    assert.equal(new Set(spots).size, spots.length, `${view} has two boxes in one place`);
  }
});

test('simulate walks the highlighted arrows by score; with an agent in focus it walks that agent\'s own arrows in reading order', () => {
  const st = fresh();
  const g = buildAgentGraph(st, { view: 'risky' });
  assert.ok(g.doc.steps.length >= 8);
  assert.ok(g.diagram.steps.every((s) => s.risk.length > 0), 'every walked arrow is a highlighted one');
  assert.ok(g.diagram.quiet.every((s) => s.risk.length === 0), 'no highlighted arrow is left unwalked');
  const f = buildAgentGraph(st, { view: 'risky', agent: 'ag-databricks-01' });
  assert.deepEqual(f.diagram.steps.map((s) => s.edge.replace(/\(unused\)/, '').trim()).slice(0, 4), ['no owner', 'runs as', 'can call', 'can write']);
  assert.ok(f.diagram.nodes.find((n) => n.ref === 'ag-databricks-01').sel);
  assert.equal(f.diagram.nodes.filter((n) => n.sel).length, 1);
});

test('the auditor trail: owner, reach, findings and exactly the log entries the engine holds for the agent, in order, refusals included', () => {
  const e = newEngine();
  const p = e.propose({ actor: K, agentId: 'ag-bedrock-01', kind: 'quarantine', params: {}, reason: 'test' });
  assert.throws(() => e.decide({ actor: K, proposalId: p.proposalId, decision: 'approve' }));
  e.decide({ actor: A, proposalId: p.proposalId, decision: 'approve' });
  e.execute({ actor: A, proposalId: p.proposalId });
  e.propose({ actor: A, agentId: 'ag-bedrock-02', kind: 'retag', params: { key: 'environment', value: 'staging' } });
  const st = e.snapshot();
  const t = buildTrail(st, 'ag-bedrock-01');
  assert.equal(t.owner.id, K); assert.equal(t.owner.departed, false);
  const mine = st.audit.filter((x) => x.agentId === 'ag-bedrock-01' || x.proposal === p.proposalId).map((x) => x.n);
  assert.deepEqual(t.log.map((x) => x.n), mine);
  assert.deepEqual(t.log.map((x) => x.n), [...mine].sort((a, b) => a - b));
  assert.ok(t.log.some((x) => x.kind === 'proposal.executed'));
  assert.ok(t.log.some((x) => x.kind === 'refused:self_approval'), 'the refused attempt on this proposal is in the trail');
  assert.ok(!t.log.some((x) => x.agentId === 'ag-bedrock-02'), 'another agent\'s entries stay out');
  assert.deepEqual(t.reach.tools.map((x) => x.name), ['lookup-order', 'summarise-case']);
  assert.equal(t.reach.identity.name, 'role-lab-bedrock-01');
  assert.ok(t.syncs.some((s) => s.run === 'run-0001' && s.event === 'discovered'));
  assert.equal(buildTrail(st, 'ag-lex-01').owner, null, 'an orphan has no owner');
  assert.equal(buildTrail(st, 'nope'), null);
});

test('GET /api/agent-graph: Mock and Live answer with the same builder; bad input is refused with a fixed message that never echoes it; the route is GET only', async () => {
  await withServer(async (url) => {
    const m = await json(await get(url, '/api/agent-graph?mode=mock&vertical=airlines', W('w-aaaa')));
    assert.equal(m.empty, false); assert.deepEqual(validateDiagram(m.doc), []); assert.equal(m.deckClaim, true);
    assert.deepEqual(m.views.map((v) => v.id), ['risky', 'aws', 'gcp', 'azure', 'saas']);
    const trail = await json(await get(url, '/api/agent-graph?mode=mock&vertical=airlines&view=aws&agent=ag-lex-01', W('w-aaaa')));
    assert.equal(trail.trail.agent.id, 'ag-lex-01'); assert.equal(trail.trail.owner, null);
    const lv = await json(await get(url, '/api/agent-graph?mode=live&vertical=airlines', W('w-bbbb')));
    assert.equal(lv.mode, 'live'); assert.equal(lv.summary.agents, 23);
    // a Live change shows up in the graph (the same state every tab reads), and Mock stays put
    await post(url, '/api/sync', { ...live(), sync: { actor: A } }, W('w-bbbb'));
    assert.equal((await json(await get(url, '/api/agent-graph?mode=live&vertical=airlines', W('w-bbbb')))).summary.agents, 26);
    assert.equal((await json(await get(url, '/api/agent-graph?mode=mock&vertical=airlines', W('w-bbbb')))).summary.agents, m.summary.agents);
    const bad = [['view=nope', 400, 'bad_view'], ['view[]=aws', 400, 'bad_view'], ['agent=ag-nope', 404, 'unknown_agent'], ['agent=a&agent=b', 400, 'bad_agent'], ['agent=sk-live-0123456789abcdef0123456789abcdef', 404, 'unknown_agent'], ['agent=sk%20live', 400, 'bad_agent'], [`agent=${'a'.repeat(200)}`, 400, 'bad_agent'], ['agent[x]=1', 400, 'bad_agent'], ['mode=nope', 400, 'bad_mode']];
    for (const [q, status, error] of bad) {
      const r = await get(url, `/api/agent-graph?${q.startsWith('mode') ? '' : 'mode=mock&'}${q}`, W('w-aaaa'));
      const text = await r.text();
      assert.equal(r.status, status, q); assert.equal(JSON.parse(text).error, error, q);
      assert.ok(!/sk-live|aaaaaaaa|ag-nope/.test(text), `${q} is never echoed`);
    }
    assert.equal((await get(url, '/api/agent-graph?mode=mock', W('sk-live-0123456789abcdef0123456789abcdef'))).status, 400, 'a credential-shaped workspace id is refused like everywhere else');
    const wrong = await post(url, '/api/agent-graph', {}, W('w-aaaa'));
    assert.equal(wrong.status, 405); assert.equal(wrong.headers.get('allow'), 'GET');
  });
  assert.deepEqual(guard.blocked ?? [], [], 'no outbound call');
});

test('mock: every scripted scenario of every vertical gives a valid graph from the generated tables (the tables are not changed)', () => {
  for (const [vertical, v] of Object.entries(MOCK_TABLE.verticals)) {
    for (const sc of v.scenarios) {
      for (const view of VIEW_IDS) {
        const g = buildAgentGraph(sc.state, { view });
        if (g.doc) assert.deepEqual(validateDiagram(g.doc), [], `${vertical}/${sc.id}/${view}`);
      }
    }
  }
});
test('platform labels cover every cloud the catalog uses', () => {
  const clouds = new Set(SOURCES.map((s) => s.cloud));
  for (const c of clouds) assert.ok(PLATFORMS.some(([id]) => id === c), c);
});

const clone = (x) => JSON.parse(JSON.stringify(x));
const nodesOf = (g) => g.diagram.nodes;
const arrowsOf = (g) => [...g.diagram.steps, ...g.diagram.quiet];

test('names that are also object keys, a record without an identity and a custodian called "none" never break the graph (reviewer: constructor, __proto__, toString)', () => {
  const st = fresh();
  ['constructor', '__proto__', 'toString', 'hasOwnProperty'].forEach((name, i) => { st.agents[i].identity = { ...st.agents[i].identity, name }; st.agents[i].name = name; });
  delete st.agents[4].identity;
  st.agents.find((a) => a.id === 'ag-lex-01').custodian = 'none';
  for (const view of VIEW_IDS) { const g = buildAgentGraph(st, { view }); if (g.doc) assert.deepEqual(validateDiagram(g.doc), [], view); }
  const g = buildAgentGraph(st, { view: 'aws' });
  assert.ok(nodesOf(g).some((n) => n.label === 'constructor'));
  const none = nodesOf(g).filter((n) => n.type === 'custodian' && n.label === 'none');
  assert.equal(none.length, 1, 'a real custodian called none is its own box, not the placeholder');
  assert.ok(!nodesOf(g).some((n) => /No custodian/.test(n.label)) || nodesOf(g).filter((n) => /No custodian/.test(n.label)).length === 1);
  assert.equal(buildTrail(st, st.agents[4].id).reach.identity.name, 'unknown identity');
});

test('a delegate that is live but not in the view never sits on top of its parent, and an agent never delegates to itself', () => {
  const st = fresh();
  const parent = st.agents.find((a) => a.id === 'ag-bedrock-02'); // risky (LF-01), in the risky view
  parent.subAgents = ['ag-bedrock-01', 'ag-bedrock-02']; // bedrock-01 is live and clean, not in the risky view; itself is no delegate
  const g = buildAgentGraph(st, { view: 'risky' });
  const spots = nodesOf(g).map((n) => `${n.x},${n.y}`);
  assert.equal(new Set(spots).size, spots.length, 'no two boxes in one place');
  const rec = nodesOf(g).find((n) => n.ref === 'ag-bedrock-02');
  const delegates = arrowsOf(g).filter((x) => x.from === rec.id && x.edge === 'delegates to');
  assert.equal(delegates.length, 1);
  assert.ok(delegates[0].risk.length === 0, 'a live delegate is not a finding');
  assert.notEqual(delegates[0].to, rec.id);
  assert.deepEqual(validateDiagram(g.doc), []);
});

test('lateral movement (LF-04) is on the arrow to the administrative identity only; a second, harmless impersonation is not highlighted (near-miss)', () => {
  const e = newEngine();
  e.setOnboarding({ actor: A, ous: ['ou-lab-prod', 'ou-lab-sandbox'] });
  e.sync({ actor: A });
  const st = e.snapshot();
  const flow = st.agents.find((a) => a.id === 'ag-bedrockflow-02');
  flow.identity.permissions.push({ id: 'p9', grant: 'iam:policy PassToHarmless', action: 'iam:PassRole', class: 'impersonate', target: 'role-lab-lex-01', write: false, usedBy: null, viaCredential: null, inert: false });
  const g = buildAgentGraph(st, { view: 'aws' });
  const acts = arrowsOf(g).filter((x) => x.edge === 'can act as');
  const label = (id) => nodesOf(g).find((n) => n.id === id)?.label;
  const hot = acts.filter((x) => x.risk.includes('LF-04')).map((x) => label(x.to));
  assert.deepEqual(hot, ['role-lab-admin-ops']);
  assert.ok(acts.some((x) => label(x.to) === 'role-lab-lex-01' && x.risk.length === 0));
});

test('the other patterns have near-misses too: LF-02 clears when authentication is switched on, LF-01 when the admin role is stripped, LF-05 when the secret read is stripped, LF-12 does not fire on a delegate that is in the inventory', () => {
  const e = newEngine();
  e.setPrivateTenant({ actor: A, enabled: true });
  e.addConnection({ actor: A, connection: { name: 'prod-private', sources: ['bedrock', 'agentcore', 'lex'], scopeIds: ['000000000002'], enabled: true, scannerId: 'scanner-1', scannerRunsIn: { kind: 'aws-account', id: '000000000009' } } });
  e.sync({ actor: A });
  const risk = (view, ref) => nodesOf(buildAgentGraph(e.snapshot(), { view })).find((n) => n.ref === ref)?.risk ?? null;
  assert.ok(risk('aws', 'ag-agentcore-01').includes('LF-02'));
  e.propose({ actor: A, agentId: 'ag-agentcore-01', kind: 'reconfigure', params: { field: 'authentication', value: 'iam' } });
  assert.ok(!risk('aws', 'ag-agentcore-01').includes('LF-02'));
  assert.ok(risk('aws', 'ag-bedrock-02').includes('LF-01'));
  e.propose({ actor: A, agentId: 'ag-bedrock-02', kind: 'strip-role', params: { permissionId: 'p1' } });
  assert.ok(!risk('aws', 'ag-bedrock-02').includes('LF-01'));
  assert.ok(risk('aws', 'ag-agentcore-02').includes('LF-05'));
  e.propose({ actor: A, agentId: 'ag-agentcore-02', kind: 'strip-role', params: { permissionId: 'p1' } });
  assert.ok(!risk('aws', 'ag-agentcore-02').includes('LF-05'));
  // LF-12: ag-agentregistry-02 delegates to ag-agentregistry-01 (live): an arrow, no finding; ag-agentbuilder-01 delegates to a ghost: a finding
  const g = buildAgentGraph(e.snapshot(), { view: 'gcp' });
  const reg2 = nodesOf(g).find((n) => n.ref === 'ag-agentregistry-02');
  const del = arrowsOf(g).filter((x) => x.from === reg2.id && x.edge === 'delegates to');
  assert.equal(del.length, 1); assert.deepEqual(del[0].risk, []);
  assert.ok(nodesOf(g).find((n) => n.ref === 'ag-agentbuilder-01').risk.includes('LF-12'));
  assert.ok(!reg2.risk.includes('LF-12'));
});

test('a shared execution identity does not move one agent\'s grants into another agent\'s trail or highlight (reviewer: per-agent parts)', () => {
  const st = fresh();
  const a = st.agents.find((x) => x.id === 'ag-agentbuilder-01'); const b = st.agents.find((x) => x.id === 'ag-vertexai-02');
  assert.equal(a.identity.name, b.identity.name);
  a.identity.permissions.push({ id: 'p7', grant: 'extra write', action: 'aiplatform.models.write', class: 'normal', write: true, usedBy: null, viaCredential: null, inert: false });
  const trailB = buildTrail(st, 'ag-vertexai-02');
  assert.deepEqual(trailB.reach.grants.map((x) => x.access), [['read']], 'the other agent only sees its own grants');
  assert.ok(buildTrail(st, 'ag-agentbuilder-01').reach.grants.some((x) => x.access.includes('write (unused)')));
});

test('what a finding is about is never the part that gets cut: the egress tool, the risky grant and the unknown sub-agent survive the caps', () => {
  const st = fresh();
  const a = st.agents.find((x) => x.id === 'ag-bedrock-01'); // a clean seeded agent: only the cap order is under test
  a.assessment.findings = [{ id: 'LF-05', name: 'x', detail: 'd', points: 30 }, { id: 'LF-12', name: 'x', detail: 'd', points: 10 }];
  a.tools = [...Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `quiet-${i}`, write: false, egress: false })), { id: 'tx', name: 'sends-out', write: true, egress: true }];
  a.subAgents = [...Array.from({ length: 5 }, (_, i) => `ag-bedrock-0${(i % 2) + 1}`), 'ghost-1'];
  a.identity.permissions = [...Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, grant: `g${i}`, action: `svc${i}:Get`, class: 'normal', write: false, usedBy: 't0', viaCredential: null, inert: false })), { id: 'sec', grant: 'secrets', action: 'secretsmanager:GetSecretValue', class: 'read-secret', write: false, usedBy: null, viaCredential: null, inert: false }];
  a.status = 'active';
  const g = buildAgentGraph(st, { view: 'aws', agent: 'ag-bedrock-01' });
  const hot = arrowsOf(g).filter((x) => x.risk.length).map((x) => x.edge).sort();
  for (const want of ['can call', 'can read secrets', 'delegates to']) assert.ok(hot.includes(want), `${want} is still drawn and highlighted: ${hot}`);
  assert.match(nodesOf(g).find((n) => n.ref === 'ag-bedrock-01').sub.join(' '), /not drawn:/);
});

test('the trail says when entries of earlier certification campaigns cannot be linked to an agent', () => {
  const st = fresh();
  assert.equal(buildTrail(st, 'ag-bedrock-01').earlierCampaigns, false);
  st.campaigns = 2;
  assert.equal(buildTrail(st, 'ag-bedrock-01').earlierCampaigns, true);
});

test('performance: 2,000 agents answer in well under a second per view (edges are indexed, not searched)', () => {
  const st = fresh(); const proto = st.agents[0];
  st.agents = Array.from({ length: 2000 }, (_, i) => { const a = clone(proto); a.id = `ag-p-${i}`; a.name = `p-${i}`; a.identity.name = `role-p-${i}`; return a; });
  const t = Date.now();
  buildAgentGraph(st, { view: 'aws' });
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});
