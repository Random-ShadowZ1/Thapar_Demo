> For the short, current presentation use [DEMO_REHEARSAL_HINGLISH.md](DEMO_REHEARSAL_HINGLISH.md). The Metrics page now shows a dated real reliability report rather than running simplified browser concept simulations.

# RelayNova: Hinglish pitch, algorithms aur demo guide

Updated 1 November 2026. Yeh guide actual source code aur is change ke checks par based hai. Purane audit ke benchmark numbers ko current measurement mat samajhna.

## 1. Problem statement ko simple words mein bolo

“Village clinic mein internet kabhi hai, kabhi nahi. Worker A aur Worker B same patient ko offline update kar sakte hain. Humein aisa system banana hai jo bina internet kaam kare, reconnect par sirf changes bheje, duplicate requests se duplicate records na banaye, aur unsafe concurrent edits ko chupke overwrite karne ki jagah reviewer ke saamne rakhe.”

Health aur education dono statement mein hain. Hamara implemented vertical healthcare hai: patients, observations, community outreach. School workflows implemented claim mat karna.

Offline-first ka matlab: save button pe pehle server response nahi chahiye. Browser ke durable database mein record aur uski send karne wali operation ek saath save hoti hai.

## 2. Ready-to-speak 90-second pitch

“RelayNova is an offline-first records and synchronization prototype for last-mile community healthcare. A field worker can create patients and observations without connectivity because the app reads and writes IndexedDB through Dexie.

Every local mutation and its outbox operation commit in one transaction. On reconnect, we retry the same immutable operation ID. Server receipts prevent duplicate effects even when a response is lost.

Our merge policy depends on the data. Outreach counts use a G-Counter CRDT and campaign labels use an add-wins OR-Set. Patient fields use server revisions: independent field edits merge, matching values converge, and unsafe same-field or delete-versus-edit changes go to explicit review. We do not use last-write-wins to discard clinical edits.

A sequence cursor makes patient and observation synchronization incremental. A pulled batch and its cursor commit atomically, so interruption can resume. Synced records can be bootstrapped onto a replacement device.

We measure latency, JSON payload bytes, operation accounting and executed reliability scenarios. This remains a demo prototype: authentication and integration of the encryption library into active patient storage are still pending.”

## 3. Architecture: ek record ki journey

React UI → repository.ts → Dexie transaction → [patients / observations + pendingOperations + operationLedger] → syncEngine → Express → MongoDB.

Return path: MongoDB change log → pull(cursor) → IndexedDB record + cursor transaction → useLiveQuery → React automatically updates.

- React: screens and interaction.
- Dexie: IndexedDB ko convenient asynchronous API, indexes aur transactions deta hai. Dexie khud server DB nahi hai.
- IndexedDB: browser/profile/origin ke andar on-device persistent object stores.
- Express/Node: validation, replay receipts, merge policy, API.
- MongoDB: shared server-side canonical records, conflicts, receipts, change log, CRDT state.
- shared/: frontend/backend ke common contracts, HLC aur CRDT implementations.
- PWA service worker: production application shell cache. Offline record storage IndexedDB karta hai, service worker nahi. First-ever visit completely offline possible claim mat karna; app pehle load/cache honi chahiye.

## 4. CRDT kya hai? Kya humne solve kiya?

CRDT = Conflict-free Replicated Data Type. Multiple devices apni copy independently update karte hain. Specified merge rules aur eventual state exchange ke baad replicas converge karte hain.

State-based CRDT ka merge teen properties satisfy kare:

- Commutative: merge(A,B) = merge(B,A), delivery order matter nahi karta.
- Associative: merge(merge(A,B),C) = merge(A,merge(B,C)), grouping matter nahi karti.
- Idempotent: merge(A,A) = A, duplicate delivery se extra effect nahi.

Iska matlab har business conflict automatically safely solve ho gaya nahi hai. Convergence aur clinically correct decision alag concepts hain.

### G-Counter: visits ka example

Ek shared integer 4 aur 3 ko max karoge toh 4 milega, total visits lose hongi. Isliye har replica ka separate component store hota hai:

A state: {A:4}; B state: {B:3}.
Merged state: {A:4, B:3}; total = 4+3 = 7.

Rule: har replica component ka max. merge({A:4,B:3},{A:5,B:2}) = {A:5,B:3}. Total 8. Same state dobara bhejo: total 8 hi.

Sirf own component increment hota hai. Decrement support nahi; uske liye PN-Counter jaisa different type chahiye. Stored per-replica numbers cumulative totals hain, independent request deltas nahi.

Where: shared/src/crdt/gcounter.ts, frontend/src/offline/crdtService.ts, backend/src/modules/crdt/counter.routes.ts.

Is update mein: local read/increment/write transaction mein hai; HTTP response aane par latest local state dobara merge hoti hai; server optimistic version checks + retry concurrent saves ko protect karte hain. Correct CRDT algebra ke saath correct persistence bhi zaroori hai.

Sync Lab mein +1 / +5 actual persisted local visits hain. Normal Sync now, 30-second periodic sync aur reconnect ab counter aur campaign tags bhi merge karte hain. Dedicated merge buttons immediate extra controls hain. App open honi chahiye; closed-browser background delivery implemented nahi hai.

### OR-Set: campaign tags ka example

Observed-Remove Set. Har add ko unique tag milta hai, e.g. Camp#a1. Remove sirf un add-tags ko tombstone karta hai jo device ne dekhe hain.

1. Dono devices Camp#a1 jaante hain.
2. A offline remove karta hai: removeSet mein a1.
3. B concurrently Camp dobara add karta hai: Camp#b2.
4. Merge par addSet union aur removeSet union.
5. a1 removed hai, b2 nahi: Camp visible rehta hai. Isse add-wins kehte hain.

Simple string-array union remove ko represent nahi kar sakta. Isliye unique additions aur tombstones maintain karte hain. Tombstones bina safe global acknowledgement protocol ke delete nahi karne chahiye; current implementation mein compaction nahi hai, state grow ho sakti hai.

Where: shared/src/crdt/orset.ts; backend/src/modules/crdt/orset.routes.ts; frontend/src/offline/orsetService.ts; components/common/CampaignTags.tsx.

Pehle library-only tha. Ab POST /api/v1/orsets/:setId/merge, MongoDB persistence, IndexedDB crdtSets aur Sync Lab controls integrated hain. Tag IDs crypto.randomUUID use karte hain. Tags non-clinical campaign labels hain; patient allergy field ko is demo OR-Set se replace nahi kiya.

Do profiles mein same app origin kholo. A tag add → Merge tags; B Merge tags. Phir A offline remove; B offline same label add. Reconnect, both merge, A once more merge: label survives. Har replica ko latest state receive karni hogi; ek click magically sab offline devices update nahi karta.

## 5. Patient merge: most important jury answer

We use a hybrid policy: CRDT for suitable non-clinical types, revision-based explicit conflict detection for patient records.

Example: dono devices revision 5 se start karte hain. A phone change karta hai; server phone field ka last revision 6 karta hai. B village change bhejta hai with baseRevision=5. Village ka field revision abhi <=5 hai, toh independent change safe hai.

B bhi phone ko different value karta, toh phone field revision 6 > baseRevision 5. Yeh overlap hai: conflict record banta hai, proposed operation retained rehti hai, reviewer decide karta hai.

Same value already canonical ho toh convergent no-op. Server record deleted ho aur offline update aaye, ya stale delete ke baad server edits ho chuki hon: delete-versus-edit review.

Exact code: backend/src/modules/sync/merge.service.ts and sync.service.ts. fieldRevisions per-field server revision numbers hain; full distributed vector-clock implementation nahi.

Conflict resolution expectedRevision bhejti hai. Agar reviewer ke dekhne ke baad record dobara change hua toh server stale resolution reject karta hai; reviewer fresh state ke saath retry kare.

Important: HLC higher hai isliye medical value correct hai, aisa assumption nahi.

## 6. HLC: clock galat ho toh?

Hybrid Logical Clock = physical-ish wall time + logical counter + replica ID. Same millisecond mein multiple events ho ya clock peeche jaye toh logical counter order preserve karta hai. Remote timestamp receive karne par local and remote times observe karke clock advance hoti hai.

Causal property: agar A happened-before B, toh timestamp(A) < timestamp(B). Converse true nahi: timestamp bada hone se prove nahi hota ki event causally depended on other event. HLC alone concurrency detector nahi hai, aur timestamps alone medical merge rule nahi hain.

shared/src/hlc.ts actual algorithm. Real repository operations persistent tickClock() se timestamps leti hain. IndexedDB syncMetadata.hlcCheckpoint transaction mein advance hota hai, including reload/backward clocks and concurrent tabs. Push schema hlc preserve karta hai; backend incoming HLC observe karke receipt mein save karta hai. Push/pull/bootstrap response serverHlc device receive karke apna durable clock advance karta hai. Sync Lab ka skew simulator alag demonstration clock hai; slider actual data clock/OS clock nahi badalta. Server clock currently single-process memory mein hai; durable server restart and multi-instance causal-clock coordination remain hardening tasks.

Demo: generate event; clock -10 minutes; generate again; logical counter inspect karo.

## 7. OT: correct naam Operational Transformation

OT “Operational Transaction” nahi hai. OT concurrent operations ko ek doosre ke context mein transform karta hai. Common use: shared text editing.

Example original AB: user A index 0 pe X insert karta hai. User B original index 1 pe Y insert karta hai. A ki insertion ke baad B ka intended position shift hota hai; transformation uska index adjust karta hai taaki intention preserve ho.

Hum OT implement nahi kar rahe. Hamare main entities form fields, append-only observations, counters aur sets hain. Inmein character-position transformation ki need nahi. Clinical contradiction ko character-edit algorithm medically decide nahi kar sakta. Rich collaborative notes future requirement ho toh text-specific CRDT ya OT evaluate kar sakte hain.

Database transaction alag term hai: local patient write + outbox write dono commit hon ya dono rollback. Uska OT se direct relation nahi.

## 8. Other algorithms / reliability mechanisms

| Mechanism | Kahan | Kya defend karna hai |
|---|---|---|
| Atomic local transaction | repository.ts | Patient/observation save ho aur send queue entry missing na ho |
| Immutable UUID operation ID + unique receipt | sync.service.ts, receipt.model.ts | At-least-once retry ke saath once-applied effect; transport exactly-once nahi |
| Payload reuse check | sync.service.ts | Same ID ke saath different operation reject |
| Per-field revision comparison | merge.service.ts | Independent fields merge; overlapping edits explicit conflict |
| Tombstones | repository.ts / sync.service.ts | Delete ko replicate karna, silent resurrection avoid karna |
| Delta cursor + ordered change log | changeLog.model.ts / syncEngine.ts | Last committed cursor ke baad changes pull |
| Atomic batch + watermark | syncEngine.ts | Partial apply pe cursor ahead na nikle; retry possible |
| Retry/backoff and single-cycle guard | syncEngine.ts | Network failures pe durable operations retry; overlapping cycles limit |
| Bootstrap | sync/bootstrap, bootstrapFromRemote | Device & storage recovery action se synced canonical records restore |
| Optimistic document concurrency + retry | CRDT routes / mergeWithRetry.ts | Concurrent MongoDB read/merge/save updates retain |
| AES-GCM / PBKDF2 | offline/crypto | Separate library: confidentiality/authentication; active DB rollout pending |

Delta sync clarification: patient/observation change log incremental hai. G-Counter / OR-Set demo full CRDT state exchange karte hain; unhe delta-state CRDT implementation mat bolo.

Device-loss boundary: server ko jo unsent local operation kabhi mili hi nahi, destroyed device se server restore nahi kar sakta. Recovery covers synchronized state; unsynced data needs separate encrypted backup strategy. Bootstrap method ab app mein bhi exposed hai; queued local entities protected hain, clean-device records aur cursor transaction mein commit hote hain. Queue ho toh old cursor retain hota hai so skipped dirty records later delta replay se reconcile ho sakein. Current bootstrap mein CRDT stores restore hona bhi claim mat karo; normal sync after bootstrap known community CRDT resources bhi fetch karegi. Arbitrary server-only CRDT IDs ki discovery/list API abhi nahi hai.

## 9. IndexedDB dekhna: bina coding ke

App → Device & storage → On-device storage inspector.

- patients: local patient rows (including tombstones).
- observations: local measurements.
- pendingOperations: send queue; pending/sending/conflict/rejected.
- operationLedger: independently tracked operation IDs; acknowledged entries outbox se deletion ke baad bhi remain.
- crdtCounters / crdtSets: dedicated CRDT demo state.
- syncMetadata: device identity, last sync, watermarkCursor.

Hands-on: Try offline → Patients → fictional patient add → Device & storage. Patient count aur queue increase hongi. Refresh: data stays. Go online → Sync now → acknowledged operation queue se remove; ledger stays.

Chrome/Edge actual viewer: F12 or Ctrl+Shift+I → Application (» menu mein hidden ho sakta hai) → Storage → IndexedDB → syncbridge_offline_db_v1 → patients / pendingOperations / syncMetadata. DevTools refresh button click karo after writes; panel automatically refresh hona guaranteed nahi.

Application → Local Storage → current origin: syncbridge_device_id and relaynova_sidebar_collapsed. Session Storage: syncbridge_simulate_offline. These are not patient DB.

Same profile ke two tabs independent devices nahi hain; same origin par IndexedDB and device ID share karte hain. Two different browser profiles use karo. localhost:5173 aur localhost:5174 alag origins hain aur separate databases rakhte hain; demo ke profiles same URL use karein. Site data clear / incognito close se local data ja sakta hai. Browser storage persistence request eviction risk reduce kar sakti hai, guaranteed backup nahi.

Production offline reload verify karne ke liye built PWA app pehle online load/cache karo. Vite dev server par offline reload ko installed PWA behaviour mat samajhna.

## 10. Database: MongoDB defend kaise karein?

“MERN trend mein tha” initial choice ho sakti hai, technical defence workload se karo:

“Our API transfers document-shaped patient records and operation envelopes. MongoDB maps those nested records, field revision maps and conflict payloads naturally. Mongoose schemas and request validation keep types and constraints explicit. IndexedDB supports local atomic writes; MongoDB stores shared authoritative state. The offline algorithm is implemented by us, not automatically supplied by MongoDB.”

Structured = defined fields/types: patientId, phone, DOB, riskTag. SQL natural fit hai, but MongoDB bhi structured documents store karta hai.

Semi-structured = nested JSON/document with variable keys: fieldRevisions map, changes object, conflict values, CRDT vectors.

Unstructured = raw photo/audio/free document content. Medical note text ek unstructured value ho sakti hai inside a structured patient document. Project photo/audio ingestion implement nahi karta.

“MongoDB means schema-less random data” wrong. Existing Mongoose patient/observation schemas aur Zod API validation dekho. References and clinicId scope logical relationships hain; DB-enforced foreign keys aur complete tenant auth claim mat karna.

SQL alternative? PostgreSQL with JSONB and transactions bhi good option hota. Strong relational reporting/joins/constraints heavy hote toh SQL attractive. MongoDB mandatory nahi, CRDT requirement se automatically MongoDB choose nahi hota. Our choice gives one JavaScript/TypeScript stack and natural document mapping, with application-level work needed for relationships and consistency across collections.

Indexes actual queries se justify karo: clinicId+operationId unique receipt; clinicId+counterId unique CRDT record; revision/sequence cursor retrieval; patient IDs and local outbox status. Index read speed deta hai, write/storage cost bhi.

## 11. Geospatial index kyun nahi?

Current scope mein nearest clinic, distance radius ya coordinate polygon query hi nahi hai. Village text field coordinates nahi. Isliye geospatial index add nahi kiya; sync/CRDT problem ko woh solve nahi karta. Is project mein geospatial indexing use mat karo (requested constraint).

General conceptually “geospatial indexes kabhi use nahi ho sakte” true nahi. GPS-based proximity workload mein appropriate ho sakte hain. Hamari defence: current workload ko need nahi; privacy/data minimization and scope bhi simpler rehte hain. No geospatial index was added.

## 12. Success metrics: upar-upar but honest

| Metric | Kaise aata hai | Important limit |
|---|---|---|
| Unaccounted operation rate | (Created ledger IDs − accounted pending/acknowledged/rejected/conflict IDs) / created IDs ×100 | Ledger tracking start ke baad only; wiped ledger/device ke loss ka proof nahi; pending ≠ lost |
| Sync latency | performance.now() durations; median=P50, P95 tail | Machine/network/sample dependent. Old 180ms/950ms fixed claim mat karo |
| Bytes | TextEncoder UTF-8 JSON request/response sizes; local full-snapshot baseline comparison | JSON payload estimate, actual on-wire headers/TLS/compression nahi; current per-request savings estimate, matched full-cycle benchmark nahi |
| Conflict correctness | Executed scenario passes / executed scenarios | Tested scenarios ka coverage, universal clinical correctness proof nahi |
| Interrupted recovery | Passed interruption scenarios / interruption scenarios | Tested faults only; destroyed unsynced device recover nahi hota |

Old metric totalCreated = sum of outcomes tha, isliye unaccounted mathematically always zero ho sakta tha. Ab independent persistent ledger hai, patient save/outbox ke same transaction mein creation record hota hai. Server acknowledgement outbox deletion ke same transaction mein ledger mein commit hota hai. Regression test outbox operation remove karke verifies unaccounted rises to 100% for one missing operation.

No samples → Not measured. Best result dikhane ke liye numbers invent mat karo. Metrics page → run verification → latest execution and sample count bolo. Test runner expected disconnect errors log kar sakta hai; scenario assertion ka pass/fail dekho.

## 13. What is complete and what is pending?

Implemented: local IndexedDB records/outbox transactions; G-Counter + OR-Set dedicated persisted demos; HLC library/operation stamps; domain-aware patient merges; explicit conflict review; receipts/replay protection; cursor-based delta pull; bootstrap path; metrics and fault injection tests.

Pending full security delivery: active patient/observation/outbox/conflict data encryption, key unlock UX, legacy plaintext migration, reload lock behaviour, encrypted backup/key recovery. AES-GCM library tests pass, but app patient data remains plaintext. End-to-end encryption bhi claim nahi: server ko merge ke liye records readable milte hain.

Encryption ka correct future implementation: all sensitive stores and all write paths (repository, pull, bootstrap, fixtures, conflict resolution) centralize → passphrase unlock/key kept in memory → fresh IV per write, record identity authenticated → migrate existing records transactionally → protect outbox/conflicts/logs as well → locked UI and migration recovery tests. Sirf createPatient mein encrypt() call laga dena enough nahi; screens and sync still other paths se plaintext persist karenge.

Demo authentication only; no enforced production JWT/RBAC/tenant isolation. Not production-ready healthcare software. Pasted report ka “100% ready” phrase ko audited production claim mat banana.

## 14. Five-minute demo order

1. Overview: one sentence problem, then Patients open.
2. Try offline → create a fictional patient. Device & storage inspector mein record+queue. Refresh and show persistence (app shell still available hona chahiye).
3. Go online → Sync now. Queue drains after ack. Device & storage → Download synced records replacement-device recovery demonstrate karta hai. Actual current network/server state show karo.
4. Two browser profiles: Sync Lab G-Counter A +4 (four clicks), B +3, merge A/B/A. Existing total se +7 expectation use karo, zero assume mat karo.
5. Campaign tag OR-Set add/remove concurrency as explained above. Normal Sync now bhi dono CRDTs merge karta hai; lab buttons immediate merge options hain.
6. HLC backward skew and logical counter.
7. Same patient same field different values via two profiles → first sync accepted; second conflict → Conflict review. Different fields case alag demonstrate karo.
8. Metrics → verification runner → current passes/sample counts; historical numbers recite mat karo.
9. Finish with known boundaries: unsynced device loss, encryption integration and real auth pending.

Demo seed/reset: baseline patient/observation records fictional hain. Fresh seeding ab fake pending operations or fake conflict inject nahi karti. Existing browser data automatically delete nahi hota. Reset Local Data destructive local action hai; only fictional demo data par use karo. Backend seed separately canonical fixtures align karta hai; production DB par seed kabhi mat chalao.

## 15. Rapid-fire viva answers

Q: Entire app CRDT hai? A: No. Two domain-appropriate CRDTs, plus conservative revision-based clinical merge.
Q: OT used? A: No. OT means Operational Transformation, mostly collaborative operation editing; not our current data workload.
Q: HLC se concurrency detect? A: No. HLC preserves causality order but timestamp comparison alone doesn't prove causality or conflict safety.
Q: Why no last-write-wins? A: Newer phone timestamp medically correct allergy value guarantee nahi karta; contradictory values need review.
Q: Why two databases? A: IndexedDB provides local availability; MongoDB provides cross-device shared state.
Q: Why not localStorage? A: IndexedDB supports indexed object stores and asynchronous multi-store transactions required for record+outbox atomicity.
Q: Exactly once? A: Requests at least once, receipt-based idempotent application; not magical exactly-once network delivery.
Q: What if device dies offline? A: Synced canonical records recover; never-uploaded writes need separate backup.
Q: Encryption done? A: Library yes, active patient storage integration no.
Q: Zero data loss proven? A: Specific reliability scenarios and operation accounting verified; universal guarantee not claimed.
Q: Why geo index nahi? A: No coordinate/radius queries in scope; it doesn't help replication.
Q: OR-Set removes always win? A: No, observed removals plus add-wins for unseen concurrent additions.

## Primary references

- CRDT definition and convergence: https://arxiv.org/abs/1805.06358
- Dexie / IndexedDB: https://dexie.org/docs
- MongoDB document data modeling: https://www.mongodb.com/docs/manual/data-modeling/
- OT original paper: Ellis and Gibbs, “Concurrency control in groupware systems”, 1989. Local code does not implement OT.

## Latest integration status

See LIVE_SYNC_INTEGRATION.md for the 1 November changes: real HLC request/response propagation, durable client checkpoint, automatic CRDT sync, active retry backoff and conservative bootstrap watermark.

## Verification for this change

See DEMO_CHANGELOG.md for actual fresh check results and limitations. Past docs/FINAL_PROJECT_STATUS.md and pasted audit remain historical snapshots, not this change's test report.
