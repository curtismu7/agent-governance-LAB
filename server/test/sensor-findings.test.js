import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import {
  SENSOR_EVIDENCE, OVERLAY_EVIDENCE, SENSOR_REAL_MESSAGE, AWS_COMPARISON, seedSensorFindings,
} from '../src/sensorFindings.js';
import { VERTICALS } from '../src/cast.js';
import { A, A2, C, K, K2, O, W, approve, codeOf, deny, exec, live, newEngine, prop, withServer } from './helpers.js';

const ids = ['sensor-mcp-fetch', 'sensor-llm-llama', 'sensor-llm-host', 'sensor-inventory-match'];
const finding = (e, id = ids[0]) => e.sensorState().findings.find((f) => f.id === id);
const claim = (e, who, id = ids[0]) => prop(e, who, id, 'claim-sensor-finding', {}, { reason: 'claim for the lab registry' });

test('four seeded findings separate documented sensor evidence from the lab overlay', () => {
  const e = newEngine();
  assert.deepEqual(e.sensorState().findings.map((f) => f.id), ids);
  for (const f of e.sensorState().findings) {
    assert.equal(f.cluster, 'cluster-lab-1'); assert.equal(f.status, 'Unowned'); assert.equal(f.registryEntry, null);
    for (const field of ['kind', 'match', 'evidenceValue', 'pod', 'namespace', 'node', 'cluster', 'labels']) assert.equal(f.fieldEvidence[field], SENSOR_EVIDENCE);
  }
  assert.deepEqual([finding(e).kind, finding(e).match, finding(e).evidenceValue, finding(e).namespace], ['mcp', 'args', 'python -m mcp_server_fetch', 'agents']);
  assert.deepEqual(Object.keys(finding(e).labels).sort(), ['app', 'team']);
  assert.deepEqual([finding(e, ids[1]).kind, finding(e, ids[1]).match, finding(e, ids[1]).evidenceValue, finding(e, ids[1]).namespace], ['llm', 'comm', 'llama-server', 'ml']);
  assert.equal(finding(e, ids[1]).excessiveAccess, 'Excessive access (lab-invented): bound to cluster-admin');
  assert.equal(finding(e, ids[1]).fieldEvidence.serviceAccount, OVERLAY_EVIDENCE);
  assert.equal(finding(e, ids[1]).fieldEvidence.roleBinding, OVERLAY_EVIDENCE);
  assert.equal(finding(e, ids[1]).fieldEvidence.excessiveAccess, OVERLAY_EVIDENCE);
  assert.equal(finding(e, ids[2]).match, 'host-heuristic');
  assert.equal(finding(e, ids[2]).evidenceValue, 'llm-provider.example');
  assert.match(finding(e, ids[2]).note, /Coarse match/);
  assert.match(finding(e, ids[3]).alreadyInInventory, /^Already in inventory: /);
  assert.equal(finding(e, ids[3]).canClaim, false);
  assert.equal(finding(e, ids[3]).status, 'Unowned');
  assert.equal(codeOf(() => claim(e, K, ids[3])), 'already_in_state');
  assert.equal(e.sensorState().comparison, AWS_COMPARISON);
  assert.equal(AWS_COMPARISON, "AWS Continuum for agents (gated preview, 2026-12) maps EKS agents' identity, permissions, models and tools and publishes them to AWS Agent Registry for owners to claim. Ping's sensor documents pod, namespace, labels and kind; the other columns here are lab-invented.");
  assert.match(e.sensorState().source, /AWS What's New, 2026-12/);
  assert.equal(SENSOR_REAL_MESSAGE, 'Not read in Real: this lab reads applications, pacpolicys and tagpolicys only; sensor findings are not read.');
});

test('business words are cast-filled in all four verticals, with the same ids and only example hosts', () => {
  for (const [vertical, cast] of Object.entries(VERTICALS)) {
    const fs = seedSensorFindings(cast, [{ id: 'ag-bedrock-01', name: 'reservations-assistant' }]).findings;
    assert.deepEqual(fs.map((f) => f.id), ids, vertical);
    assert.ok(fs.every((f) => JSON.stringify(f).includes(cast.castTeam)));
    assert.ok(fs.every((f) => !/\{\{/.test(JSON.stringify(f))));
    assert.match(JSON.stringify(fs), /llm-provider\.example/);
    assert.equal(fs[3].alreadyInInventory, 'Already in inventory: reservations-assistant');
  }
});

test('claim proposal, different-admin approval and execution register only the finding, not the inventory', () => {
  const e = newEngine(); const before = e.snapshot();
  const p = claim(e, K);
  assert.equal(p.status, 'proposed'); assert.equal(finding(e).custodian, null);
  assert.equal(codeOf(() => exec(e, K, p.proposalId)), 'not_approved');
  approve(e, A, p.proposalId); assert.equal(finding(e).status, 'Unowned');
  exec(e, K, p.proposalId);
  assert.equal(finding(e).status, 'Registered'); assert.equal(finding(e).custodian, K); assert.equal(finding(e).canClaim, false);
  const lastExecution = e.snapshot().audit.filter((a) => a.kind === 'proposal.executed').at(-1);
  assert.equal(lastExecution.proposalKind, 'claim-sensor-finding'); assert.equal(lastExecution.findingId, ids[0]);
  assert.match(finding(e).registryEntry, /^Agent Registry entry \(lab\): /);
  assert.equal(e.snapshot().summary.total, before.summary.total); assert.equal(e.snapshot().summary.live, before.summary.live);
  assert.equal(e.snapshot().agents.length, before.agents.length); assert.equal(e.snapshot().proposals.length, before.proposals.length);
  assert.equal(e.snapshot().summary.openProposals, before.summary.openProposals);
  assert.equal(codeOf(() => claim(e, K2)), 'already_in_state');
});

test('any custodian can claim; members, self-approval, deny-then-approve and duplicates are refused', () => {
  const e = newEngine();
  assert.equal(codeOf(() => claim(e, O)), 'not_allowed');
  const p = claim(e, K2);
  assert.equal(codeOf(() => approve(e, K2, p.proposalId)), 'self_approval');
  assert.equal(codeOf(() => claim(e, K2)), 'duplicate_proposal');
  deny(e, A2, p.proposalId); assert.equal(codeOf(() => approve(e, A, p.proposalId)), 'already_denied');
  const q = claim(e, K2); approve(e, A, q.proposalId);
  assert.equal(codeOf(() => exec(e, O, q.proposalId)), 'not_allowed');
  exec(e, K2, q.proposalId); assert.equal(finding(e).custodian, K2);
});

test('sensor claim revisions follow the same stale rules without a fake inventory agent', () => {
  const e = newEngine(); const p = claim(e, K); approve(e, A, p.proposalId);
  e.s.sensorFindings.findings[0].rev++;
  assert.equal(codeOf(() => exec(e, K, p.proposalId)), 'stale_proposal');
  assert.equal(prop(e, K, ids[0], 'claim-sensor-finding').status, 'proposed', 'a new proposal takes the finding\'s current revision');
  assert.equal(codeOf(() => prop(e, K, 'not-a-finding', 'claim-sensor-finding')), 'unknown_finding');
});

test('Privilege refuses every sensor claim transition, even when a proposal was seeded locally', () => {
  const e = new Engine(C, { agents: [], gateways: [] });
  assert.equal(codeOf(() => claim(e, K)), 'privilege_sensor_read_only');
  e.s.proposals.push({ id: 'prop-sensor', agentId: ids[0], kind: 'claim-sensor-finding', isSensorClaim: true, params: {}, reason: '', proposedBy: K, status: 'proposed', agentRev: 0, decidedBy: null, decision: null, comment: '', executedBy: null, result: null });
  assert.equal(codeOf(() => approve(e, A, 'prop-sensor')), 'privilege_sensor_read_only');
  e.s.proposals[0].status = 'approved';
  assert.equal(codeOf(() => exec(e, K, 'prop-sensor')), 'privilege_sensor_read_only');
  assert.equal(finding(e).status, 'Unowned');
});

test('Reset and each vertical reseed all four findings inside the existing workspace', () => {
  const e = newEngine(); const p = claim(e, K); approve(e, A, p.proposalId); exec(e, K, p.proposalId);
  e.reset(); assert.equal(finding(e).status, 'Unowned'); assert.equal(e.sensorState().findings.length, 4);
  for (const cast of Object.values(VERTICALS)) assert.equal(new Engine(cast).sensorState().findings.length, 4);
});

test('sensor HTTP reads, claims, Mock refusal, Real explanation, Reset and 32kb JSON errors', async () => {
  await withServer(async (url) => {
    let r = await fetch(`${url}/api/sensor-findings?mode=live`); const seeded = await r.json();
    assert.equal(r.status, 200); assert.equal(seeded.findings.length, 4);
    r = await fetch(`${url}/api/sensor-findings?mode=privilege`);
    assert.deepEqual(await r.json(), { mode: 'privilege', message: SENSOR_REAL_MESSAGE });
    r = await fetch(`${url}/api/proposals`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(live({ proposal: { actor: K, agentId: ids[0], kind: 'claim-sensor-finding', params: {}, reason: 'claim' } })) });
    const proposal = await r.json(); assert.equal(r.status, 200);
    r = await fetch(`${url}/api/proposals/${proposal.result.proposalId}/decision`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(live({ decision: { actor: A, decision: 'approve' } })) }); assert.equal(r.status, 200);
    r = await fetch(`${url}/api/proposals/${proposal.result.proposalId}/execute`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(live({ execute: { actor: K } })) }); assert.equal(r.status, 200);
    assert.equal((await (await fetch(`${url}/api/sensor-findings?mode=live`)).json()).findings[0].status, 'Registered');
    r = await fetch(`${url}/api/proposals`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'mock', proposal: { actor: K, agentId: ids[0], kind: 'claim-sensor-finding', params: {} } }) });
    assert.equal(r.status, 409); assert.equal((await r.json()).error, 'mock_is_read_only'); assert.match(r.headers.get('content-type'), /json/);
    r = await fetch(`${url}/api/proposals`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(live({ proposal: { actor: K, agentId: 'unknown', kind: 'claim-sensor-finding', params: {} } })) });
    assert.equal(r.status, 404); assert.equal((await r.json()).error, 'unknown_finding'); assert.match(r.headers.get('content-type'), /json/);
    r = await fetch(`${url}/api/reset`, { method: 'POST', headers: { origin: url }, body: '{}' }); assert.equal(r.status, 200);
    const mock = await (await fetch(`${url}/api/sensor-findings?mode=mock`)).json();
    assert.equal(mock.readOnly, true); assert.equal(mock.findings.length, 4); assert.equal(mock.findings[0].status, 'Unowned');
    const otherWorkspace = await (await fetch(`${url}/api/sensor-findings?mode=live`, { headers: W('sensor-other') })).json();
    assert.equal(otherWorkspace.findings[0].status, 'Unowned');
    const vertical = await (await fetch(`${url}/api/sensor-findings?mode=live&vertical=finance`)).json();
    assert.equal(vertical.findings.length, 4); assert.ok(vertical.findings.every((f) => f.labels.team === 'payments-platform'));
    assert.equal((await (await fetch(`${url}/api/sensor-findings?mode=live`)).json()).findings[0].status, 'Unowned');
    r = await fetch(`${url}/api/proposals`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'live', proposal: { actor: K, agentId: ids[0], kind: 'claim-sensor-finding', params: {}, reason: 'x'.repeat(33000) } }) });
    assert.equal(r.status, 413); assert.equal((await r.json()).error, 'payload_too_large');
    for (const reason of ['bad\u0000control', 'bad\u202ebidi']) {
      r = await fetch(`${url}/api/proposals`, { method: 'POST', headers: { origin: url, 'content-type': 'application/json' }, body: JSON.stringify(live({ proposal: { actor: K, agentId: ids[0], kind: 'claim-sensor-finding', params: {}, reason } })) });
      assert.equal(r.status, 400); assert.match(r.headers.get('content-type'), /json/);
      assert.ok(!JSON.stringify(await r.json()).includes(reason));
    }
  });
});
