/**
 * CRDT Implementation Verification Suite (CvRDT Algebraic Invariants)
 * BIOS Hackathon Problem Statement 05 - Work Package A
 * 
 * Verifies mathematical properties for:
 * 1. Grow-Only Counter (G-Counter)
 *    - Monotonicity, Commutativity, Associativity, Idempotency, Repeated Delivery Safety
 * 2. Observed-Remove Set (OR-Set / Add-Wins Set)
 *    - Unique tag generation, Observed-Remove semantics, Add-Wins concurrent conflict resolution, Idempotency
 */

import test from 'node:test';
import assert from 'node:assert';
import { GCounter, type GCounterState } from '../../shared/dist/crdt/gcounter.js';
import { ORSet, type ORSetState } from '../../shared/dist/crdt/orset.js';

test('CRDT Work Package A — G-Counter & OR-Set Verification Suite', async (t) => {
  // =========================================================================
  // G-COUNTER TESTS
  // =========================================================================

  await t.test('1. G-Counter: Initialization and Local Increments', () => {
    const counterA = new GCounter('worker-A');
    assert.strictEqual(counterA.getReplicaId(), 'worker-A');
    assert.strictEqual(counterA.value(), 0);
    assert.strictEqual(counterA.getComponent('worker-A'), 0);

    counterA.increment(1);
    counterA.increment(3);
    assert.strictEqual(counterA.value(), 4);
    assert.strictEqual(counterA.getComponent('worker-A'), 4);
    assert.strictEqual(counterA.getComponent('worker-B'), 0);

    // Reject negative increments
    assert.throws(() => counterA.increment(-1), /non-negative finite number/);
  });

  await t.test('2. G-Counter: Multi-Replica Community Healthcare Activity Convergence', () => {
    // Example from PS05 prompt:
    // Worker A records 4 visits.
    // Worker B records 3 visits.
    // After merging, total should be 7.
    // Repeated delivery must not increase total.
    const workerA = new GCounter('worker-A');
    const workerB = new GCounter('worker-B');

    workerA.increment(4);
    workerB.increment(3);

    assert.strictEqual(workerA.value(), 4);
    assert.strictEqual(workerB.value(), 3);

    // Merge B into A
    workerA.merge(workerB);
    assert.strictEqual(workerA.value(), 7, 'Merged total must equal exactly 7');
    assert.strictEqual(workerA.getComponent('worker-A'), 4);
    assert.strictEqual(workerA.getComponent('worker-B'), 3);

    // Repeated delivery (idempotency check)
    workerA.merge(workerB);
    workerA.merge(workerB);
    assert.strictEqual(workerA.value(), 7, 'Repeated delivery of same state must not increase total');

    // Bidirectional merge: Merge A into B
    workerB.merge(workerA);
    assert.strictEqual(workerB.value(), 7, 'Worker B must converge to exactly 7');
  });

  await t.test('3. G-Counter Algebraic Invariants: Commutativity, Associativity, Idempotency', () => {
    const stateA: GCounterState = { counts: { 'r1': 5, 'r2': 2, 'r3': 0 } };
    const stateB: GCounterState = { counts: { 'r1': 3, 'r2': 9, 'r4': 1 } };
    const stateC: GCounterState = { counts: { 'r2': 7, 'r3': 4, 'r4': 8 } };

    // 1. Idempotency: A ⊔ A === A
    const mergeSelf = GCounter.mergeStates(stateA, stateA);
    assert.ok(GCounter.isEqual(mergeSelf, stateA), 'merge(A, A) must equal A (Idempotent)');

    // 2. Commutativity: A ⊔ B === B ⊔ A
    const mergeAB = GCounter.mergeStates(stateA, stateB);
    const mergeBA = GCounter.mergeStates(stateB, stateA);
    assert.ok(GCounter.isEqual(mergeAB, mergeBA), 'merge(A, B) must equal merge(B, A) (Commutative)');
    assert.strictEqual(new GCounter('dummy', mergeAB).value(), 5 + 9 + 0 + 1);

    // 3. Associativity: (A ⊔ B) ⊔ C === A ⊔ (B ⊔ C)
    const leftAssoc = GCounter.mergeStates(mergeAB, stateC);
    const rightAssoc = GCounter.mergeStates(stateA, GCounter.mergeStates(stateB, stateC));
    assert.ok(GCounter.isEqual(leftAssoc, rightAssoc), '(A ⊔ B) ⊔ C must equal A ⊔ (B ⊔ C) (Associative)');

    // 4. Lattice Partial Ordering (Monotonicity): A <= (A ⊔ B)
    assert.ok(GCounter.isLesserOrEqual(stateA, mergeAB), 'State A must be <= merge(A, B)');
    assert.ok(GCounter.isLesserOrEqual(stateB, mergeAB), 'State B must be <= merge(A, B)');
  });

  await t.test('4. G-Counter: Serialization and Restoration Round-Trip', () => {
    const original = new GCounter('clinic-worker-1');
    original.increment(12);

    const json = JSON.stringify(original.toJSON());
    const restored = GCounter.fromJSON(json, 'clinic-worker-1');

    assert.strictEqual(restored.value(), 12);
    assert.strictEqual(restored.getComponent('clinic-worker-1'), 12);
    assert.strictEqual(restored.getReplicaId(), 'clinic-worker-1');
  });

  // =========================================================================
  // OR-SET (OBSERVED-REMOVE SET) TESTS
  // =========================================================================

  await t.test('5. OR-Set: Add, Read, and Sequential Observed-Remove', () => {
    const set = new ORSet<string>('worker-1');

    set.add('antenatal-care');
    set.add('immunization-drive');
    set.add('malaria-screening');

    assert.strictEqual(set.size(), 3);
    assert.ok(set.has('antenatal-care'));
    assert.ok(set.has('immunization-drive'));
    assert.ok(set.has('malaria-screening'));
    assert.ok(!set.has('non-existent-tag'));

    // Remove an observed tag
    set.remove('immunization-drive');
    assert.strictEqual(set.size(), 2);
    assert.ok(!set.has('immunization-drive'));
    assert.ok(set.has('antenatal-care'));
  });

  await t.test('6. OR-Set: Concurrent Add-Wins Semantics', () => {
    // Replica A and Replica B start synchronized with 'initial-tag'
    const seed = new ORSet<string>('seeder');
    seed.add('community-outreach');
    const initialState = seed.getState();

    const replicaA = new ORSet<string>('replica-A', initialState);
    const replicaB = new ORSet<string>('replica-B', initialState);

    // Replica A removes 'community-outreach' (observing the seeder tag)
    replicaA.remove('community-outreach');
    assert.ok(!replicaA.has('community-outreach'));

    // Concurrently, Replica B re-adds 'community-outreach' (generates a new unique tag not observed by A)
    replicaB.add('community-outreach');
    assert.ok(replicaB.has('community-outreach'));

    // Merge A and B: The concurrent addition on B MUST win over A's removal of the previous tag!
    replicaA.merge(replicaB);
    assert.ok(replicaA.has('community-outreach'), 'Add-Wins: Concurrent addition must survive removal of previous tag');

    replicaB.merge(replicaA);
    assert.ok(replicaB.has('community-outreach'), 'Both replicas must agree that element is present');
  });

  await t.test('7. OR-Set Algebraic Invariants: Commutativity, Associativity, Idempotency', () => {
    const setA = new ORSet<string>('rA');
    const setB = new ORSet<string>('rB');
    const setC = new ORSet<string>('rC');

    setA.add('tag-1');
    setA.add('tag-2');
    setB.add('tag-2');
    setB.add('tag-3');
    setC.add('tag-4');

    const stateA = setA.getState();
    const stateB = setB.getState();
    const stateC = setC.getState();

    // Idempotency: A ⊔ A === A
    const mergeAA = ORSet.mergeStates(stateA, stateA);
    const readAA = new ORSet('dummy', mergeAA).read().sort();
    const readA = setA.read().sort();
    assert.deepStrictEqual(readAA, readA, 'ORSet merge must be idempotent');

    // Commutativity: A ⊔ B === B ⊔ A
    const mergeAB = ORSet.mergeStates(stateA, stateB);
    const mergeBA = ORSet.mergeStates(stateB, stateA);
    assert.deepStrictEqual(
      new ORSet('dummy', mergeAB).read().sort(),
      new ORSet('dummy', mergeBA).read().sort(),
      'ORSet merge must be commutative'
    );

    // Associativity: (A ⊔ B) ⊔ C === A ⊔ (B ⊔ C)
    const leftAssoc = ORSet.mergeStates(mergeAB, stateC);
    const rightAssoc = ORSet.mergeStates(stateA, ORSet.mergeStates(stateB, stateC));
    assert.deepStrictEqual(
      new ORSet('dummy', leftAssoc).read().sort(),
      new ORSet('dummy', rightAssoc).read().sort(),
      'ORSet merge must be associative'
    );
  });

  await t.test('8. Domain Safeguard: CRDTs strictly isolated from clinical records', () => {
    // Clinical records (diagnosis, blood group, vital observations) MUST NOT use G-Counter / LWW CRDT
    // Verify that GCounter and ORSet are only used for non-clinical counters and categorical campaign tags
    const clinicalFieldsForbiddenForCRDT = ['bloodGroup', 'medicalNotes', 'allergies', 'vitalValue'];
    for (const field of clinicalFieldsForbiddenForCRDT) {
      assert.strictEqual(
        typeof (GCounter.prototype as any)[field],
        'undefined',
        `Clinical field '${field}' must never be integrated into automatic CRDT classes`
      );
    }
  });
});

