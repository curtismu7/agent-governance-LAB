import { useEffect, useMemo, useState } from "react";
import PatternDiagram from "./PatternDiagram";
import { ClaimTag, LevelTag, SourceTag, StatusTag } from "./Bits";
import { getJson } from "../api";
import { visible } from "../safeText";

// Agent graph: a cross-platform, normalized graph of what each agent can reach, drawn from THIS lab's own inventory (the same agents and the same findings every
// other tab reads: no second source of truth). The deck describes the idea; the graph, its layout, its highlighting and the auditor trail are the lab's illustration.
const ENTRY_SKIP = new Set(["n", "at", "kind", "actor"]);
const entryText = (e) => Object.entries(e).filter(([k]) => !ENTRY_SKIP.has(k)).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ");

function Trail({ trail }) {
  const a = trail.agent;
  return (
    <section className="panel" aria-label={`Auditor trail for ${a.name}`} data-testid="trail">
      <h3 className="panel__sub">Auditor trail: <span data-testid="trail-name">{visible(a.name)}</span> <SourceTag source="invented" label="lab-invented view" /></h3>
      <p className="muted">One agent, one page: who answers for it, what it can reach, what the review found and every log entry the lab already has for it. {a.sourceName}, {a.scope}. <StatusTag status={a.status} /> <LevelTag level={a.level} name={a.levelName} /></p>
      {trail.note && <p className="muted" data-testid="trail-note">{trail.note}</p>}
      <div className="cols">
        <div>
          <h4 className="hops__title">Owner</h4>
          <p data-testid="trail-owner">{trail.owner ? <>{visible(trail.owner.id)} ({trail.owner.role}){trail.owner.departed ? <> <span className="tag" data-state="bad">has left</span></> : null}</> : <span className="tag" data-state="bad">no custodian</span>}</p>
          <h4 className="hops__title">What it can reach</h4>
          <ul className="plain" data-testid="trail-reach">
            <li>Runs as <strong>{visible(trail.reach.identity.name)}</strong> ({trail.reach.identity.kind}).</li>
            {trail.reach.grants.map((g, i) => <li key={`g${i}`}>{g.kind === "identity" ? "Can act as" : "Can reach"} <strong>{visible(g.name)}</strong>: {g.access.join(", ")}{g.risk.length ? <> <span className="tag" data-state="bad">{g.risk.join(", ")}</span></> : null}</li>)}
            {trail.reach.tools.map((t, i) => <li key={`t${i}`}>Calls tool <strong>{visible(t.name)}</strong> ({t.write ? "writes" : "read-only"}{t.egress ? ", sends data out" : ""}).</li>)}
            {trail.reach.data.map((k, i) => <li key={`k${i}`}>Reads knowledge base <strong>{visible(k.name)}</strong> ({k.sensitivity}).</li>)}
            {trail.reach.subAgents.map((s, i) => <li key={`s${i}`}>Delegates to <strong>{visible(s.id)}</strong>{s.inInventory ? "" : <> <span className="tag" data-state="bad">not in the inventory</span></>}.</li>)}
          </ul>
        </div>
        <div>
          <h4 className="hops__title">What the permission review found</h4>
          {trail.findings.length === 0 ? <p className="muted" data-testid="trail-findings">No reach or ownership finding on this agent.</p> : (
            <ul className="plain" data-testid="trail-findings">{trail.findings.map((f) => <li key={f.id}><strong>{f.id} {f.name}</strong>: {visible(f.detail)}</li>)}</ul>
          )}
          <h4 className="hops__title">Sync runs that saw it</h4>
          {trail.syncs.length === 0 ? <p className="muted">None.</p> : <ul className="plain" data-testid="trail-syncs">{trail.syncs.map((s, i) => <li key={i}>{s.run}: {s.event}</li>)}</ul>}
        </div>
      </div>
      <h4 className="hops__title">Activity log (the entries the lab already holds for this agent, oldest first)</h4>
      {trail.log.length === 0 ? <p className="muted" data-testid="trail-log-empty">No log entry yet: nobody has proposed, approved or refused anything for this agent. Use Live to make some.</p> : (
        <div className="scroll"><table className="tbl tbl--wide" data-testid="trail-log">
          <thead><tr><th>#</th><th>Logical time</th><th>What</th><th>Who</th><th>Detail</th></tr></thead>
          <tbody>{trail.log.map((e) => <tr key={e.n}><td>{e.n}</td><td>{visible(e.at)}</td><td>{visible(e.kind)}</td><td>{visible(e.actor)}</td><td>{visible(entryText(e))}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

export default function AgentGraphTab({ mode, vertical, lab, scenarioId, resetSignal }) {
  const [view, setView] = useState("risky");
  const [agent, setAgent] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [openBox, setOpenBox] = useState(null);
  const scenario = mode === "mock" ? (scenarioId || lab.scenario?.id || "") : "";
  useEffect(() => {
    let live = true; // a late answer for a mode, vertical, view or agent the visitor has already left is dropped
    const q = `mode=${mode}&vertical=${encodeURIComponent(vertical)}&view=${encodeURIComponent(view)}${agent ? `&agent=${encodeURIComponent(agent)}` : ""}${scenario ? `&scenario=${encodeURIComponent(scenario)}` : ""}`;
    getJson(`/api/agent-graph?${q}`).then((j) => { if (live) { setData(j); setError(null); } }, (e) => { if (!live) return; if (agent && /404/.test(e.message)) setAgent(""); else setError(e.message); });
    return () => { live = false; };
  }, [mode, vertical, view, agent, scenario, lab.state]);
  // A different mode or vertical clears the page; a different view or agent keeps the old picture, said to be updating, until its answer arrives.
  const now = data && data.mode === mode && data.vertical === vertical ? data : null;
  const pending = !!now && (now.view !== view || (now.agent ?? "") !== agent);
  useEffect(() => { setView("risky"); setAgent(""); setOpenBox(null); }, [mode, vertical]);
  useEffect(() => { if (now && !now.views.some((v) => v.id === view)) setView("risky"); }, [now, view]);
  const d = now?.diagram ?? null;
  const key = useMemo(() => (d ? `${mode}|${vertical}|${view}|${agent}|${d.nodes.map((n) => `${n.id}${n.x}${n.y}`).join(",")}` : "none"), [d, mode, vertical, view, agent]);
  const opened = d && openBox ? d.nodes.find((n) => n.id === openBox) : null;
  const s = now?.summary;

  return (
    <div className="stack">
      <section className="panel" data-testid="graph-intro">
        <h2 className="panel__title"><span className="step-num" data-n="1" aria-hidden="true"></span>Agent graph <ClaimTag /> <SourceTag source="invented" label="lab-invented illustration" /></h2>
        <p className="muted">The deck describes a cross-platform, normalized agent graph: what each agent can reach, the risky patterns, and one trail for an auditor. This tab is the lab's own illustration of that idea, drawn from this lab's inventory (no second source of truth), and no product behaviour is claimed. Details under the picture.</p>
        <div className="seg" role="group" aria-label="Which agents to draw" data-testid="graph-views">
          {(now?.views ?? [{ id: "risky", label: "Risky patterns" }]).map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => { setView(v.id); setOpenBox(null); }} data-testid={`graph-view-${v.id}`}>{v.label}{v.agents != null ? ` (${v.agents})` : ""}</button>
          ))}
        </div>
        <label className="inline">Auditor trail for{" "}
          <select value={agent} onChange={(e) => { setAgent(e.target.value); setOpenBox(null); }} data-testid="graph-agent" disabled={!now || now.agents.length === 0}>
            <option value="">no agent selected</option>
            {(now?.agents ?? []).map((a) => <option key={a.id} value={a.id}>{visible(a.name)} ({a.sourceName}{a.status === "active" ? "" : `, ${a.status}`})</option>)}
          </select>
        </label>
      </section>

      {error && <div className="notice" data-tone="error" role="alert" data-testid="graph-error"><span className="notice__icon" aria-hidden="true">!</span><span className="notice__title">Could not load the graph</span><p className="notice__body">{error} Choose another view or agent to try again. The rest of the lab still works.</p></div>}
      {!now && !error && <p className="muted">Loading...</p>}
      {pending && <p className="muted" role="status" data-testid="graph-updating">Updating the graph...</p>}

      {now?.empty && (
        <section className="panel" data-state="warn" data-testid="graph-empty">
          <h3 className="panel__sub">No scan yet</h3>
          <p>There are no agents in this inventory, so there is nothing to draw. Run a sync on the Safe sync tab (in Live), or open the Inventory tab to see the scripted scenarios (in Mock). The graph appears as soon as an agent is discovered.</p>
        </section>
      )}
      {now && !now.empty && now.emptyView && (
        <section className="panel" data-state="warn" data-testid="graph-empty-view">
          <h3 className="panel__sub">No agents in this view</h3>
          <p>No agent in the inventory matches this view. Pick another one above.</p>
        </section>
      )}

      {s && d && (
        <section className="panel" aria-label="The graph" data-testid="graph-panel">
          <p className="muted" data-testid="graph-summary">
            Drawn: {s.drawn} of {s.poolSize || s.drawn} agent{s.drawn === 1 ? "" : "s"} in this view, {s.nodes} boxes, {s.edges} arrows. Highlighted: {s.highlighted} pattern{s.highlighted === 1 ? "" : "s"} the permission review already scores ({s.walked} arrow{s.walked === 1 ? "" : "s"} for Simulate to walk).
          </p>
          {s.unknown > 0 && <p className="muted" data-testid="graph-partial">{s.unknown} agent{s.unknown === 1 ? " is" : "s are"} unknown: the provider did not answer on the last sync. They stay in the graph, dimmed and labelled unknown. Unknown is not gone, and nothing was deleted.</p>}
          {s.omitted > 0 && <p className="muted" data-testid="graph-omitted">{s.omitted} more agent{s.omitted === 1 ? " is" : "s are"} in this view but not drawn: one picture holds at most 60 boxes. The highest scores are drawn first. Pick a platform or an agent to see the rest.</p>}
          <PatternDiagram key={key} pattern={d} resetSignal={resetSignal} onOpen={setOpenBox}
            note={opened && opened.type === "agent" && opened.ref ? (
              <p className="muted" data-testid="graph-open">
                Open box: {visible(opened.full || opened.label)}.{" "}
                <button type="button" onClick={() => setAgent(opened.ref)} data-testid="graph-open-trail">Show the auditor trail for this agent</button>
              </p>
            ) : null} />
          <details>
            <summary>How to read it, and what is highlighted</summary>
            <p className="muted">What this is: the same agents, identities and findings every other tab reads, with one box shape for all thirteen sources. The graph, the layout, the highlighting and the trail are lab-invented; the deck states no availability for the graph itself (an earlier deck lists Access Visualization as Planned), and the lab does not resolve that. Left to right: custodian, agent, the tools and knowledge bases it can use, the execution identity it runs as, and the resources that identity can reach. Every arrow is an ownership or a can-reach relation. Heavier amber outlines and arrows are the lab's existing findings, always named in words. A grant that no tool of the agent uses is labelled (unused). Dimmed means unknown, not gone. Simulate walks the highlighted arrows by score; with an agent selected it walks that agent's own arrows. Nothing seeded reaches across platforms, so the graph shows it only as a custodian who owns agents on more than one platform.</p>
            <ul className="plain" data-testid="graph-legend">{now.legend.map((f) => <li key={f.id}><strong>{f.id} {f.name}.</strong> {f.says}</li>)}</ul>
          </details>
        </section>
      )}

      {s && d && now.highlights.length > 0 && (
        <section className="panel" aria-label="Highlighted patterns" data-testid="graph-highlights">
          <h3 className="panel__sub">Highlighted patterns</h3>
          <div className="scroll"><table className="tbl tbl--wide">
            <thead><tr><th>Agent</th><th>Pattern (the lab's own finding)</th><th>Why</th></tr></thead>
            <tbody>{now.highlights.map((h, i) => (
              <tr key={`${h.agentId}-${h.id}-${i}`}><td><button type="button" onClick={() => setAgent(h.agentId)} data-testid={`hl-${h.agentId}-${h.id}`}>{visible(h.agentName)}</button></td><td>{h.id} {h.name}</td><td>{visible(h.detail)}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {s && d && now.highlights.length === 0 && <p className="muted" data-testid="graph-clean">Nothing in this view matches a reach or ownership finding.</p>}

      {now?.trail && <Trail trail={now.trail} />}
    </div>
  );
}
