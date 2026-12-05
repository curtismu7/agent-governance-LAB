import { fillDeep } from './cast.js';

export const SENSOR_EVIDENCE = 'documented (chart 0.1.11), not measured on Kubernetes';
export const OVERLAY_EVIDENCE = 'lab-invented: the sensor does not report this';
export const SENSOR_REAL_MESSAGE = 'Not read in Real: this lab reads applications, pacpolicys and tagpolicys only; sensor findings are not read.';
export const AWS_COMPARISON = "AWS Continuum for agents (gated preview, 2026-12) maps EKS agents' identity, permissions, models and tools and publishes them to AWS Agent Registry for owners to claim. Ping's sensor documents pod, namespace, labels and kind; the other columns here are lab-invented.";
export const AWS_SOURCE = "AWS What's New, 2026-12: Introducing AWS Continuum for agents (Gated Preview).";
const SENSOR_FIELDS = ['kind', 'match', 'evidenceValue', 'pod', 'namespace', 'node', 'cluster', 'labels'];
const sensorLabels = () => Object.fromEntries(SENSOR_FIELDS.map((f) => [f, SENSOR_EVIDENCE]));
const overlayLabels = () => ({ serviceAccount: OVERLAY_EVIDENCE, roleBinding: OVERLAY_EVIDENCE, excessiveAccess: OVERLAY_EVIDENCE });

// Documentation only: the chart and Docker-host observations in the sensor guide, not a live-cluster observation or a registry integration.
// The {{cast}} templates are filled for every vertical. The service account and binding are explicitly lab overlay, not sensor output.
export function seedSensorFindings(cast, agents = []) {
  const rows = fillDeep([
    { id: 'sensor-mcp-fetch', label: '{{castDomain1}} MCP fetch server', kind: 'mcp', match: 'args', evidenceValue: 'python -m mcp_server_fetch', pod: '{{castDomain1}}-mcp-fetch-7d9f8', namespace: 'agents', node: 'node-lab-1', labels: { app: '{{castDomain1}}-tools', team: '{{castTeam}}' }, note: 'Unowned MCP workload found by process arguments.' },
    { id: 'sensor-llm-llama', label: '{{castDomain2}} local model server', kind: 'llm', match: 'comm', evidenceValue: 'llama-server', pod: '{{castDomain2}}-llama-6f8c7', namespace: 'ml', node: 'node-lab-1', labels: { app: '{{castDomain2}}-model', team: '{{castTeam}}' }, note: 'Unowned local inference workload found by process name.', serviceAccount: '{{castDomain2}}-model-sa', roleBinding: 'cluster-admin', excessiveAccess: 'Excessive access (lab-invented): bound to cluster-admin' },
    { id: 'sensor-llm-host', label: '{{castDomain3}} outbound model connection', kind: 'llm', match: 'host-heuristic', evidenceValue: 'llm-provider.example', pod: '{{castDomain3}}-client-5b7d6', namespace: 'agents', node: 'node-lab-2', labels: { app: '{{castDomain3}}-client', team: '{{castTeam}}' }, note: 'Coarse match: a host-name heuristic may flag a metrics scrape or health check, not a model call.' },
    { id: 'sensor-inventory-match', label: '{{castDomain1}} registered MCP workload', kind: 'mcp', match: 'args', evidenceValue: 'python -m mcp_server_fetch', pod: '{{castDomain1}}-registered-4a6c5', namespace: 'agents', node: 'node-lab-2', labels: { app: '{{castDomain1}}-assistant', team: '{{castTeam}}', 'app-id': 'ag-bedrock-01' }, note: 'The app-id label matches the first scan\'s inventory.' },
  ], cast);
  const findings = rows.map((f) => ({ ...f, cluster: 'cluster-lab-1', rev: 0, custodian: null, status: 'Unowned', registryEntry: null, alreadyInInventory: null, fieldEvidence: { ...sensorLabels(), ...(f.serviceAccount ? overlayLabels() : {}) } }));
  const byId = new Map(agents.map((a) => [a.id, a]));
  for (const f of findings) {
    const agent = byId.get(f.labels['app-id']);
    if (agent) f.alreadyInInventory = `Already in inventory: ${agent.name}`;
    f.canClaim = !agent;
  }
  return { cluster: 'cluster-lab-1', sensorEvidence: SENSOR_EVIDENCE, overlayEvidence: OVERLAY_EVIDENCE, comparison: AWS_COMPARISON, source: AWS_SOURCE, findings };
}
