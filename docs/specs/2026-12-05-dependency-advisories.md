# Test-stack dependency advisories

**Status:** draft PR pending verification  **Owner:** curtismu7

## Goal
Clear the four development-stack advisories reported on `main` with the smallest supported upgrades, without changing the lab's runtime behaviour or pulling unrelated application dependencies into this review.

## Acceptance criteria
1. Vitest resolves to 4.1.12 or a later safe 4.x release; `@vitest/mocker` is at least 4.1.12 and tinypool is absent (Vitest 4 replaces that pool implementation).
2. jsdom retains its supported `ws` range and resolves to a patched ws >= 8.23.0. No unnecessary new direct dependency or override is introduced.
3. Clean `npm ci` succeeds on Node 26, `npm audit` reports zero vulnerabilities, and the existing tests, production build, doctor and generator checks pass without modifying their assertions, pinned data or expected counts.
4. Production Chromium checks the existing Inventory and representative Mock/Live flows at desktop and phone widths in both themes; no new user-facing UI is introduced.
5. Only this spec, `web/package.json` and `package-lock.json` change. Application sources, tests, vendored files, generated Mock tables and the sensor-panel branch remain untouched.
6. An independent reviewer examines the exact lockfile/declaration diff before publication.

## Unhappy paths
A Vitest 4 migration regression is a blocker: retain the tests, fix only demonstrably incompatible test configuration, or report why the upgrade cannot ship. A lockfile that still selects the preinstalled vulnerable versions fails `npm ci`/`npm ls` and cannot count as remediated. An audit proposal requiring a second major jump to Vitest 5 is not used while the supported 4.1.12 release clears the advisories.

## Out of scope
Runtime dependency churn, React or jsdom major updates, replacement test frameworks, application bug fixes, sensor-panel edits, vendored components, merge, deployment, tenant access and new credentials.

## Compatibility and provenance
Vitest 4.1.12 and ws 8.23.1 are established MIT-licensed packages. Vitest 4 supports Node >=20 and Vite 6/7/8; this repo uses Node 26 and Vite 6.4.5. The current test configuration uses jsdom, globals and reporters, not the removed v3 workspace/pool APIs. Vitest 4 replaces tinypool internally rather than needing a tinypool override. jsdom 26.1.0 accepts `ws ^8.18.0`, so its patched transitive dependency needs no package override or major jsdom update.

## Verification plan
Baseline from a clean install on `main`: 285 server + 154 web + 25 script tests pass plus the existing explicit todo; four audit findings (1 moderate, 1 high, 2 critical). Heavy checks run locally and sequentially because the MacBook Air is unavailable. Reinstall from the updated lockfile, compare exact resolved versions and full test counts, rerun build/doctor/generators, inspect production browser evidence, and obtain read-only independent review. Publish a draft PR only; owner decides merge later.
