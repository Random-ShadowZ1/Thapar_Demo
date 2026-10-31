> Ready-to-speak combined draft: [FINAL_PRESENTATION_SCRIPT.md](FINAL_PRESENTATION_SCRIPT.md). It retains the original opening and the accepted metrics/encryption closing.

# RelayNova — simple demo rehearsal (1 November 2026)

This extends the user's practiced opening. Main demo: about 6 minutes. Read the “Bolo” lines aloud. “Samjho” lines are preparation, not a speech. Use the same origin in both independent browser profiles (your screenshot uses http://localhost:5174).

## Before presenting

- Refresh both app windows after these changes; close and reopen edit forms.
- Use a NEW fictional patient called “Meena Demo Fresh” for merge demonstrations. Old false conflicts remain historical entries; they were not silently deleted or auto-resolved.
- Use a normal profile and an incognito session with different device IDs. Two normal tabs share a device; multiple windows in the same incognito session may also share storage.
- Sync both devices before each experiment and verify the target patient has the same revision. For offline experiments, put BOTH devices offline before saving either edit.
- Same-field conflict means BOTH changed the same field to different values. A changing phone+village while B changes village is overlapping, not an independent-field case.
- Do not delete browser storage during the presentation. Recovery can be explained from its button and saved test evidence.

## Opening — use the part you already practiced

Bolo:
“Our problem statement is Offline-First Sync for Last-Mile Health and Education. In remote communities, connectivity is unreliable, but healthcare workers still need to register patients and capture observations. Multiple workers may edit the same record independently. The challenge is to synchronize those changes later without silently discarding valid information. RelayNova demonstrates this through a community healthcare workflow.”

Dashboard par bolo:
“This overview shows records available on this device, pending synchronization work and conflicts requiring review. Our interface reads IndexedDB through Dexie. Express and MongoDB provide shared server-side state when connectivity is available.”

## 1. Offline registration — main live demo

Karo: Simulate Offline → Patients → register a fictional patient → save. Point to pending and outbox count. Search the name instead of scrolling.

Bolo:
“The patient is saved on this device even while synchronization is disabled. The patient record and its outbox operation commit together in one local transaction.”

Samjho: outbox is a saved instruction to send the change later. Record save ho, instruction missing ho, toh data visible hoga but upload nahi hoga. Transaction dono ko saath protect karti hai. Revision 0 means no authoritative server revision yet; pending means not acknowledged, not lost.

Optional: Settings storage inspector, patients + pendingOperations counts. Do not spend time reading every store.

## 2. HLC — one teaching simulator, 20–30 seconds

Karo: Sync Lab → Generate Local Event → −10 Min → Generate Local Event. Show the logical counter/order.

Bolo:
“This is a controlled clock-skew simulator. The logical clock continues forward even when physical time moves backward. Actual patient operations use the same algorithm through a separate persistent timestamp path. HLC helps order events; it does not choose the clinically correct value.”

Samjho: HLC is NOT a CRDT and does not merge phone/allergy values. Real device checkpoint is in Settings if asked. The simulator controls do not change your actual operating-system clock.

## 3. Reconnect

Karo: Online → Sync Now if necessary → patient becomes synced and receives server revision.

Bolo:
“On reconnect, we deliver the saved operation. Only after server acknowledgement does the client remove that operation from its outbox.”

## 4. Independent-field merge, then a genuine conflict — main live demo

### A. Independent edits

1. Create/sync Meena Demo Fresh on A. Sync B and search the same record.
2. Verify same current revision, then put BOTH offline.
3. A: change ONLY phone. Save.
4. B: change ONLY village. Save. Leave phone untouched.
5. A online + sync; B online + sync; A sync again.
6. Show that the final record contains A's phone and B's village.

Bolo:
“These workers edited different fields from the same starting revision. We send only fields the worker actually changed, and the backend checks their server revisions. Both independent edits are preserved.”

Why your previous demo failed: the form used to submit unchanged old values too. B's village edit also carried B's old phone, conflicting with A's new phone. This is fixed by a patch derived from the original form snapshot. We also preserve that snapshot's base revision instead of silently rebasing a stale form. Tests now exercise a full form changing village while another worker changes phone.

### B. Real conflict

1. Both sync the final state again, then both go offline.
2. A changes village to Village A; B changes village to Village B.
3. Sync A, then B. Open Conflicts. Review only the conflict for this patient.
4. Select a value, resolve and sync both.

Bolo:
“Both changes target the same field with different values. We surface an explicit conflict instead of silently using last-write-wins. A reviewer decides which value should be accepted.”

Samjho: phone+village on A versus village on B WILL conflict legitimately. “Different fields” means no overlapping changed field.

## 5. G-Counter — yes, this IS a CRDT

Samjho: G-Counter is one specific CRDT type for grow-only counts. A worker owns a cumulative component. Merge keeps the greatest received component per worker; displayed total sums components. This prevents repeated DELIVERY of the same state from increasing the count again. Two intentional +1 clicks are two additions; the algorithm does not know whether you accidentally clicked twice.

Karo: normal and incognito Sync Lab. Sync both to a common starting total. Note the baseline (not necessarily zero). BOTH offline → A adds 4 visits, B adds 3 → A/B/A sync. Compare final total to baseline +7.

Bolo:
“This is a live persisted demonstration of a G-Counter CRDT. Two workers can record outreach counts offline. After merging, both workers' additions are retained. Re-delivering the same cumulative state does not count it twice.”

Project connection line:
“These controls write to IndexedDB and merge with MongoDB through the actual synchronization flow. This counter represents manually entered outreach visits; registering a patient does not automatically increment it.”

Do not call this a fake simulator. The HLC skew control is a teaching simulator; G-Counter and OR-Set controls manage real persisted community demo data. They are separate from clinical patient fields.

## 6. OR-Set — understand first, keep main demo simple

Samjho: Set means a collection of distinct labels, e.g. School camp and Village outreach. OR-Set is a second CRDT, for additions/removals. Each add has a unique identity internally. A remove removes additions already seen by that device, not future/unseen additions.

Simple main demo (enough for a short presentation):

1. Both devices sync, then both offline.
2. A adds label School camp. B adds label Village outreach.
3. A/B/A sync. Show both labels on both devices.

Bolo:
“Our second CRDT manages campaign labels. Workers can add or remove labels offline, and synchronization combines their changes. Individual additions are tracked so a removal does not accidentally erase an unseen concurrent addition.”

Project connection line:
“These labels are saved locally and on the server as community campaign data. They are not patient allergy or diagnosis fields.”

Optional ONLY if asked about add-wins:

- Add School camp and sync it to both devices.
- Both go offline. A removes School camp. B enters School camp again and clicks Add tag (the visible label stays one chip, but a new internal addition is created).
- A/B/A sync. School camp survives because B's new addition was not observed by A's removal.

Analogy: A cancels the campaign addition it knows about; it cannot cancel a new independent addition it has not seen. Add-wins is a chosen membership rule, not a clinical truth rule.

## 7. Idempotent replay — explain and show saved evidence, no manual network trick

Samjho: Server record save kar sakta hai even when its success reply is lost. Device ko confirmation nahi mila, so same operation ID retry karta hai. Receipt identifies it as already applied. It does not create another patient.

Karo: Metrics → View reliability report → “Lost Acknowledgment & Safe Outbox Retry” and “Sequential Operation Replay Idempotency”. Point to PASS and actual result. Say the displayed run is dated; the click is not running a new backend test.

Bolo:
“If the server saves a change but the acknowledgement is lost, the device retries the same operation ID. The server returns its stored receipt rather than applying it twice. This saved automated test report shows that exact failure case; we are not manually cutting the connection during this presentation.”

You do NOT need to simulate this by switching offline after Sync Now. That is timing-dependent and may not drop the acknowledgement at all. A second empty sync also does not prove replay of the same operation.

## 8. Delta sync and resumption — bookmark analogy, saved evidence

Samjho: A device has applied change-log sequence 100. Its cursor is 100. Next pull requests changes AFTER 100. A batch containing 101–110 and its new cursor commit together. Interrupted application leaves cursor 100; a committed batch leaves cursor 110. Retry uses the last COMMITTED cursor.

Karo: briefly point to Settings' committed cursor if useful. Metrics → View reliability report → “Interrupted Delta Pull & Monotonic Cursor Recovery”. The case explains expected and actual recovery.

Bolo:
“Our cursor acts like a bookmark in the server change log. We request changes after the last committed point, rather than downloading the entire patient database each time. Records and their new cursor commit together locally. The saved interruption test checks safe resumption.”

Optional live incremental transfer: note B's current cursor, edit/sync one field on A, then sync B and show it receives that change and advances its cursor. This demonstrates incremental sync, NOT a deliberate interrupted transfer. You do not need this extra step in a six-minute demo.

## 9. Device recovery — do not erase your demo database

Samjho: Lost device ki uploaded records server par available hain. Never-uploaded edits ke liye server ke paas copy hi nahi. They need an independent backup.

Karo: Settings → show Download synced records. If you have rehearsed a separate fresh browser profile, use it; do not clear the current profile. Multiple incognito windows in the same session are not separate new devices. Otherwise just point to the action and saved “Disaster Device-Loss Recovery via Bootstrap Snapshot” test.

Bolo:
“A replacement device can download server-known patient records and observations through this recovery action. Queued local records are protected. This covers synchronized data; changes never uploaded from a destroyed device cannot be recovered from the server.”

If you click the button on an existing device, call it downloading/refreshing synced records, not proof that you recovered a destroyed device. The automated test is the evidence for the fresh-device scenario.

## 10. Metrics, encryption and closing — about 30 seconds

Metrics: first three cards are live device measurements. Conflict/recovery cards refer to a separately dated real automated report. Viewing it does not execute new tests. The previous simplified in-browser scenario runner has been removed from this screen and its results are not treated as backend evidence.

Bolo:
“We show live operation accounting, synchronization duration and estimated patient-sync JSON payload sizes. Separately, this dated automated report records tested conflict and recovery cases. These results apply to the measured samples and tested scenarios.”

Encryption:
“We have implemented and tested an AES-GCM encryption library. Integrating it across active patient, observation, outbox and conflict storage remains pending; the current local records are plaintext.”

Closing:
“RelayNova demonstrates reliable offline capture, synchronization, domain-aware conflict review and persisted CRDT community data. Our next priorities are active-storage encryption, stronger backend crash atomicity and production authentication.”

## If time is short

LIVE: offline save → reconnect → independent fields and same-field conflict → HLC simulator → G-Counter.
BRIEFLY: OR-Set labels.
EVIDENCE ONLY: replay, interrupted download and device-loss recovery, from the saved report.
CLOSING: honest metrics scope and encryption boundary.

Do not put every algorithm's internal state on screen. Explain the purpose; open technical logs only when the examiner asks.
