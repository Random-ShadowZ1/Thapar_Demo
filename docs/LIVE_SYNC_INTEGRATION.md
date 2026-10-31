# Real sync integration — 1 November 2026

## What is real and what is a simulator?

- Patient/observation workflows are real IndexedDB writes, durable outbox operations, Express processing and MongoDB persistence. Patient edits are reconciled using per-field server revisions and explicit conflicts.
- G-Counter and OR-Set are real persisted community data, not throwaway component state. G-Counter tracks explicitly entered outreach counts; it does not automatically count patient registrations. OR-Set tracks campaign labels separately from clinical patient fields.
- The HLC skew controls remain a separate teaching simulator. Actual patient/observation operations now use a persisted HLC checkpoint and actual request/response clock exchange.

## Completed in this change

1. HLC input now survives Zod push validation (previously unknown hlc fields were stripped).
2. Actual operation timestamps are allocated through an IndexedDB transaction in offline/hlcClock.ts. Reopening the database, a backward physical clock and concurrent ticks retain increasing logical timestamps.
3. Backend sync endpoints observe incoming operation HLC, preserve the client timestamp on receipts and return serverHlc on successful push/pull/bootstrap responses. The client observes and persists that returned clock before subsequent local operations.
4. Normal Sync now includes G-Counter and OR-Set merges. Periodic sync and browser/simulated reconnect use that same flow. Dedicated lab merge controls still work as immediate actions.
5. CRDT services can use the engine's database, API URL and clinic scope. The two community resource IDs are known defaults so a fresh device can discover those states during normal sync. Arbitrary local resource IDs are also synchronized; arbitrary server-only IDs still need a discovery API.
6. Periodic retries now actually use the growing backoff delay rather than merely updating an unused variable. Stopping the scheduler removes listeners and cancels its timeout.
7. Bootstrap captures its conservative watermark before scanning records. Changes committed while records are scanned remain eligible for delta replay. This is not a transactional point-in-time snapshot or a fix for backend write/changelog crash windows.
8. Device & storage shows the real persisted HLC checkpoint so it can be distinguished from the lab simulator.

## Actual flow to explain in viva

Patient save -> timestamp/checkpoint -> record + operation + ledger atomic local commit -> push -> server HLC observation and revision-based domain check -> persisted receipt and response -> client receives server HLC -> delta pull -> community counter/tag merge.

Automatic synchronization means the app's client engine schedules requests while the application is open. It is not server-push, and a closed browser does not upload data. A patient registration does not increment the outreach counter: those represent different actions.

## Verification

- npm run build: passed shared/backend compilation and frontend PWA build. Vite reports an existing bundle-size warning; it is not a compilation failure.
- npm test: passed backend, frontend, MongoDB CRDT integration and crypto suites. Node reports 20 + 38 + 13 + 7 passing entries (parent test entries included).
- New live two-device integration: normal sync A/B/A converges 4 + 3 outreach visits to 7 and both independent campaign labels survive on both devices.
- Backend assertion: a pushed HLC survives schema parsing into its MongoDB receipt; response HLC compares later than the submitted operation HLC.
- Focused local regressions: checkpoint survives database reopen/backward time; ten concurrent ticks are unique; normal sync fetches both CRDT types and advances the client clock; retry scheduling/reconnect/listener cleanup pass.
- Fault-injection rerun: 21/21 scenarios passed; results exported to docs/demo/RELIABILITY_TEST_RESULTS.json.

## Remaining work, with concrete implementation scope

1. **Encrypt active storage:** centralize sensitive record codecs for patient, observation, pending operation and conflict stores; add unlock/lock lifecycle; derive memory-only keys; encrypt each sensitive write with fresh AES-GCM IV; migrate existing plaintext; handle indexed/searchable fields deliberately; verify raw IndexedDB, restart locking, wrong passwords, interrupted migration, pull and bootstrap. The existing crypto library alone does not deliver this.
2. **Atomic backend effects:** wrap entity mutation, sequence/change-log creation and receipt in a MongoDB session transaction; re-evaluate revision decisions on transaction retry; strengthen operation-identity payload validation and stale clinical write guards; inject process/database failures between writes. Current network replay tests do not prove crash atomicity.
3. **Server HLC durability:** server clock is currently process-local, with a fresh server identity on restart. Persist/recover its checkpoint and coordinate instances if strong cross-restart/multi-instance causal-clock guarantees are required. HLC continues to be audit/order metadata, not a clinical winner-selection rule.
4. **Real tenant authentication:** authenticate users, bind clinic identity to the server-side session/token, apply roles to review actions, and test cross-clinic access denial. A client-supplied clinicId is not authorization.
5. **Encrypted backup and complete discovery:** support export/import of unsent local data with a documented key recovery policy; list all authorized CRDT resources for full replacement-device restoration. A physically destroyed device's never-uploaded changes cannot be fetched from the server.
6. **Metrics coverage:** current JSON-byte telemetry principally covers patient push/pull traffic, while whole-cycle latency now also includes CRDT merges. Instrument CRDT bytes and use matched complete-cycle baselines before claiming total sync bandwidth savings. Tests passing is not a universal zero-data-loss guarantee.

No geospatial index or OT implementation was added.


## Presentation follow-up — 1 November

Full-form patient edits now submit only fields changed against the form's original snapshot, preserving its base revision. This fixes false phone-versus-village conflicts without suppressing real overlapping changes. A local regression and real two-device backend test pass. Default patient reference codes now derive from the stable patient ID, avoiding collisions from the former 900-value random code space.

The community counter no longer shows replica IDs/vectors; HLC keeps only the useful time/counter cards. Technical logs are collapsed. Metrics now displays the dated real reliability artifact, instead of running simplified browser simulations as if they verified backend behaviour. Main speaking notes: DEMO_REHEARSAL_HINGLISH.md.

Final npm test passed (20 backend, 39 frontend, 13 CRDT, 7 crypto Node test entries, including parent entries). Frontend production build passed after the UI cleanup. The first run caught a random reference collision; it was fixed before the passing rerun. Existing user records and historical conflicts were not deleted.
