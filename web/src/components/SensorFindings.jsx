import { useEffect, useRef, useState } from "react";
import { getJson } from "../api";
import { visible } from "../safeText";
import { SourceTag } from "./Bits";

const LABELS = { kind: "Kind", match: "Matched by", evidenceValue: "Process / destination host", pod: "Pod", namespace: "Namespace", node: "Node", cluster: "Cluster", labels: "Labels", serviceAccount: "Service account", roleBinding: "Role binding", excessiveAccess: "Access" };
const FIELDS = Object.keys(LABELS);
const shape = { Unowned: "○", Registered: "✓", Excessive: "!" };
const evidence = (f, field) => <span className="muted" title={f.fieldEvidence[field]}>{f.fieldEvidence[field]}</span>;

// The guide's documented chart fields and the explicitly lab-invented overlay sit beside each finding. Nothing is a live sensor read or a provider/registry write.
export default function SensorFindings({ mode, vertical, lab, actor, resetSignal }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [admin, setAdmin] = useState("");
  const [busy, setBusy] = useState("");
  const [opened, setOpened] = useState(false);
  const readSeq = useRef(0);
  useEffect(() => () => { readSeq.current += 1; }, []);
  const load = async (next = true) => {
    const mine = ++readSeq.current;
    setOpened(next);
    if (!next) return;
    setError(null); setData(null);
    try { const nextData = await getJson(`/api/sensor-findings?mode=${encodeURIComponent(mode)}&vertical=${encodeURIComponent(vertical)}`); if (mine === readSeq.current) setData(nextData); }
    catch (e) { if (mine === readSeq.current) setError(e.message); }
  };
  useEffect(() => { if (resetSignal && opened) load(); }, [resetSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (action, findingId, proposalId = null) => {
    setBusy(action); setError(null);
    const suffix = proposalId ? `/${proposalId}/${action === "propose" ? "" : action === "approve" || action === "deny" ? "decision" : "execute"}` : "";
    const payloadKey = action === "propose" ? "proposal" : action === "approve" || action === "deny" ? "decision" : "execute";
    const payload = action === "propose" ? { actor, agentId: findingId, kind: "claim-sensor-finding", params: {}, reason: "Claim the finding in the lab-illustrated Agent Registry" } : action === "execute" ? { actor } : { actor: admin, decision: action, comment: `${action} the lab-illustrated Agent Registry claim` };
    try {
      const r = await lab.act("POST", `/api/proposals${suffix.replace(/\/$/, "")}`, { [payloadKey]: payload });
      if (r?.ok) await load();
    } catch { setError("Could not update the illustrated claim. Try again."); }
    finally { setBusy(""); }
  };
  return (
    <details open={opened} data-testid="sensor-panel" onToggle={(e) => { if (e.target === e.currentTarget) load(e.currentTarget.open); }}>
      <summary><span className="step-num" data-n="4" aria-hidden="true"></span>Found on Kubernetes (self-hosted sensor)</summary>
      {!opened && <p className="muted">Open to show four illustrative findings. They do not join the thirteen-source inventory.</p>}
      {opened && mode === "privilege" && data?.message && <p className="notice__body" data-testid="sensor-real-note">{visible(data.message)}</p>}
      {error && <div className="message-banner" data-type="error" role="alert"><p>Could not load sensor findings: {visible(error)}. Close and reopen to retry.</p></div>}
      {opened && !data && !error && <p className="muted">Loading sensor findings...</p>}
      {data?.findings && <>
        <div className="notice" data-tone="info"><span className="notice__icon" aria-hidden="true">i</span><span className="notice__title">Documented chart fields, illustrative claim</span><p className="notice__body">One Helm daemonset per node observes from the kernel (eBPF), not the request path. Chart 0.1.11 was observed on a Docker host, not exercised end to end on a live Kubernetes cluster or seen on our tenant. The claim workflow is lab-illustrated: no Kubernetes or registry call is made, and these findings never change the thirteen-source counts.</p></div>
        <div className="chips"><SourceTag source="reading" label={data.sensorEvidence} /><SourceTag source="invented" label={data.overlayEvidence} /></div>
        <div className="scroll" tabIndex="0" role="region" aria-label="Kubernetes sensor evidence table" onKeyDown={(e) => { if (["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"].includes(e.key)) { e.preventDefault(); const amount = e.key === "ArrowLeft" ? -40 : e.key === "ArrowRight" ? 40 : e.key === "PageUp" ? -e.currentTarget.clientWidth * 0.9 : e.key === "PageDown" ? e.currentTarget.clientWidth * 0.9 : e.key === "Home" ? -e.currentTarget.scrollLeft : e.currentTarget.scrollWidth; e.currentTarget.scrollLeft += amount; } }}><table className="tbl tbl--wide sensor-evidence" data-testid="sensor-findings">
          <caption>Illustrative findings in {data.cluster}</caption>
          <thead><tr><th>Finding</th><th>Sensor evidence</th><th>Status / ownership</th><th>Lab claim</th></tr></thead>
          <tbody>{data.findings.map((f) => {
            const proposal = data.proposals?.find((p) => p.agentId === f.id && ["proposed", "approved"].includes(p.status));
            const canPropose = Boolean(f.canClaim) && f.status === "Unowned" && !proposal && !lab.readOnly && actor && lab.state.roster.some((p) => p.id === actor && p.role === "custodian" && !p.departed);
            return <tr key={f.id} data-testid={f.id}>
              <td><code>{visible(f.label)}</code><p className="muted">{visible(f.note)}</p>{f.alreadyInInventory && <p data-testid={`sensor-inventory-${f.id}`}>{visible(f.alreadyInInventory)}</p>}</td>
              <td><dl>{FIELDS.filter((field) => f[field] !== undefined && f[field] !== null).map((field) => <div key={field}><dt>{LABELS[field]}:</dt><dd data-testid={`sensor-evidence-${f.id}-${field}`}><code>{visible(typeof f[field] === "object" ? JSON.stringify(f[field]) : f[field])}</code>{field === "excessiveAccess" && <span className="tag" data-state="warn" data-testid="sensor-excessive"><span aria-hidden="true">{shape.Excessive}</span> Excessive access (lab-invented)</span>}<br />{evidence(f, field)}</dd></div>)}</dl></td>
              <td><span className="tag" data-state={f.status === "Registered" ? "ok" : "warn"} data-testid={`sensor-status-${f.id}`}><span aria-hidden="true">{shape[f.status]}</span> {f.status}</span>{f.custodian && <p>Custodian: <code>{visible(f.custodian)}</code></p>}{f.registryEntry && <p className="sensor-registry" data-testid={`sensor-registry-${f.id}`}>{visible(f.registryEntry)}</p>}{proposal && <p className="sensor-claim-status" data-testid={`sensor-proposal-${f.id}`}>Claim {proposal.status}: {proposal.id}; proposed by {proposal.proposedBy}{proposal.decidedBy ? `; decided by ${proposal.decidedBy}` : ""}. {proposal.status === "approved" ? "Execute to finish the illustration." : "Choose an administrator and approve or deny."}</p>}</td>
              <td>
                {f.alreadyInInventory ? <span className="muted">No claim: already inventoried.</span> : f.status === "Unowned" && <>
                  {lab.readOnly ? <><p className="muted" data-testid="sensor-read-only">Mock mode only reads tables: switch to Live to act.</p></> : <>
                    {!proposal && <button type="button" className={f.id === "sensor-mcp-fetch" ? "primary" : undefined} disabled={!canPropose || busy !== ""} title={canPropose ? "Propose this claim as the selected custodian" : "Choose a present custodian in Act as"} onClick={() => act("propose", f.id)} data-testid={`sensor-claim-${f.id}`}>Claim to registry (lab illustration)</button>}
                    {proposal?.status === "proposed" && <div className="sensor-claim-controls"><label>Approver <select aria-label={`Approver for ${f.id}`} value={admin} onChange={(e) => setAdmin(e.target.value)} data-testid="sensor-approver"><option value="">Choose administrator</option>{lab.state.roster.filter((p) => p.role === "admin" && !p.departed && p.id !== proposal.proposedBy).map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}</select></label><button type="button" disabled={!admin || busy !== ""} onClick={() => act("approve", f.id, proposal.id)} data-testid={`sensor-approve-${f.id}`}>Approve claim</button><button type="button" disabled={!admin || busy !== ""} onClick={() => act("deny", f.id, proposal.id)} data-testid={`sensor-deny-${f.id}`}>Deny claim</button></div>}
                    {proposal?.status === "approved" && <button type="button" disabled={busy !== "" || (actor !== proposal.proposedBy && !lab.state.roster.some((p) => p.id === actor && p.role === "admin"))} title="The proposer or an administrator executes the approved claim" onClick={() => act("execute", f.id, proposal.id)} data-testid={`sensor-execute-${f.id}`}>Execute illustrated claim</button>}
                  </>}
                </>}
              </td>
            </tr>;
          })}
          </tbody>
        </table></div>
        <details data-testid="sensor-comparison"><summary>AWS comparison and evidence limits</summary><p>{data.comparison}</p><p className="muted">Source: {data.source}</p><p className="muted">The sensor guide documents no service account, RBAC, IAM role, model name or tool list for an observed workload. Those fields are not inferred here. Registration/ownership of a Ping sensor finding is not documented; Registered and the Agent Registry entry are this lab's illustration only.</p></details>
      </>}
    </details>
  );
}
