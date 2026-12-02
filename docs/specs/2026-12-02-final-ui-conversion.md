# Agent Governance final-UI conversion

**Status:** implemented; verification and independent final-head review in progress; owner visual acceptance pending  **Owner:** curtismu7  **Tier:** 2

## Goal
Bring the existing Agent Governance demonstration to the approved final UI standard without changing its inventory, approval, remediation, gateway, graph, or synchronization semantics, availability claims, or mock/local-engine behavior.

## Acceptance criteria
1. Vendor only package files present on canonical AI-DEMO-Standalone `main` `da1b968c1eb3b4824cc2a685fb261a6a5669a052`, regenerate every affected pin using the package's documented command, and keep all vendored files byte-identical.
2. Use the canonical shared header and one honest opening mode dialog; remove duplicate theme/text controls and migrate affected tests. A visitor can operate every existing tab at desktop and phone widths, in light and dark, with visible focus.
3. Apply palette tokens, neutral selection, primary/deny color semantics, message/status components, readable type, and unclipped evidence to all nine tabs. Preserve AirGuard Airlines as the default business story and all existing product-name/UNVERIFIED distinctions.
4. No existing tab, action, refusal, safe-sync behavior, diagram detail, import/export path, or mock/local-engine request path is removed or silently rerouted. Real is offered only where it performs the lab's real path.
5. The lab's tests, production build, doctor/content checks, scoped canonical CSS/pin/pattern checks, and isolated Mock browser walk pass, or every failure is tied to a recorded pre-existing baseline. Inspect desktop and phone screenshots in both themes; run applicable keyboard/reduced-motion checks.
6. Publish a draft PR with an independent review of its exact diff, a conversion record, test evidence, and any parked or unverified item plainly named. Owner visual approval and merge are separate.

## Unhappy paths
- Empty inventory, blocked/unavailable providers, no permission or refused actions keep their current errors and HTTP meanings.
- Long names and token-like user input stay wrapped, masked, and non-executing; no layout may hide decisive controls or raw errors.
- Missing local-engine configuration remains honest and never falls back silently after a failure.
- Missing vendored targets or non-shareable exports are not invented during this visual conversion.

## Out of scope
No tenant/real calls, new product features, graph/model semantics, shared-source fixes, real/global settings migration, recordings, deployments, container changes, submodule pin, AI-DEMO2, or broader-fleet work. Do not import open canonical PR #865/#868 deltas.

## Protected / must not break
Mock/local-engine choice, loopback/netguard, thirteen-source inventory, five-level review, custodian/admin approvals, succession/certification, safe sync, private discovery, Agent graph, seven current refusals, `.env` loading, public fixture masking, and existing labels describing simulated/unverified claims.

## Responsive navigation decision

This app has nine tabs, rather than the reference app's smaller tab set. Above 900px the tabs are in a horizontally scrollable strip directly below the main toolbar, with the active tab using a neutral fill, bold text and a red underline. At 900px and below the tabs are available through the canonical TopMenu menu sheet, as at phone width. This deliberately extends the phone-navigation treatment to the tablet/narrow-desktop boundary so neither the nine tabs nor the server-backed mode controls are clipped. The desktop navigation is rendered outside TopMenu; the sheet owns its own copy. No shared TopMenu CSS was edited to create this layout.

## Verification plan
Capture main baselines; add focused failing-first tests for each repaired UI behavior; run full Node/Vitest/script suites, production build, doctor/content-pack/talk-track, pin/CSS/pattern checks. Launch only an isolated no-env Mock production server on a free loopback port and inspect its mode, every tab/workflow, long-name/error states, widths 1600/1280/900/768/375, light/dark, keyboard and reduced-motion via Playwright. Hand the saved exact diff to an independent reviewer. No deploy or merge without explicit authorization.
