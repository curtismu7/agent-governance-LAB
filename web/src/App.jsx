import { useCallback, useEffect, useState } from "react";
import InventoryTab from "./components/InventoryTab";
import ReviewTab from "./components/ReviewTab";
import OwnershipTab from "./components/OwnershipTab";
import SyncTab from "./components/SyncTab";
import GatewayTab from "./components/GatewayTab";
import PrivateTab from "./components/PrivateTab";
import DiagramTab from "./components/DiagramTab";
import AgentGraphTab from "./components/AgentGraphTab";
import TalkTrack from "./components/TalkTrack";
import LastAction from "./components/LastAction";
import useLab from "./hooks/useLab";
import { getJson, postJson, resetWorkspace } from "./api";
import ShelfLink from "./components/ShelfLink";
import VerifyMark from "./components/VerifyMark.jsx";
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import HelpDialog from "./help-dialog/HelpDialog.jsx";
import { HELP_SECTIONS } from "./helpContent";
// Opened from Customer Agent LAB (UC-NHI1 routes here): strip + header Back only; no tab or vertical is preselected.
import ReturnLink from "./return-link/ReturnLink.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

export const TABS = [
  { id: "inventory", label: "Inventory" },
  { id: "review", label: "Permission review" },
  { id: "graph", label: "Agent graph" },
  { id: "ownership", label: "Ownership" },
  { id: "sync", label: "Safe sync" },
  { id: "gateway", label: "AgentCore gateway" },
  { id: "private", label: "Private network" },
  { id: "diagram", label: "Diagram" },
  { id: "talk", label: "Talk track" },
];
// The Real-or-mock modal replaced the long simulation banner. It never claims a mode before the page knows it: while /api/info is in flight, or if it failed,
// the modal gets mode={null} and renders nothing. Mock and Live are both simulated (Live is the lab's own local engine acting on your proposals), so both are the MOCK word with their own line;
// Real (the "privilege" mode) is a read-only fetch of your PingOne Privilege console.
const UNVERIFIED = "Every product claim is a Ping release claim, UNVERIFIED on our tenant (release 2026-11-02).";
export const MODE_LINES = {
  mock: `Everything on this page is simulated: tables from the lab's own governance engine, read-only; no cloud account, provider API, gateway or tenant is touched. ${UNVERIFIED}`,
  live: `Live is still simulated: the lab's own local engine acts on your proposals, approvals, syncs and gateway changes, loopback only, zero outbound network. ${UNVERIFIED}`,
  real: `Read-only against your live PingOne Privilege console: the inventory and the AgentCore gateway tab come from it, nothing is written to the tenant, and proposals, syncs, findings and the score are still the lab's own engine. ${UNVERIFIED}`,
};
// What the modal shows for a page mode (mode null = not known yet, nothing shown). Live gets its own storage key so switching Mock to Live shows the modal again.
export const modalFor = (mode) => (mode === "privilege"
  ? { mode: "real", line: MODE_LINES.real, storageKey: "agov-mode" }
  : mode === "live" ? { mode: "mock", line: MODE_LINES.live, storageKey: "agov-live" }
  : mode === "mock" ? { mode: "mock", line: MODE_LINES.mock, storageKey: "agov-mode" }
  : { mode: null, line: "", storageKey: "agov-mode" });
const WRITE_TABS = ["inventory", "ownership", "sync", "gateway", "private"];

const tabFromHash = () => { const h = window.location.hash.replace("#", ""); return TABS.some((t) => t.id === h) ? h : "inventory"; };
const THEMES = ["auto", "light", "dark"];
const savedTheme = () => { try { const t = window.localStorage.getItem("agov.theme"); return THEMES.includes(t) ? t : "auto"; } catch { return "auto"; } };
const savedFont = () => { try { const f = window.localStorage.getItem("agov.font"); return ["S", "M", "L"].includes(f) ? f : "M"; } catch { return "M"; } };

export default function App() {
  const [vertical, setVertical] = useState("airlines");
  const [story, setStory] = useState(null);
  const [info, setInfo] = useState(null);
  const [mode, setModeState] = useState(null);
  const [modeKnown, setModeKnown] = useState(false); // true once /api/info or a mode switch has answered; the modal shows nothing before that
  const [scenarioId, setScenarioId] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(tabFromHash());
  const [presenter, setPresenter] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [resetMsg, setResetMsg] = useState("");
  const [actorChoice, setActor] = useState("");
  const [theme, setTheme] = useState(savedTheme);
  const [fontStep, setFontStep] = useState(savedFont);
  const lab = useLab({ mode, vertical, scenario: scenarioId });

  useEffect(() => { getJson("/api/info").then((i) => { setInfo(i); setModeState((m) => m || i.mode || i.source); setModeKnown(true); }, () => setModeState((m) => m || "mock")); }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", theme);
    try { window.localStorage.setItem("agov.theme", theme); } catch { /* storage blocked */ }
  }, [theme]);
  useEffect(() => {
    applyFontSize(fontStep);
    try { window.localStorage.setItem("agov.font", fontStep); } catch { /* storage blocked */ }
  }, [fontStep]);
  useEffect(() => {
    let live = true; // a late story for a vertical the visitor has already left is dropped
    getJson(`/api/story?vertical=${encodeURIComponent(vertical)}`).then((j) => { if (live) { setStory(j); setError(null); } }, (e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [vertical]);
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  // Rule 19: switching is a server call (POST /api/mode with exactly {source}), then the data reloads so the modal,
  // mode chip and every tab reflect the mode the server answered with.
  const [modeError, setModeError] = useState(null);
  const [realNote, setRealNote] = useState(null);
  const [realFetched, setRealFetched] = useState(null);
  const setMode = async (m) => {
    setModeError(null);
    const r = await postJson("/api/mode", { source: m === "real" ? "real" : "mock" });
    if (!r.ok) { setModeError(r.body?.detail || r.body?.error || `HTTP ${r.status}`); return; }
    setModeState(r.body?.mode || r.body?.source || m);
    setModeKnown(true);
    setRealNote(r.body?.note === "real_without_privilege_settings" ? "Real opened as Live, the lab's own simulated local engine (loopback only): the Privilege settings are missing or not usable, so nothing is read from a Privilege console." : null);
    setRealFetched(r.body?.fetchedAt || null);
    await lab.reload();
  };
  const select = (id) => { setTab(id); try { window.history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } };
  const closeMenuOnTab = (event) => {
    if (!event.target.closest(".sheet > .sheet__nav a[href]")) return;
    const button = document.querySelector('[data-testid="menu-button"]');
    button?.click();
    button?.focus();
  };

  useEffect(() => {
    const on = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === "p" || e.key === "P") setPresenter((v) => !v);
      else if (e.key === "Escape") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // Reset: the server clears this workspace's engines (inventory, proposals, audit, sync runs, campaign, private network, gateways); the diagram goes back in place.
  const reset = useCallback(async () => {
    const ok = await resetWorkspace().catch(() => false);
    setResetSignal((n) => n + 1);
    await lab.reload();
    setResetMsg(ok ? "Reset: your workspace's inventory, proposals, audit trail, sync runs, campaign, private-network and gateway state are back to the start, and the diagram is back in place." : "Reset failed on the server; the view was reloaded.");
  }, [lab.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const roster = lab.state?.roster || [];
  // The acting user: the visitor's pick if it is still in the roster, else the first administrator.
  const actor = roster.some((p) => p.id === actorChoice) ? actorChoice : (roster.find((p) => p.role === "admin")?.id || "");
  const modal = modalFor(mode);
  const ready = story && mode;
  const props = { story, mode, vertical, lab, actor };
  return (
    <div className={`app${presenter ? " app--presenter" : ""}`}>
      <header className="shell-bar" onClick={closeMenuOnTab}>
        <div className="shell-brand">
          <span className="brand-mark" aria-hidden="true">◈</span>
          <span className="shell-brand__text">
            <h1>Agent Governance LAB</h1>
            <span className="shell-brand__tag">Agent inventory &amp; access control</span>
          </span>
          <span className={`mode-chip${mode === "privilege" ? " shell-badge--real" : ""}`} data-mode={mode === "privilege" ? "real" : "mock"} data-testid="mode">
            {mode === "privilege" ? "Privilege (Real, read-only)" : mode === "live" ? "Live (simulated)" : mode === "mock" ? "Mock" : "..."}
            <span className="sr-only">{mode === "live" ? " (local engine, loopback only)" : mode === "mock" ? " (tables)" : ""}</span>
          </span>
        </div>
        <nav className="shell-bar__nav" aria-label="Lab sections">
          {TABS.map((t) => (
            <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? "page" : undefined}
              onClick={(e) => { e.preventDefault(); select(t.id); }}>{t.label}</a>
          ))}
        </nav>
        <TopMenu
          mode={{ value: mode === "live" || mode === "privilege" ? "real" : "mock", onChange: setMode, realAvailable: true, realHint: "Live: the lab's own simulated local engine when Privilege is not configured. With Privilege settings: read-only console inventory.", realHintAlways: true }}
          shelfUrl={info?.shelfUrl || undefined}
          vertical={{ value: vertical, onChange: setVertical, options: story ? story.verticals : ["airlines"] }}
          theme={{ value: theme, onChange: setTheme }}
          extra={<>{!info?.shelfUrl && <ShelfLink />}<ReturnLink app="agent-governance-lab" variant="header" /><VerifyMark id="agent-governance-lab" /></>}
          fontSize={{ value: fontStep, onChange: setFontStep }}
          present={{ active: presenter, onToggle: () => setPresenter((v) => !v), label: "Presenter (P)" }}
          talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((v) => !v) }}
          help={{ onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" }}
          version={info?.version || null}
          onReset={reset}
        >
          <nav className="sheet__nav" aria-label="Lab sections">
            {TABS.map((t) => (
              <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? "page" : undefined}
                onClick={(e) => { e.preventDefault(); select(t.id); }}>{t.label}</a>
            ))}
            <label className="sheet__vertical">
              Vertical
              <select aria-label="Vertical" data-testid="sheet-vertical-select" value={vertical} onChange={(e) => setVertical(e.target.value)}>
                {(story?.verticals || ["airlines"]).map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </nav>
        </TopMenu>
      </header>
      <main className="page">
        <ReturnLink app="agent-governance-lab" />
        {(error || lab.error) && <div className="message-banner" data-type="error" role="alert"><h3>Could not load the lab</h3><p>{error || lab.error} Check that the lab server is running, then reload the page.</p></div>}
        {modeError && <div className="message-banner" data-type="error" role="alert" data-testid="mode-error"><h3>Could not switch mode</h3><p>{modeError} Choose the mode again to retry.</p></div>}
        {realNote && !modeError && <div className="message-banner" data-type="info" role="status" data-testid="real-note"><p>{realNote}</p></div>}
        {mode === "privilege" && realFetched && <p className="muted" data-testid="real-fetched">Live Privilege inventory fetched at {realFetched} (read-only).</p>}
        <p className="sr-only" role="status" aria-live="polite">{resetMsg}</p>
        {!presenter && (story || (mode === "live" && roster.length > 0)) && (
          <div className="page-head">
            {story && <p className="head__intro">{story.intro}</p>}
            {mode === "live" && roster.length > 0 && (
              <label className="inline">Act as{" "}
                <select value={actor} onChange={(e) => setActor(e.target.value)} data-testid="actor">
                  {roster.map((p) => <option key={p.id} value={p.id}>{p.id} ({p.role}{p.departed ? ", left" : ""})</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        <div id={`panel-${tab}`}>
          {error || lab.error ? null : !ready ? <p className="muted">Loading...</p> : (
            <>
              {mode === "mock" && lab.scenario && WRITE_TABS.includes(tab) && (
                <p className="muted" data-testid="scenario-note">Showing the end of the scripted scenario "{lab.scenario.title}". Pick another on the Inventory tab, or switch to Live to act yourself. Mock only reads tables.</p>
              )}
              {presenter && tab !== "talk" && (
                <aside className="presenter-say" data-testid="presenter-say" aria-label="Talk track">
                  {story.talkTrack.filter((t) => (story.presenterTalk[tab] || []).includes(t.id)).map((t) => <p key={t.id}><strong>{t.title}.</strong> {t.say}</p>)}
                </aside>
              )}
              {!lab.state ? <p className="muted">Loading...</p> : (
                <>
                  {tab === "inventory" && <InventoryTab {...props} scenarioId={scenarioId} setScenarioId={setScenarioId} resetSignal={resetSignal} />}
                  {tab === "review" && <ReviewTab {...props} />}
                  {tab === "ownership" && <OwnershipTab {...props} />}
                  {tab === "sync" && <SyncTab {...props} />}
                  {tab === "gateway" && <GatewayTab {...props} />}
                  {tab === "private" && <PrivateTab {...props} />}
                </>
              )}
              {tab === "graph" && <AgentGraphTab mode={mode} vertical={vertical} lab={lab} scenarioId={scenarioId} resetSignal={resetSignal} />}
              {tab === "diagram" && <DiagramTab vertical={vertical} resetSignal={resetSignal} />}
              {tab === "talk" && <TalkTrack talk={story.talkTrack} />}
              {mode === "live" && WRITE_TABS.includes(tab) && <LastAction last={lab.last} />}
            </>
          )}
        </div>
      </main>
      <ModeModal mode={modeKnown ? modal.mode : null} lines={{ mock: modal.line, real: modal.line }} storageKey={modal.storageKey} />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={story?.talkTrack ?? []} />
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/agent-governance-LAB#readme" />
    </div>
  );
}
