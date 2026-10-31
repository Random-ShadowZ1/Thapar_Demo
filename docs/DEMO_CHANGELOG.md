> Update: see [real sync integration, 1 November](LIVE_SYNC_INTEGRATION.md) for automatic CRDT sync and persisted client HLC exchange. Manual-only descriptions below are historical.

# Demo improvements and verified scope — 31 October 2026

This report supersedes broad readiness claims in the earlier project audit for the work below. Existing user edits were preserved; no commit or push was made.

## Changes

- Replaced cramped custom SVG wordmark with a legible RelayNova wordmark and one consistent Lucide icon style.
- Rebuilt navigation with a stable desktop icon rail, persisted collapse preference, accessible labels, focus styles, and a mobile overlay drawer with Escape/route-change dismissal.
- Simplified the operational header and added visible sync feedback. Removed misleading encrypted-outbox/end-to-end-security/authenticated-device wording.
- Added persisted community campaign OR-Set: API, MongoDB model, local IndexedDB store and Sync Lab controls. Unique UUID additions, observed removals, add-wins merge, bounded input validation and tag identity checks.
- Protected server CRDT merges with optimistic version checks and retry, including concurrent first creation. Protected local increments with transactions and merge responses with a fresh local read.
- Made G-Counter respect simulated offline mode and corrected its manual-retry message.
- Added independent durable operation creation ledger and atomic acknowledgement accounting. Metrics no longer derive their denominator by summing outcomes.
- Added Device & storage inspector: live object-store counts, queued operation metadata, committed cursor, and DevTools instructions.
- Added application recovery action for server-known patients/observations. It preserves locally queued entities; clean snapshots commit records/cursor atomically. With a queue, the prior cursor remains so skipped records can replay later.
- Fresh fixture initialization no longer creates fake queue/conflict entries. Existing browser data is retained. Reset now clears related stores and sync cursor together before restoring fictional fixtures.
- Connectivity now checks response.ok rather than treating every HTTP response as healthy.
- Added PROJECT_EXPLAINED_HINGLISH.md with a pitch, architecture, algorithms, storage walkthrough, database defence, metrics limits and viva answers.

## Fresh verification

- npm run build: passed shared/backend TypeScript builds and frontend production/PWA build after recovery UI integration.
- npm test: passed all backend, frontend, CRDT integration and crypto suites. Node reported 20 + 33 + 13 + 7 passing test entries at that run (suite parents included). One additional recovery regression was added afterward and verified in the focused suite.
- CRDT MongoDB integration: passed concurrent eight-replica counter merge, observed remove/concurrent add convergence, duplicate replay and invalid tag rejection.
- Focused demoReliability.test.ts: five assertions/scenarios passed, including missing operation detection, twenty parallel increments, HTTP-in-flight increment, HTTP-in-flight tag addition and protected recovery/cursor handling (six Node test entries including parent).
- Final frontend/backend TypeScript no-emit checks and git diff --check: passed.
- Reliability fault injection: initial run passed 21/21 scenarios. Final rerun passed 21/21 and exercises the actual app recovery method rather than manually inserting bootstrap results; its exported result is docs/demo/RELIABILITY_TEST_RESULTS.json.
- Existing local frontend returned HTTP 200 on localhost:5173; backend /ready reported database connected.
- Sandbox network access initially timed out/failed; network-enabled reruns above passed. Those initial failures were not treated as correctness passes.

## Limits

Browser visual interaction verification was stopped by the computer-use tool because it could not identify the current browser URL confidently. Desktop/mobile layout and click behaviour are implemented and typechecked; visual UX is not claimed as interactively verified.

The AES-GCM library remains separate from active patient/observation/outbox/conflict storage. These records are still plaintext. Full migration, unlock lifecycle and real authentication remain pending. Unsynced writes on a destroyed device cannot be recovered. CRDT demo merges are manual and separate from the main patient sync loop; recovery currently covers patients/observations only. No geospatial index was introduced.
