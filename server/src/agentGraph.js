// The agent graph: a cross-platform, normalized graph of what each agent can reach, built from the lab's OWN state snapshot (state.agents, roster, audit,
// proposals, sync runs). There is no second inventory: this is a pure function of the object every other tab reads, so Mock, Live and Real all use it.
// The deck (2026-11-23) describes the idea ("visualize agent access, detect risky patterns, give auditors a unified trail"; Ping claim, UNVERIFIED on our
// tenant). Everything here, the graph, the layout, the highlight and the trail, is the LAB'S illustration of it (lab-invented), not product behaviour.
//
// Normalized node: { id, kind, label, sub[], platform, source, status, dim, sel, risk[] }  (identical for every source; kind is one of KINDS).
// Normalized edge: { source, target, rel, access, risk[], dim }  (every edge is an ownership or can-reach relation).
// Highlighted patterns are the lab's EXISTING findings (findings.js), read from each agent's assessment: no new rule, no new score.
import { SOURCE } from './catalog.js';
import { LEVELS, FINDINGS, buildContext } from './findings.js';
import { validateDiagram, LIMITS as STUDIO } from './diagramStudioValidate.js';

export const PLATFORMS = [['aws', 'AWS'], ['gcp', 'Google'], ['azure', 'Azure'], ['saas', 'SaaS platforms'], ['privilege', 'PingOne Privilege (live)']];
export const VIEW_IDS = ['risky', ...PLATFORMS.map(([id]) => id)];
export const KINDS = ['custodian', 'agent', 'identity', 'tool', 'data', 'resource'];
export const KIND_LABEL = { custodian: 'Custodian', agent: 'Agent', identity: 'Execution identity', tool: 'Tool', data: 'Knowledge base', resource: 'Resource' };
// The findings that are about reach and ownership (what an agent can get to, who answers for it). The hygiene findings (LF-06, 07, 08, 10, 13) are not drawn.
export const GRAPH_FINDINGS = ['LF-01', 'LF-02', 'LF-03', 'LF-04', 'LF-05', 'LF-09', 'LF-11', 'LF-12'];
export const NODE_TEXT = 80; // the studio's cap on a box label
const FINDING = Object.fromEntries(FINDINGS.map((f) => [f.id, f]));
const GROUPS = {
  people: { label: 'Custodian', color: 'blue' },
  agent: { label: 'Agent', color: 'dark' },
  ident: { label: 'Execution identity', color: 'grey' },
  tool: { label: 'Tool or knowledge base', color: 'dark' },
  res: { label: 'Resource it can reach', color: 'dark' },
};
const GROUP_OF = { custodian: 'people', agent: 'agent', identity: 'ident', tool: 'tool', data: 'tool', resource: 'res' };
const COL_X = { people: 0, agent: 400, tool: 800, ident: 1200, res: 1600 };
const ROW = 130; // one box high, with room for its lines
// One agent never brings more than this into the graph, so any single agent fits the studio limits. What is not drawn is counted and said (the trail lists everything).
export const CAP = { tools: 6, data: 4, grants: 8, subAgents: 4 };
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

const clean = (s) => String(s ?? '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
export const clip = (s, n) => { const t = clean(s); return t.length <= n ? t : `${t.slice(0, n - 1)}…`; };
// A record without an identity still draws: its identity is shown as unknown rather than breaking the page.
const identOf = (a) => (a.identity && typeof a.identity === 'object' ? { name: String(a.identity.name ?? 'unknown identity'), kind: a.identity.kind ?? 'unknown', permissions: Array.isArray(a.identity.permissions) ? a.identity.permissions : [] } : { name: 'unknown identity', kind: 'unknown', permissions: [] });
const platformOf = (a) => (SOURCE[a.source]?.cloud ?? 'privilege');
const resourceOf = (action) => { const r = String(action ?? '').split(/[:.]/)[0]; return !r || r === '*' ? 'all resources' : r; };
const accessOf = (p) => (p.class === 'admin' ? 'administer' : p.class === 'impersonate' ? 'act as' : p.class === 'read-secret' ? 'read secrets' : p.write ? 'write' : 'read');

// Every agent that can act: active, or unknown (the provider did not answer: drawn, dimmed, never dropped). Gone and deleted agents are not drawn.
const isLive = (a) => a.status === 'active' || a.status === 'unknown';

function riskOf(a) {
  return (a.assessment?.findings ?? []).filter((f) => GRAPH_FINDINGS.includes(f.id)).map((f) => ({ id: f.id, name: FINDING[f.id]?.name ?? f.name, detail: f.detail, points: f.points }));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// 1. Normalize: the whole estate as one graph (not yet limited to what the studio format can hold)
export function normalize(state) {
  const agents = (state?.agents ?? []).filter(isLive);
  const roster = new Map((state?.roster ?? []).map((p) => [p.id, p]));
  const liveIds = new Set(agents.map((a) => a.id));
  const nodes = new Map(); const edges = []; const edgeAt = new Map();
  const node = (key, n) => { if (!nodes.has(key)) nodes.set(key, { key, sub: [], risk: [], dim: false, sel: false, source: null, platform: null, status: null, agentIds: new Set(), ...n }); return nodes.get(key); };
  const edge = (source, target, rel, o = {}) => {
    const ek = JSON.stringify([source, target, rel]);
    const e = edgeAt.get(ek);
    if (e) { if (o.access) e.access = [...new Set([...e.access, ...o.access])]; for (const r of o.risk ?? []) if (!e.risk.some((x) => x.id === r.id && x.agentId === r.agentId)) e.risk.push(r); for (const part of o.parts ?? []) if (!e.parts.some((x) => x.agentId === part.agentId && x.grant === part.grant && x.action === part.action)) e.parts.push(part); return e; }
    const x = { source, target, rel, access: o.access ?? [], risk: o.risk ?? [], parts: o.parts ?? [], agentIds: new Set() }; edges.push(x); edgeAt.set(ek, x); return x;
  };
  const identityUse = new Map();
  for (const a of agents) { const n = identOf(a).name; identityUse.set(n, [...(identityUse.get(n) ?? []), a.id]); }
  const adminIdentities = buildContext(agents.map((a) => ({ ...a, identity: identOf(a), credentials: a.credentials ?? [], flows: a.flows ?? [] }))).adminIdentities; // the same set the review's lateral-movement finding uses

  for (const a of agents) {
    const ident = identOf(a);
    const risk = riskOf(a).map((r) => ({ ...r, agentId: a.id }));
    const has = (id) => risk.find((r) => r.id === id);
    const platform = platformOf(a);
    const ak = `agent:${a.id}`;
    const an = node(ak, { kind: 'agent', ref: a.id, name: a.name, label: a.name, platform, source: a.source, sourceName: a.sourceName, status: a.status, score: a.assessment?.score ?? 0, level: a.assessment?.level ?? 1, levelName: a.assessment?.levelName ?? '', scope: a.scopeLabel });
    an.dim = a.status === 'unknown'; an.risk = risk; an.agentIds.add(a.id);

    // owner
    if (a.custodian) {
      const p = roster.get(a.custodian);
      const ck = `person:${a.custodian}`;
      const cn = node(ck, { kind: 'custodian', ref: a.custodian, name: a.custodian, label: a.custodian, role: p?.role ?? 'custodian', departed: !!(a.custodianDeparted || p?.departed) });
      cn.platforms = (cn.platforms ?? new Set()).add(platform); cn.owned = (cn.owned ?? 0) + 1; cn.agentIds.add(a.id);
      edge(ck, ak, 'owns', { risk: has('LF-09') ? [has('LF-09')] : [] }).agentIds.add(a.id);
    } else {
      const nk = 'placeholder:no-custodian';
      node(nk, { kind: 'custodian', ref: null, name: 'No custodian', label: 'No custodian assigned', placeholder: true, role: 'placeholder', departed: false }).agentIds.add(a.id);
      edge(nk, ak, 'no owner', { risk: has('LF-09') ? [has('LF-09')] : [] }).agentIds.add(a.id);
    }

    // execution identity
    const ik = `identity:${ident.name}`;
    const inode = node(ik, { kind: 'identity', ref: ident.name, name: ident.name, label: ident.name, identityKind: ident.kind, platform, source: a.source });
    if (inode.targetOnly) Object.assign(inode, { identityKind: ident.kind, platform, source: a.source, targetOnly: false }); // first seen as another identity's target, now known as an agent's own
    inode.agentIds.add(a.id);
    edge(ak, ik, 'runs as', { risk: has('LF-11') ? [has('LF-11')] : [] }).agentIds.add(a.id);

    // tools and knowledge bases
    const cut = { tools: Math.max(0, (a.tools ?? []).length - CAP.tools), data: Math.max(0, (a.knowledgeBases ?? []).length - CAP.data), grants: 0, subAgents: Math.max(0, new Set((a.subAgents ?? []).filter((x) => x !== a.id)).size - CAP.subAgents) };
    const toolList = [...(a.tools ?? [])].sort((x, y) => Number(!!y.egress) - Number(!!x.egress)); // what a finding is about is never the part that gets cut
    for (const t of toolList.slice(0, CAP.tools)) {
      const tk = `tool:${JSON.stringify([a.id, t.id])}`;
      node(tk, { kind: 'tool', ref: t.id, name: t.name, label: t.name, write: !!t.write, egress: !!t.egress, platform, source: a.source }).agentIds.add(a.id);
      edge(ak, tk, 'can call', { risk: t.egress && has('LF-05') ? [has('LF-05')] : [] }).agentIds.add(a.id);
    }
    for (const k of (a.knowledgeBases ?? []).slice(0, CAP.data)) {
      const dk = `data:${JSON.stringify([a.id, k.id])}`;
      node(dk, { kind: 'data', ref: k.id, name: k.name, label: k.name, sensitivity: k.sensitivity, platform, source: a.source }).agentIds.add(a.id);
      edge(ak, dk, 'can read').agentIds.add(a.id);
    }

    // what the identity can do (each grant: a resource it reaches, or another identity it can act as)
    let drawn = 0;
    const grantRank = (p) => (p.class === 'admin' || p.class === 'impersonate' || p.class === 'read-secret' ? 0 : p.write && !p.usedBy ? 1 : 2);
    for (const p of [...ident.permissions].sort((x, y) => grantRank(x) - grantRank(y))) {
      if (p.inert) continue; // quarantined, revoked or on a disabled credential: it reaches nothing
      if (drawn >= CAP.grants) { cut.grants += 1; continue; }
      drawn += 1;
      if (p.class === 'impersonate' && p.target) {
        const tk = `identity:${p.target}`;
        node(tk, { kind: 'identity', ref: p.target, name: p.target, label: p.target, identityKind: 'identity it can act as', platform, source: a.source, targetOnly: true });
        edge(ik, tk, 'can act as', { access: ['act as'], risk: has('LF-04') && adminIdentities.has(p.target) && p.target !== ident.name ? [has('LF-04')] : [] }).agentIds.add(a.id); // only the arrow to an administrative identity is what the finding is about
        continue;
      }
      const res = resourceOf(p.action);
      const rk = `res:${JSON.stringify([a.scope, res])}`;
      node(rk, { kind: 'resource', ref: res, name: res, label: res, scope: a.scopeLabel, platform, source: a.source }).agentIds.add(a.id);
      const acc = accessOf(p); const unused = !p.usedBy;
      const risk2 = [];
      if (p.class === 'admin' && has('LF-01')) risk2.push(has('LF-01'));
      if (p.write && unused && p.class !== 'admin' && has('LF-03')) risk2.push(has('LF-03'));
      if (p.class === 'read-secret' && has('LF-05')) risk2.push(has('LF-05'));
      edge(ik, rk, 'can reach', { access: [acc], risk: risk2, parts: [{ agentId: a.id, access: acc, grant: p.grant, action: p.action, used: !unused, write: !!p.write }] }).agentIds.add(a.id);
    }

    // delegation
    const subs = [...new Set(a.subAgents ?? [])].filter((sid) => sid !== a.id).sort((x, y) => Number(liveIds.has(x)) - Number(liveIds.has(y))); // an agent does not delegate to itself; the unknown ones come first
    for (const sid of subs.slice(0, CAP.subAgents)) {
      if (liveIds.has(sid)) edge(ak, `agent:${sid}`, 'delegates to').agentIds.add(a.id);
      else {
        const gk = `ghost:${sid}`;
        node(gk, { kind: 'agent', ref: null, name: 'Sub-agent not in the inventory', label: 'Sub-agent not in the inventory', ghost: true, platform, source: a.source }).agentIds.add(a.id);
        edge(ak, gk, 'delegates to', { risk: has('LF-12') ? [has('LF-12')] : [] }).agentIds.add(a.id);
      }
    }
    an.cut = cut;
  }
  // shared identity: the identity node is the same node for every agent that runs as it; an identity reached only as a target has no agent of its own here
  for (const [name, ids] of identityUse) { const n = nodes.get(`identity:${name}`); if (n) { n.shared = ids.length > 1; n.targetOnly = false; } }
  return { agents, nodes, edges, liveIds };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// 2. Pick what to draw: a view, the agent in focus, and the studio limits
const scoreOf = (a) => a.assessment?.score ?? 0;
const byScoreThenId = (x, y) => scoreOf(y) - scoreOf(x) || (x.id < y.id ? -1 : 1);

function closure(g, agentId) {
  // everything one agent brings with it
  const keys = new Set([`agent:${agentId}`]); const es = [];
  for (const [i, e] of g.edges.entries()) if (e.agentIds.has(agentId)) { es.push(i); keys.add(e.source); keys.add(e.target); }
  return { keys, es };
}

export function select(g, { view = 'risky', agent = null } = {}) {
  const pool = g.agents.filter((a) => (view === 'risky' ? riskOf(a).length > 0 : platformOf(a) === view));
  const order = [...pool].sort(byScoreThenId);
  const chosen = []; const keys = new Set(); const eset = new Set(); const omitted = [];
  const tryAdd = (a, force = false) => {
    const c = closure(g, a.id);
    const nk = new Set([...keys, ...c.keys]); const ne = new Set([...eset, ...c.es]);
    if (!force && (nk.size > STUDIO.nodes || ne.size > STUDIO.edges)) { omitted.push(a); return false; }
    c.keys.forEach((k) => keys.add(k)); c.es.forEach((i) => eset.add(i)); chosen.push(a); return true;
  };
  const focus = agent ? g.agents.find((a) => a.id === agent) : null;
  if (focus) tryAdd(focus, true);
  for (const a of order) if (a !== focus) tryAdd(a);
  // a forced focus can push past the limits only if one agent alone is over them (a hostile tenant): then drop its own reach, never the document's validity
  return { chosen, keys, edgeIdx: [...eset].sort((x, y) => x - y), omitted, poolSize: pool.length + (focus && !pool.includes(focus) ? 1 : 0), focus };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// 3. Lay out, build the diagram-studio/1 document and the walkthrough

// Which of the drawn agents reach each node, by the arrows that are drawn (so a node is placed beside, and dimmed with, the agents that really lead to it).
function viewAgents(g, pick) {
  const m = new Map(); const inView = new Set(pick.chosen.map((a) => a.id));
  const add = (k, id) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(id); };
  for (const i of pick.edgeIdx) { const e = g.edges[i]; for (const id of e.agentIds) if (inView.has(id)) { add(e.source, id); add(e.target, id); } }
  for (const a of pick.chosen) add(`agent:${a.id}`, a.id);
  return m;
}

function layout(g, pick, va) {
  const order = new Map(PLATFORMS.map(([id], i) => [id, i]));
  const agentsIn = pick.chosen.slice().sort((a, b) => (order.get(platformOf(a)) - order.get(platformOf(b))) || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) || (a.id < b.id ? -1 : 1));
  const pos = new Map(); let y = 0;
  const chosen = new Set(pick.chosen.map((a) => `agent:${a.id}`));
  for (const a of agentsIn) {
    const k = `agent:${a.id}`;
    const kids = pick.edgeIdx.map((i) => g.edges[i]).filter((e) => e.source === k && (e.rel === 'can call' || e.rel === 'can read' || (e.rel === 'delegates to' && !chosen.has(e.target)))).map((e) => e.target).filter((t) => !pos.has(t));
    const rows = Math.max(1, kids.length);
    pos.set(k, { x: COL_X.agent, y: y + ((rows - 1) * ROW) / 2 });
    kids.forEach((kid, i) => pos.set(kid, { x: COL_X.tool, y: y + i * ROW }));
    y += rows * ROW + 20;
  }
  // everything else sits at the middle of the agents that reach it, then is pushed down until nothing overlaps
  const place = (keys, col) => {
    const items = keys.map((k) => { const ys = [...(va.get(k) ?? [])].filter((id) => pos.has(`agent:${id}`)).map((id) => pos.get(`agent:${id}`).y); return { k, y: ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : y }; }).sort((p, q) => p.y - q.y || (p.k < q.k ? -1 : 1));
    let floor = -Infinity;
    for (const it of items) { const yy = Math.max(it.y, floor); pos.set(it.k, { x: COL_X[col], y: yy }); floor = yy + ROW; }
  };
  const rest = [...pick.keys].filter((k) => !pos.has(k));
  const ofKind = (kind) => rest.filter((k) => g.nodes.get(k).kind === kind);
  place(ofKind('custodian'), 'people'); place(ofKind('identity'), 'ident'); place(ofKind('resource'), 'res');
  return pos;
}

const subFor = (n) => {
  const sub = [KIND_LABEL[n.kind]];
  if (n.ghost) sub.push('named by a parent, not inventoried');
  else if (n.kind === 'agent') {
    // words that must never be cut come first: the unknown state and the findings; the source, the level and what was not drawn follow
    if (n.status === 'unknown') sub.push('unknown: the provider did not answer');
    const r = n.risk ?? [];
    for (const x of r.slice(0, 3)) sub.push(clip(`${x.id} ${x.name}`, 56));
    if (r.length > 3) sub.push(`+${r.length - 3} more findings (see the trail)`);
    sub.push(clip(n.sourceName ?? n.source, 60), `L${n.level} ${n.levelName}`.trim());
    const c = n.cut ? Object.entries(n.cut).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`).join(', ') : '';
    if (c) sub.push(`not drawn: ${c}`);
  } else if (n.kind === 'custodian') {
    if (n.placeholder) sub.push('drawn by the lab: an orphan has no custodian node');
    else { sub.push(n.role); if (n.departed) sub.push('has left'); sub.push(`owns ${n.owned} agent${n.owned === 1 ? '' : 's'} on ${n.platforms.size} platform${n.platforms.size === 1 ? '' : 's'}`); }
  } else if (n.kind === 'identity') { sub.push(clip(n.identityKind, 60)); if (n.shared) sub.push('shared by more than one agent'); }
  else if (n.kind === 'tool') sub.push(n.write ? 'writes' : 'read-only', ...(n.egress ? ['sends data out'] : []));
  else if (n.kind === 'data') sub.push(clip(`sensitivity: ${n.sensitivity}`, 60));
  else if (n.kind === 'resource') sub.push(clip(n.scope, 80));
  return sub.slice(0, 6);
};

const ACCESS_ORDER = ['read', 'read secrets', 'write', 'write (unused)', 'administer', 'act as'];
const byAccess = (x, y) => ACCESS_ORDER.indexOf(x) - ACCESS_ORDER.indexOf(y);
const edgeLabel = (e) => {
  if (e.rel !== 'can reach') return e.rel;
  const l = [...new Set(e.parts.map((x) => (x.access === 'write' && !x.used ? 'write (unused)' : x.access)))].sort(byAccess);
  return clip(`can ${l.join(', ')}`, 160);
};

export function buildDoc(g, pick, { view = 'risky' } = {}) {
  const va = viewAgents(g, pick);
  const pos = layout(g, pick, va);
  const keys = [...pick.keys].sort((p, q) => { const a = pos.get(p); const b = pos.get(q); return a.x - b.x || a.y - b.y || (p < q ? -1 : 1); });
  const idOf = new Map(keys.map((k, i) => [k, `n${String(i + 1).padStart(4, '0')}`]));
  const unknown = new Set(g.agents.filter((a) => a.status === 'unknown').map((a) => a.id));
  const dimmed = new Set(keys.filter((k) => { const n = g.nodes.get(k); const ids = [...(va.get(k) ?? [])]; return n.kind === 'agent' && !n.ghost ? n.dim : ids.length > 0 && ids.every((id) => unknown.has(id)); }));
  const nodes = keys.map((k) => { const n = g.nodes.get(k); const p = pos.get(k); return { id: idOf.get(k), label: clip(n.label, NODE_TEXT) || 'unnamed', group: GROUP_OF[n.kind], sub: subFor(n).map((s) => clip(s, 120)), x: Math.round(p.x), y: Math.round(p.y) }; });
  const edgesIdx = pick.edgeIdx.filter((i) => idOf.has(g.edges[i].source) && idOf.has(g.edges[i].target));
  const edges = edgesIdx.map((i) => { const e = g.edges[i]; return { source: idOf.get(e.source), target: idOf.get(e.target), label: edgeLabel(e) }; });
  // the walkthrough. Without an agent in focus: the highlighted arrows, highest score first. With one: that agent's own arrows in reading order.
  const nameOf = (k) => g.nodes.get(k).label;
  const sentence = (e) => `${nameOf(e.source)} ${edgeLabel(e)} ${nameOf(e.target)}`;
  const score = new Map(g.agents.map((a) => [a.id, scoreOf(a)]));
  const raw = [];
  if (pick.focus) {
    const ORDER = ['no owner', 'owns', 'runs as', 'can call', 'can read', 'can reach', 'can act as', 'delegates to'];
    const own = edgesIdx.map((i, j) => ({ e: g.edges[i], j })).filter(({ e }) => e.agentIds.has(pick.focus.id));
    own.sort((p, q) => ORDER.indexOf(p.e.rel) - ORDER.indexOf(q.e.rel) || p.j - q.j);
    for (const { e, j } of own) {
      const r = e.risk.find((x) => x.agentId === pick.focus.id);
      raw.push({ j, title: clip(r ? `${r.id} ${r.name}` : sentence(e), 120), what: clip(r ? `${r.detail}. This arrow: ${sentence(e)}.` : `${sentence(e)}.`, 600) });
    }
  } else {
    const hot = edgesIdx.map((i, j) => ({ e: g.edges[i], j })).filter(({ e }) => e.risk.length);
    const top = (e, f) => Math.max(...e.risk.map(f));
    hot.sort((p, q) => top(q.e, (r) => score.get(r.agentId) ?? 0) - top(p.e, (r) => score.get(r.agentId) ?? 0) || top(q.e, (r) => r.points) - top(p.e, (r) => r.points) || p.j - q.j);
    for (const { e, j } of hot) {
      const r = [...e.risk].sort((x, y) => y.points - x.points)[0];
      raw.push({ j, title: clip(`${nameOf(`agent:${r.agentId}`)}: ${r.id} ${r.name}`, 120), what: clip(`${r.detail}. This arrow: ${sentence(e)}.`, 600) });
    }
  }
  const steps = raw.slice(0, STUDIO.steps).map((s) => ({ title: s.title, what: s.what, edges: [s.j] }));
  const doc = {
    schema: 'diagram-studio/1', id: `agent-graph-${view}`, title: `Agent graph: ${view === 'risky' ? 'risky patterns' : (PLATFORMS.find(([id]) => id === view)?.[1] ?? view)}`,
    lede: 'A cross-platform, normalized graph of what each agent can reach, built from this lab\'s own inventory. The graph and its highlighting are lab-invented illustrations of a described Ping idea (Ping claim, UNVERIFIED on our tenant).',
    groups: GROUPS, nodes, edges, steps,
  };
  const problems = validateDiagram(doc);
  if (problems.length) throw new Error(`agent graph is not valid diagram-studio/1: ${problems.join('; ')}`);
  // what the studio format has no place for, kept beside the document by box id
  const flags = {};
  keys.forEach((k) => { const n = g.nodes.get(k); const full = clean(n.name); flags[idOf.get(k)] = { ref: n.ref, type: n.kind, full: full.length > NODE_TEXT ? full : null, risk: (n.risk ?? []).map((r) => r.id), dim: dimmed.has(k), sel: !!(pick.focus && k === `agent:${pick.focus.id}`), ghost: !!n.ghost }; });
  const eflags = edgesIdx.map((i) => ({ risk: [...new Set(g.edges[i].risk.map((r) => r.id))], dim: dimmed.has(g.edges[i].source) && dimmed.has(g.edges[i].target) }));
  return { doc, flags, eflags };
}

// The diagram as the page's PatternDiagram takes it: the walked arrows (steps) in order, then the quiet ones.
export function toPattern(doc, flags, eflags) {
  const walked = new Set(doc.steps.map((s) => s.edges[0]));
  const arrow = (e, j) => ({ from: e.source, to: e.target, edge: e.label || '', risk: eflags[j].risk, dim: eflags[j].dim });
  return {
    name: doc.id, title: doc.title, intro: '', groups: doc.groups, big: doc.nodes.length > 30, // a big picture opens on its top rows at a readable size, in a taller frame
    nodes: doc.nodes.map((n) => ({ id: n.id, label: n.label, kind: n.group, sub: n.sub, x: n.x, y: n.y, ...flags[n.id] })),
    steps: doc.steps.map((s) => { const j = s.edges[0]; const a = arrow(doc.edges[j], j); return { ...a, label: s.title, say: s.what, arrow: clip(`${a.risk[0] ? `${a.risk[0]}: ` : ''}${a.edge}`, 60) }; }),
    quiet: doc.edges.map((e, j) => ({ e, j })).filter(({ j }) => !walked.has(j)).map(({ e, j }) => ({ ...arrow(e, j), label: e.label || '' })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// 4. The auditor trail for one agent
export function buildTrail(state, agentId) {
  const a = (state?.agents ?? []).find((x) => x.id === agentId);
  if (!a) return null;
  const g = normalize(state);
  const cust = a.custodian ? (state.roster ?? []).find((p) => p.id === a.custodian) : null;
  const proposalIds = new Set((state.proposals ?? []).filter((p) => p.agentId === agentId).map((p) => p.id));
  const itemIds = new Set((state.campaign?.items ?? []).filter((i) => i.agentId === agentId).map((i) => i.id));
  const log = (state.audit ?? []).filter((e) => e.agentId === agentId || (e.proposal && proposalIds.has(e.proposal)) || (e.item && itemIds.has(e.item))).sort((x, y) => x.n - y.n);
  const syncs = [];
  for (const r of state.sync?.runs ?? []) for (const [k, ev] of [['discovered', 'discovered'], ['recovered', 'seen again'], ['unknown', 'left unknown: the provider did not answer'], ['gone', 'gone: the provider answered and it was absent']]) if ((r[k] ?? []).includes(agentId)) syncs.push({ run: r.id, event: ev });
  const risk = riskOf(a);
  const reach = [];
  const ident = identOf(a);
  const ik = `identity:${ident.name}`;
  for (const e of g.edges) {
    if (!e.agentIds.has(agentId)) continue;
    if (e.source === ik && (e.rel === 'can reach' || e.rel === 'can act as')) reach.push({ kind: e.rel === 'can act as' ? 'identity' : 'resource', name: g.nodes.get(e.target)?.name ?? '', access: e.parts.length ? [...new Set(e.parts.filter((x) => x.agentId === agentId).map((x) => (x.write && !x.used ? 'write (unused)' : x.access)))].sort(byAccess) : e.access, risk: e.risk.filter((r) => r.agentId === agentId).map((r) => r.id) });
  }
  const live = isLive(a);
  return {
    agent: { id: a.id, name: clean(a.name), source: a.source, sourceName: a.sourceName, platform: platformOf(a), status: a.status, scope: a.scopeLabel, score: scoreOf(a), level: a.assessment?.level ?? 1, levelName: a.assessment?.levelName ?? LEVELS[0].name },
    owner: a.custodian ? { id: a.custodian, role: cust?.role ?? 'custodian', departed: !!(a.custodianDeparted || cust?.departed) } : null,
    reach: {
      identity: { name: clean(ident.name), kind: ident.kind },
      tools: (a.tools ?? []).map((t) => ({ name: clean(t.name), write: !!t.write, egress: !!t.egress })),
      data: (a.knowledgeBases ?? []).map((k) => ({ name: clean(k.name), sensitivity: k.sensitivity })),
      grants: reach,
      subAgents: (a.subAgents ?? []).map((id) => ({ id: clean(id), inInventory: (state.agents ?? []).some((x) => x.id === id && isLive(x)) })),
    },
    findings: risk.map((r) => ({ id: r.id, name: r.name, detail: r.detail, points: r.points })),
    log: log.map((e) => ({ ...e })),
    syncs,
    // item ids are known only for the latest campaign: log entries about a certification item of an earlier campaign cannot be linked to an agent
    earlierCampaigns: (state.campaigns ?? 0) > 1,
    note: live ? (a.status === 'unknown' ? 'The provider did not answer for this agent: it is shown as unknown, not gone.' : null) : `This agent is ${a.status}: it is no longer drawn in the graph, and its record stays here.`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// 5. The whole answer
export function buildAgentGraph(state, { view = 'risky', agent = null } = {}) {
  const all = state?.agents ?? [];
  const g = normalize(state);
  const platforms = PLATFORMS.map(([id, label]) => ({ id, label, agents: g.agents.filter((a) => platformOf(a) === id).length })).filter((p) => p.agents > 0);
  const views = [{ id: 'risky', label: 'Risky patterns', agents: g.agents.filter((a) => riskOf(a).length > 0).length }, ...platforms];
  const picker = all.map((a) => ({ id: a.id, name: clip(a.name, 80), source: a.source, sourceName: a.sourceName, platform: platformOf(a), status: a.status, level: a.assessment?.level ?? 1, drawn: isLive(a) })).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : x.id < y.id ? -1 : 1));
  const legend = GRAPH_FINDINGS.map((id) => ({ id, name: FINDING[id].name, says: FINDING[id].says }));
  const base = { view, agent, views, legend, agents: picker, deckClaim: true };
  if (g.agents.length === 0) return { ...base, empty: true, summary: { agents: all.length, drawn: 0, nodes: 0, edges: 0, highlighted: 0, unknown: 0, omitted: 0, poolSize: 0 }, diagram: null, doc: null, highlights: [], trail: agent ? buildTrail(state, agent) : null };
  const pick = select(g, { view, agent });
  if (pick.chosen.length === 0) return { ...base, empty: false, emptyView: true, summary: { agents: all.length, drawn: 0, nodes: 0, edges: 0, highlighted: 0, walked: 0, unknown: 0, omitted: 0, poolSize: 0 }, diagram: null, doc: null, highlights: [], trail: agent ? buildTrail(state, agent) : null };
  // an agent in focus that is not live (gone, deleted) has no arrows to draw: select() ignores it and only the trail answers
  const { doc, flags, eflags } = buildDoc(g, pick, { view });
  const highlights = pick.chosen.slice().sort(byScoreThenId).flatMap((a) => riskOf(a).map((r) => ({ agentId: a.id, agentName: clip(a.name, 80), id: r.id, name: r.name, detail: r.detail }))).slice(0, 200);
  return {
    ...base, empty: false,
    summary: { agents: all.length, drawn: pick.chosen.length, nodes: doc.nodes.length, edges: doc.edges.length, highlighted: highlights.length, walked: doc.steps.length, unknown: pick.chosen.filter((a) => a.status === 'unknown').length, omitted: pick.omitted.length, poolSize: pick.poolSize },
    diagram: toPattern(doc, flags, eflags), doc, highlights, trail: agent ? buildTrail(state, agent) : null,
  };
}
