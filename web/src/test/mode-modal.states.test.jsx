// The Real-or-mock modal's mapping from this lab's modes to the word and the line: mock and live are both simulated (the MOCK word, each with its own line,
// and Live has its own storage key so switching Mock to Live shows it again); the "privilege" mode (a read-only fetch of the Privilege console) is REAL.
// Like App.test.jsx, the UI runs against the real Express app on a loopback port started inside the test; only /api/info is replaced for the Real case.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { createApp, startHttpServer } from "../../../server/src/app.js";
import { createHealth } from "../../../server/src/health.js";
import App, { MODE_LINES, modalFor } from "../App";

let server; let base; const realFetch = globalThis.fetch;
let infoMode = null; // when set, /api/info answers this mode (the server itself never reports "privilege" without Privilege settings)
beforeAll(async () => {
  const health = createHealth({ runChecks: async () => [], intervalMs: 3_600_000 });
  ({ server, url: base } = await startHttpServer({ port: 0, host: "127.0.0.1", app: createApp({ health, configFile: "/nonexistent/customer.config.json" }) }));
  base = base.replace(/\/$/, "");
  globalThis.fetch = async (u, init = {}) => {
    const res = await realFetch(typeof u === "string" && u.startsWith("/") ? `${base}${u}` : u, { ...init, headers: { origin: base, ...(init.headers || {}) } });
    if (infoMode && u === "/api/info") { const body = await res.json(); return new Response(JSON.stringify({ ...body, mode: infoMode, source: infoMode }), { headers: { "content-type": "application/json" } }); }
    return res;
  };
});
afterAll(async () => { globalThis.fetch = realFetch; await new Promise((r) => server.close(r)); });
afterEach(() => { cleanup(); infoMode = null; sessionStorage.clear(); });
const T = { timeout: 20000 };

describe("modalFor", () => {
  it("maps every mode the page can be in to a word, a line and a storage key, and the lines carry the UNVERIFIED label", () => {
    expect(modalFor("mock")).toEqual({ mode: "mock", line: MODE_LINES.mock, storageKey: "agov-mode" });
    expect(modalFor("live")).toEqual({ mode: "mock", line: MODE_LINES.live, storageKey: "agov-live" });
    expect(modalFor("privilege")).toEqual({ mode: "real", line: MODE_LINES.real, storageKey: "agov-mode" });
    for (const unknown of [null, undefined, "", "nope"]) expect(modalFor(unknown)).toEqual({ mode: null, line: "", storageKey: "agov-mode" });
    for (const line of Object.values(MODE_LINES)) expect(line).toMatch(/Ping release claim, UNVERIFIED on our tenant \(release 2026-11-02\)/);
    expect(MODE_LINES.live).toMatch(/loopback only, zero outbound network/);
    expect(MODE_LINES.real).toMatch(/nothing is written to the tenant/);
    expect(MODE_LINES.real).toMatch(/still the lab's own engine/);
  });
});

describe("the page", () => {
  it("shows REAL, read-only, with what stays the lab's own, when the page is in the Privilege (Real) mode", async () => {
    infoMode = "privilege";
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "real"), T);
    expect(screen.getByTestId("mode-modal")).toHaveTextContent(/REAL/);
    expect(screen.getByTestId("mode-modal")).toHaveTextContent(MODE_LINES.real);
    expect(screen.getByTestId("mode")).toHaveTextContent("Privilege (Real, read-only)");
    expect(screen.getByTestId("mode")).toHaveClass("shell-badge--real");
    expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("banner")).toBeNull();
  });

  it("a dismissed MOCK does not hide REAL, and Live has its own seen flag", async () => {
    sessionStorage.setItem("agov-mode-seen-mock", "1");
    infoMode = "privilege";
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "real"), T);
    fireEvent.click(screen.getByTestId("mode-modal-ok"));
    expect(sessionStorage.getItem("agov-mode-seen-real")).toBe("1");
    cleanup(); infoMode = "live";
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal")).toHaveTextContent(MODE_LINES.live), T);
    expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
  });
});
