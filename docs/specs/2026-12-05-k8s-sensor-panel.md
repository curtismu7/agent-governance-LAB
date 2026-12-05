# Kubernetes sensor panel spec

**Status:** draft  **Owner:** curtismu7

## Goal
Add four honestly labelled, illustrative Self-Hosted Agents sensor findings to the existing Inventory tab. Custodians can illustrate claiming an unowned finding into a lab Agent Registry without changing the thirteen-source inventory.

## Acceptance criteria
1. `npm test` passes with existing count- and drift-pinning tests unedited. Sensor state stays out of `snapshot()` and the generated Mock table.
2. `server/src/sensorFindings.js` seeds F1–F4 in `cluster-lab-1`, fills business words for all four verticals, and labels every sensor field `documented (chart 0.1.11), not measured on Kubernetes` and each overlay field `lab-invented: the sensor does not report this`.
3. Live permits custodian proposal, different-admin approval and execution. It refuses members, self-approval, approve-after-deny, duplicate proposals, unknown ids and F4. Executed claims are Registered with a custodian and lab registry entry; summary counts do not change.
4. Mock returns seeded read-only findings; Real returns only the specified not-read explanation. Claim errors are JSON; Reset and vertical changes reseed the four stable ids.
5. Inventory shows the comparison/source wording and both evidence labels, a non-deny excessive-access chip and read-only explanations as appropriate. The original AVAILABILITY roadmap wording is unchanged.
6. Existing UI pin/style checks pass; production Chromium verifies the Inventory panel, claim workflow and Mock state at required widths in both themes with no page overflow or axe violations. Screenshots stay outside the repository.
7. The README distinguishes the sensor panel from the Shadow AI Discovery roadmap. Generated talk-track and content-pack checks pass after documented regeneration.

## Unhappy paths
Unknown finding: JSON 404. Oversize or control/bidi input: JSON refusal. Duplicate or terminal proposals: conflict/stale. F4: unclaimable. Reset/workspace/vertical: seeded, isolated state. Mock: write refusal and a read-only explanation instead of an inert claim control. Real: no findings data. Long text: inert, bounded table scrolling with keyboard support.

## Out of scope
A fourteenth source, tab or scenario; live cluster or registry access; Real sensor data; cloud/Privilege writes; changes to deck numbers, capability availability or vendored components; dependency upgrades; merge or deployment.

## Protected / must not break
Thirteen sources and all pinned scan/scenario/tab counts; engine state machine and existing proposal kinds; Mock drift; read-only Real; workspace isolation; loops-only/netguard; final UI and vendored pins.

## Verification plan
New tests precede implementation. Run `npm ci`, the full test suite, production build, doctor and documented UI/style gates locally and sequentially because the MacBook Air is unavailable. Use an isolated no-env Mock/Live server and native Playwright for the production matrix and workflow. Obtain an independent read-only code review before opening the draft PR. Owner decides review/merge later; nothing deploys.

## Resolved owner decision
- 2026-12-05: remediation of the four lockfile advisories (1 moderate, 1 high, 2 critical) will be handled in a separate dependency-update PR. No packages or lockfile entries are changed here.
