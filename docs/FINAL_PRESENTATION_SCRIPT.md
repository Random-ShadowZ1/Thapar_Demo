# RelayNova — final presentation draft

Prepared 1 November 2026. This combines the user's original opening with the accepted metrics/encryption closing. Spoken text is English; bracketed text is an action cue. About 6–7 minutes depending on live interactions. Use the same port in both profiles; current app is http://localhost:5174.

## 1. Problem and introduction

[Show problem statement, then Dashboard.]

“Our problem statement is Offline-First Sync for Last-Mile Health and Education.

In remote communities, connectivity is unreliable, but healthcare workers still need to register patients and capture observations. Multiple workers may also edit the same record independently.

The challenge is to synchronize these changes later without silently discarding valid information. Whenever an automatic merge is unsafe, the system must surface an explicit conflict.

Our project, RelayNova, demonstrates this through a community healthcare workflow.”

“This is RelayNova’s operational overview. It shows the records available on this device, pending synchronization work and conflicts requiring review. Our implemented use case is healthcare.

The interface reads from a local IndexedDB database through Dexie. The Express backend and MongoDB provide shared server-side state when connectivity is available.”

## 2. Offline capture

[Simulate Offline → Patients → register a fictional patient. Search its name and point to pending/revision 0.]

“I have deliberately put the application into simulated offline mode. I can still register this fictional patient because saving does not depend on a server response.

The patient record and its pending synchronization operation have been committed together in a local transaction.”

[Optional: Settings storage inspector; show patients and pendingOperations.]

“This inspector shows the actual on-device database. The patient is stored locally, and the outbox retains the operation that must be delivered later.”

[If asked why a transaction:]

“If the patient were saved without its outbox operation, the application could display a change that would never reach the server. The transaction ensures both are saved together or neither is saved.”

## 3. HLC

[Sync Lab → clock-skew teaching simulator → Generate Local Event → −10 Min → Generate Local Event.]

“Each actual local operation receives a Hybrid Logical Clock timestamp. It combines physical time with a logical counter, so timestamps can continue increasing even when a device clock moves backward. We persist the device checkpoint across reloads.

This panel is a controlled clock-skew simulator. Actual application operations use the same clock algorithm through a separate persistent clock path. The backend observes incoming timestamps, and the device observes timestamps returned by the server.

HLC orders events; it does not decide which clinical value is correct. That is why RelayNova does not use a simple last-write-wins rule for unsafe clinical conflicts.”

## 4. Reconnect and domain-aware merge

[Go online; sync if needed. Patient should become synced and receive a server revision.]

“On reconnect, our sync engine delivers the stored operation. The server processes it and returns an acknowledgement. Only after acknowledgement does the client remove it from the outbox.”

[Use a fresh fictional patient shared by two independent profiles. Sync both to the same revision; put both offline. A changes only phone, B changes only village. Sync A, B, then A.]

“These workers edited different fields from the same starting revision. We send only fields that were actually changed. The backend checks field-level revisions and preserves both independent edits.”

[Both sync, both offline; A and B now change village to different values. Sync A then B; show Conflicts.]

“Now both workers have changed the same field to different values. This produces an explicit conflict rather than a silent overwrite. The proposed change is retained for review.”

[Resolve this patient's conflict if time allows. Do not use previous false-conflict entries as the fresh example.]

## 5. G-Counter CRDT

[Sync Lab → Community visits. Sync both profiles to a common baseline. Both offline; A adds four visits, B adds three. Sync A/B/A and show baseline plus seven.]

“Different data types need different merge policies. Clinical fields need conservative review, while suitable community data can use conflict-free merge rules.

This is a live persisted demonstration of a G-Counter CRDT. Each worker maintains a cumulative counter component. We merge components using maximum and calculate the total by summing them. This preserves independent increments without double-counting repeated state delivery.

These controls save outreach counts in IndexedDB and synchronize them with MongoDB. They represent manually recorded community visits; registering a patient does not automatically increment this counter.”

## 6. OR-Set CRDT

[Sync Lab → Campaign labels. Both profiles offline: A adds School camp, B adds Village outreach. Sync A/B/A and show both labels.]

“Campaign labels are shared names for community outreach activities. This part of our prototype is a shared label list, not a complete campaign scheduling system.

The list uses an Observed-Remove Set, another CRDT. Workers can add or remove labels offline. Each addition has a unique internal identity, so a removal only removes additions the device has observed. An unseen concurrent addition survives.

This is a chosen add-wins rule for non-clinical labels. It does not decide medical facts or change patient allergies.”

[Optional if asked: both know School camp; both offline; A removes it, B re-adds the same text. After A/B/A sync the new addition survives. Re-adding the same text may still display only one chip.]

## 7. Replay and interrupted-download evidence

[Open Metrics → View reliability report → scroll below the five metric cards. These are saved automated results, not tests being executed by the button.]

“If the server saves a change but the acknowledgement is lost, the device cannot be certain whether the change succeeded. It retries the same operation ID. The server checks its stored receipt and returns the previous result instead of applying the mutation again.”

[Point to Lost Acknowledgment & Safe Outbox Retry.]

“This dated automated report records that failure case: the retry succeeds without creating another patient. The presentation is showing saved test evidence, not manually dropping a response.”

[Point to Interrupted Delta Pull & Monotonic Cursor Recovery.]

“For downloads, each device keeps a cursor: a bookmark in the server change log. If it has committed changes through position 100, it asks for changes after 100 instead of downloading the whole patient database again.

A downloaded batch and its cursor commit together locally. If applying the batch is interrupted, the previous committed cursor remains, and synchronization can retry from that point. This saved test records the interruption-and-resumption case.”

## 8. Device recovery

[Point to saved Device-Loss Recovery case. Optionally show Settings → Download synced records. No need to erase any browser database.]

“A replacement device can download server-known patients and observations through the recovery action. Locally queued records are protected.

This covers synchronized data. Changes never uploaded from a destroyed device cannot be recovered from the server; those require a separate backup.”

## 9. Accepted metrics and encryption closing

[Metrics: first three cards are live device measurements; conflict/recovery results come from the dated saved report.]

“We show live operation accounting, synchronization duration and estimated patient-sync JSON payload sizes. Separately, this dated automated report records tested conflict and recovery cases. These results apply to the measured samples and tested scenarios.”

“Our AES-GCM encryption library is implemented and tested, but integration across active local storage remains pending. Current patient records are plaintext.”

“RelayNova demonstrates offline capture, persistent synchronization, domain-aware conflict review and CRDT community data. Our next priorities are active-storage encryption, stronger backend crash atomicity and production authentication.”

## Speaking boundaries

- HLC skew controls: teaching simulator. G-Counter/OR-Set controls: persisted community-data demonstrations. They are not automatically applied to every clinical field.
- CRDT convergence requires eventual exchange of updates. Offline devices do not instantly share state.
- Add-wins avoids an interactive conflict for campaign membership by following a defined rule; it is not proof of clinical correctness.
- No live lost-acknowledgement or interrupted-transfer injection button exists. Metrics' View reliability report reveals saved test evidence below the five cards.
- Repeatedly clicking an empty Sync Now is not a replay test; creating another patient is not retrying the same operation.
- Cursor values and timestamps in the saved report belong to that test run, not the current browser.
- Existing data and prior conflicts must not be cleared just to make a presentation look clean.
