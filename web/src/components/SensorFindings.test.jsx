import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { createApp, startHttpServer } from "../../../server/src/app";
import { createHealth } from "../../../server/src/health";
import { forgetWorkspace, workspaceId } from "../workspace";
import { VERTICALS } from "../../../server/src/cast";

let server; let base; const realFetch = globalThis.fetch; let ws = 0;
const C = VERTICALS.airlines;
const T = { timeout: 15000 };
beforeAll(async () => {
  const health = createHealth({ runChecks: async () => [], intervalMs: 3600000 });
  ({ server, url: base } = await startHttpServer({ port: 0, host: "127.0.0.1", app: createApp({ health, configFile: "/nonexistent/customer.config.json" }) }));
  base = base.replace(/\/$/, "");
  globalThis.fetch = async (url, init = {}) => realFetch(typeof url === "string" && url.startsWith("/") ? `${base}${url}` : url, { ...init, headers: { origin: base, "x-workspace": `sensor-ui-${ws}`, ...(init.headers || {}) } });
});
afterAll(async () => { globalThis.fetch = realFetch; await new Promise((r) => server.close(r)); });
beforeEach(async () => {
  cleanup(); ws += 1; forgetWorkspace();
  try { window.localStorage.clear(); window.sessionStorage.clear(); } catch { /* ignored */ }
  window.location.hash = "";
  await realFetch(`${base}/api/mode`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ source: "mock" }) });
});
const openPanel = async () => {
  const panel = await screen.findByTestId("sensor-panel", {}, T);
  if (!panel.open) { panel.open = true; fireEvent(panel, new Event("toggle")); }
  await screen.findByTestId("sensor-findings", {}, T);
  return panel;
};
const open = async () => { render(<App />); return openPanel(); };
const switchLive = async () => {
  await userEvent.click(screen.getByTestId("mode-real"));
  await screen.findByTestId("actor", {}, T);
  await waitFor(() => expect(screen.getByTestId("tile-live")).toHaveTextContent("23"), T);
};
const selectActor = (who) => userEvent.selectOptions(screen.getByTestId("actor"), who);
const closeModal = async () => { const b = screen.queryByTestId("mode-modal-ok"); if (b) await userEvent.click(b); };

describe("Kubernetes self-hosted sensor panel", () => {
  it("Mock shows four separately labelled findings, a warning access chip and no F4 or write action", async () => {
    await open();
    expect(screen.getByTestId("tile-live")).toHaveTextContent("23");
    for (const id of ["mcp-fetch", "llm-llama", "llm-host", "inventory-match"]) expect(screen.getByTestId(`sensor-${id}`)).toBeInTheDocument();
    expect(screen.getByTestId("sensor-evidence-sensor-mcp-fetch-kind")).toHaveTextContent("documented (chart 0.1.11), not measured on Kubernetes");
    expect(screen.getByTestId("sensor-evidence-sensor-mcp-fetch-labels")).toHaveTextContent("documented (chart 0.1.11), not measured on Kubernetes");
    expect(screen.getByTestId("sensor-evidence-sensor-llm-llama-serviceAccount")).toHaveTextContent("lab-invented: the sensor does not report this");
    expect(screen.getByTestId("sensor-evidence-sensor-llm-llama-roleBinding")).toHaveTextContent("cluster-admin");
    expect(screen.getByTestId("sensor-excessive")).toHaveAttribute("data-state", "warn");
    expect(screen.getByTestId("sensor-excessive")).toHaveTextContent("! Excessive access (lab-invented)");
    expect(screen.getByTestId("sensor-llm-host")).toHaveTextContent(/Coarse match.*metrics scrape.*health check/);
    expect(screen.getByTestId("sensor-inventory-sensor-inventory-match")).toHaveTextContent(/^Already in inventory: /);
    expect(screen.queryByRole("button", { name: "Claim to registry (lab illustration)" })).toBeNull();
    expect(screen.getAllByTestId("sensor-read-only")).toHaveLength(3);
    expect(screen.getAllByTestId("sensor-read-only")[0]).toHaveTextContent(/Mock mode only reads tables.*Live to act/);
    const comparison = screen.getByTestId("sensor-comparison"); comparison.open = true; fireEvent(comparison, new Event("toggle"));
    expect(screen.getByTestId("sensor-comparison")).toHaveTextContent("AWS Continuum for agents (gated preview, 2026-12) maps EKS agents' identity, permissions, models and tools and publishes them to AWS Agent Registry for owners to claim.");
    expect(screen.getByTestId("sensor-comparison")).toHaveTextContent("AWS What's New, 2026-12");
  });

  it("Live illustrates propose, approve and execute, leaving the inventory totals unchanged; Reset reseeds", async () => {
    await open(); await closeModal(); await switchLive(); await closeModal(); await openPanel();
    await selectActor(C.castCustodian);
    await userEvent.click(screen.getByTestId("sensor-claim-sensor-mcp-fetch"));
    const proposal = await screen.findByTestId("sensor-proposal-sensor-mcp-fetch", {}, T);
    expect(proposal).toHaveTextContent(/Claim proposed.*proposed by/);
    expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveTextContent("Unowned");
    expect(screen.getByTestId("tile-live")).toHaveTextContent("23"); expect(screen.getByTestId("tile-open")).toHaveTextContent("0");
    await selectActor(C.castAdmin);
    await userEvent.selectOptions(screen.getByTestId("sensor-approver"), C.castAdmin);
    await userEvent.click(screen.getByTestId("sensor-approve-sensor-mcp-fetch"));
    await waitFor(() => expect(screen.getByTestId("sensor-proposal-sensor-mcp-fetch")).toHaveTextContent(/Claim approved.*decided by/), T);
    expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveTextContent("Unowned");
    await selectActor(C.castCustodian);
    await userEvent.click(screen.getByTestId("sensor-execute-sensor-mcp-fetch"));
    await waitFor(() => expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveTextContent("✓ Registered"), T);
    expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveAttribute("data-state", "ok");
    expect(screen.getByTestId("sensor-registry-sensor-mcp-fetch")).toHaveTextContent(/^Agent Registry entry \(lab\): /);
    expect(screen.getByTestId("tile-live")).toHaveTextContent("23"); expect(screen.getByTestId("tile-recent")).toHaveTextContent("23"); expect(screen.getByTestId("tile-open")).toHaveTextContent("0");
    await userEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("sensor-panel")).toHaveAttribute("open", ""), T);
    await openPanel();
    await waitFor(() => expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveTextContent("Unowned"), T);
  }, 30000);

  it("a denied claim cannot be approved again and a new claim can be proposed", async () => {
    await open(); await closeModal(); await switchLive(); await closeModal(); await openPanel();
    await selectActor(C.castCustodian2);
    await userEvent.click(screen.getByTestId("sensor-claim-sensor-llm-llama"));
    await screen.findByTestId("sensor-deny-sensor-llm-llama", {}, T);
    await selectActor(C.castAdmin2);
    await userEvent.selectOptions(screen.getByTestId("sensor-approver"), C.castAdmin2);
    await userEvent.click(screen.getByTestId("sensor-deny-sensor-llm-llama"));
    await waitFor(() => expect(screen.queryByTestId("sensor-deny-sensor-llm-llama")).toBeNull(), T);
    await waitFor(() => expect(screen.getByTestId("sensor-status-sensor-llm-llama")).toHaveTextContent("Unowned"), T);
    await selectActor(C.castCustodian2);
    await waitFor(() => expect(screen.getByTestId("sensor-claim-sensor-llm-llama")).toBeEnabled(), T);
    await userEvent.click(screen.getByTestId("sensor-claim-sensor-llm-llama"));
    await screen.findByTestId("sensor-deny-sensor-llm-llama", {}, T);
    const id = (screen.getByTestId("sensor-proposal-sensor-llm-llama").textContent.match(/prop-\d+/) || [])[0];
    await userEvent.selectOptions(screen.getByTestId("sensor-approver"), C.castAdmin2);
    await userEvent.click(screen.getByTestId("sensor-deny-sensor-llm-llama"));
    await waitFor(() => expect(screen.getByTestId("sensor-claim-sensor-llm-llama")).toBeEnabled(), T);
    const r = await fetch(`/api/proposals/${id}/decision`, { method: "POST", headers: { "content-type": "application/json", "x-workspace": workspaceId() }, body: JSON.stringify({ mode: "live", vertical: "airlines", decision: { actor: C.castAdmin, decision: "approve" } }) });
    const decision = await r.json(); expect(decision.error).toBe("already_denied"); expect(r.status).toBe(409);
  }, 30000);

  it("recovers from a rejected claim and scrolls the evidence region from the keyboard", async () => {
    const original = globalThis.fetch;
    await open(); await closeModal(); await switchLive(); await closeModal();
    await waitFor(() => expect(screen.queryByTestId("sensor-findings")).toBeNull(), T); await openPanel();
    await selectActor(C.castCustodian);
    globalThis.fetch = (url, init) => String(url).startsWith("/api/proposals") ? Promise.reject(new TypeError("offline")) : original(url, init);
    await userEvent.click(screen.getByTestId("sensor-claim-sensor-mcp-fetch"));
    expect(await screen.findByRole("alert", {}, T)).toHaveTextContent("Could not update the illustrated claim");
    expect(screen.getByTestId("sensor-claim-sensor-mcp-fetch")).toBeEnabled();
    globalThis.fetch = original;
    await userEvent.click(screen.getByTestId("sensor-claim-sensor-mcp-fetch"));
    expect(await screen.findByTestId("sensor-proposal-sensor-mcp-fetch", {}, T)).toHaveTextContent("Claim proposed");
    const region = screen.getByRole("region", { name: "Kubernetes sensor evidence table" });
    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(region.scrollLeft).toBeGreaterThan(0);
  }, 30000);

  it("the member and wrong actor cannot claim; the vertical switch keeps ids and fills only its own business words", async () => {
    await open(); await closeModal(); await switchLive(); await closeModal();
    await waitFor(() => expect(screen.queryByTestId("sensor-findings")).toBeNull(), T);
    await openPanel();
    await selectActor(C.castOutsider);
    expect(screen.getByTestId("sensor-claim-sensor-mcp-fetch")).toBeDisabled();
    await selectActor(C.castCustodian3);
    expect(screen.getByTestId("sensor-claim-sensor-mcp-fetch")).toBeEnabled();
    await userEvent.click(screen.getByTestId("view-menu"));
    await userEvent.click(screen.getByTestId("view-vertical-finance"));
    await waitFor(() => expect(screen.queryByTestId("sensor-findings")).toBeNull(), T); await openPanel();
    expect(screen.getByTestId("sensor-mcp-fetch")).toHaveTextContent(VERTICALS.finance.castTeam);
    expect(screen.getByTestId("sensor-llm-host")).toHaveTextContent(VERTICALS.finance.castDomain3);
    expect(screen.getByTestId("sensor-findings")).not.toHaveTextContent(C.castBrand);
    expect(screen.getByTestId("sensor-status-sensor-mcp-fetch")).toHaveTextContent("Unowned");
  }, 30000);

  it("Privilege shows only the honest no-read explanation, without introducing tenant access", async () => {
    // Stub only the mode read and sensor read: no credentials, tenant fetch or underlying Real world is created.
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith("/api/info")) return new Response(JSON.stringify({ mode: "privilege", source: "real", realAvailable: true, simulated: false, version: null }), { status: 200, headers: { "content-type": "application/json" } });
      if (String(url).startsWith("/api/sensor-findings?mode=privilege")) return realFetch(`${base}/api/sensor-findings?mode=privilege`, init);
      if (String(url).startsWith("/api/state")) return realFetch(`${base}/api/state?mode=mock&vertical=airlines`, init);
      if (String(url).startsWith("/api/story")) return realFetch(`${base}${url}`, init);
      throw new Error(`unexpected request ${String(url)}`);
    };
    render(<App />); const panel = await screen.findByTestId("sensor-panel", {}, T); panel.open = true; fireEvent(panel, new Event("toggle"));
    expect(await screen.findByTestId("sensor-real-note", {}, T)).toHaveTextContent("Not read in Real: this lab reads applications, pacpolicys and tagpolicys only; sensor findings are not read.");
    expect(screen.queryByTestId("sensor-findings")).toBeNull();
    expect(screen.getByTestId("sensor-panel").textContent).not.toContain("llm-provider.example");
    expect(screen.getByTestId("sensor-panel").textContent).not.toContain("Claim to registry");
  });
});
