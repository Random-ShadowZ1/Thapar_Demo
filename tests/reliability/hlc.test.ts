/**
 * Part E — Hybrid Logical Clock (HLC) Reliability & Monotonicity Verification
 * BIOS Hackathon PS05 Specification - Section 14.2 & Part E
 */

import test from 'node:test';
import assert from 'node:assert';
import { HybridLogicalClock, type HLCTimestamp } from '../../shared/src/hlc.js';
import { harness } from './reliabilityHarness.js';

test('Part E — Hybrid Logical Clock (HLC) Invariants & Causality Engine', async (t) => {
  const replicaA = 'device-replica-alpha';
  const replicaB = 'device-replica-beta';

  // 1. Initial State & Invariants
  await t.test('1. HLC Initialization: Correct physical time, counter 0, and replica ID', () => {
    const start = performance.now();
    const hlcA = new HybridLogicalClock(replicaA);
    const beforeMs = Date.now();
    const ts = hlcA.now();
    const afterMs = Date.now();

    const validPhysicalTime = ts.wallTimeMs >= beforeMs && ts.wallTimeMs <= afterMs;
    const validCounter = ts.logicalCounter === 0;
    const validReplica = ts.replicaId === replicaA;
    const passed = validPhysicalTime && validCounter && validReplica;

    harness.record({
      scenarioId: 'hlc_initialization',
      category: 'hlc',
      scenarioName: 'HLC Initialization Invariants',
      expectedOutcome: 'Wall time within current epoch, logical counter 0, stable replica ID',
      actualOutcome: passed
        ? `Initialized: l=${ts.wallTimeMs}, c=0, id=${ts.replicaId}`
        : 'Initialization invariant failed',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(validPhysicalTime, 'Physical time must be close to current wall clock');
    assert.strictEqual(ts.logicalCounter, 0, 'Initial counter must be 0');
    assert.strictEqual(ts.replicaId, replicaA, 'Replica ID must match constructor');
  });

  // 2. Strict Monotonicity on Local Sub-Millisecond Events
  await t.test('2. Sub-millisecond local event progression: Preserves strict monotonicity via counter', () => {
    const start = performance.now();
    const hlcA = new HybridLogicalClock(replicaA);
    const fixedWallTime = 1700000000000;

    // Generate 5 rapid events in the exact same millisecond
    const t0 = hlcA.now(fixedWallTime);
    const t1 = hlcA.now(fixedWallTime);
    const t2 = hlcA.now(fixedWallTime);
    const t3 = hlcA.now(fixedWallTime);
    const t4 = hlcA.now(fixedWallTime);

    const countersIncremented =
      t0.logicalCounter === 0 &&
      t1.logicalCounter === 1 &&
      t2.logicalCounter === 2 &&
      t3.logicalCounter === 3 &&
      t4.logicalCounter === 4;

    const strictlyOrdered =
      HybridLogicalClock.compare(t0, t1) < 0 &&
      HybridLogicalClock.compare(t1, t2) < 0 &&
      HybridLogicalClock.compare(t2, t3) < 0 &&
      HybridLogicalClock.compare(t3, t4) < 0;

    const passed = countersIncremented && strictlyOrdered;

    harness.record({
      scenarioId: 'hlc_sub_millisecond_progression',
      category: 'hlc',
      scenarioName: 'Sub-Millisecond Event Progression & Monotonicity',
      expectedOutcome: 'Counter increments monotonically (0->1->2->3->4) when wall time stalls',
      actualOutcome: passed
        ? `Strict ordering verified across 5 sub-ms events: c=0..4, compare < 0`
        : 'Monotonic counter failure',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(countersIncremented, 'Logical counter must increment for same millisecond');
    assert.ok(strictlyOrdered, 'Each successive event must compare as strictly greater');
  });

  // 3. Backward Physical Clock Skew Jump
  await t.test('3. Clock Skew (Backward Jump): Preserves monotonicity when local wall clock rewinds', () => {
    const start = performance.now();
    const hlcA = new HybridLogicalClock(replicaA);
    const timeT0 = 1700000060000; // 1 minute in future
    const event1 = hlcA.now(timeT0);

    // Wall clock jumps backward by 30 seconds (e.g. user manually changes device clock or NTP step backwards)
    const timeT1 = timeT0 - 30000;
    const event2 = hlcA.now(timeT1);

    // Monotonicity rule: l must never decrease, and counter must increment!
    const timeHeld = event2.wallTimeMs === event1.wallTimeMs;
    const counterIncremented = event2.logicalCounter === event1.logicalCounter + 1;
    const strictlyOrdered = HybridLogicalClock.compare(event1, event2) < 0;
    const passed = timeHeld && counterIncremented && strictlyOrdered;

    harness.record({
      scenarioId: 'hlc_backward_clock_skew',
      category: 'hlc',
      scenarioName: 'Backward Physical Clock Skew Resistance',
      expectedOutcome: 'Physical component held at max observed, counter incremented; zero backward jump',
      actualOutcome: passed
        ? `Protected: Wall time maintained at ${event1.wallTimeMs}, c bumped to ${event2.logicalCounter}`
        : 'Clock jumped backwards!',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(event2.wallTimeMs, event1.wallTimeMs, 'Wall clock component must not decrease');
    assert.strictEqual(event2.logicalCounter, event1.logicalCounter + 1, 'Counter must increment');
    assert.ok(strictlyOrdered, 'Event 2 must be strictly causally greater than Event 1');
  });

  // 4. Remote Event Receipt & Causality Catch-Up
  await t.test('4. Remote Event Receipt: Advances local clock to max(local, remote) + 1', () => {
    const start = performance.now();
    const hlcA = new HybridLogicalClock(replicaA);
    const hlcB = new HybridLogicalClock(replicaB);

    const localTimeA = 1700000000000;
    const eventA = hlcA.now(localTimeA);

    // Worker B generated an event 10 seconds ahead
    const remoteTimeB = localTimeA + 10000;
    const eventB = hlcB.now(remoteTimeB);

    // Worker A receives Worker B's message while A's local wall clock is still at localTimeA + 1000
    const receiptTimeA = localTimeA + 1000;
    const mergedA = hlcA.update(eventB, receiptTimeA);

    // HLC invariant: merged.wallTimeMs == eventB.wallTimeMs, merged > eventB, merged > eventA
    const caughtUp = mergedA.wallTimeMs === eventB.wallTimeMs;
    const counterResetOrBumped = mergedA.logicalCounter === eventB.logicalCounter + 1;
    const causallyFollowsB = HybridLogicalClock.compare(eventB, mergedA) < 0;
    const causallyFollowsA = HybridLogicalClock.compare(eventA, mergedA) < 0;
    const passed = caughtUp && counterResetOrBumped && causallyFollowsB && causallyFollowsA;

    harness.record({
      scenarioId: 'hlc_remote_message_merge',
      category: 'hlc',
      scenarioName: 'Remote Message Receipt & Causality Merge',
      expectedOutcome: 'Local clock advances to remote physical time + logical counter increment',
      actualOutcome: passed
        ? `Advanced: l=${mergedA.wallTimeMs}, c=${mergedA.logicalCounter}, strictly follows both A and B`
        : 'Failed to advance to remote causality',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(mergedA.wallTimeMs, eventB.wallTimeMs);
    assert.strictEqual(mergedA.logicalCounter, eventB.logicalCounter + 1);
    assert.ok(causallyFollowsB, 'Merged event must strictly succeed remote event B');
    assert.ok(causallyFollowsA, 'Merged event must strictly succeed prior local event A');
  });

  // 5. Deterministic Tie-Breaking with Replica ID
  await t.test('5. Deterministic Tie-Breaking: Identical (l, c) broken deterministically by replicaId', () => {
    const start = performance.now();
    const ts1: HLCTimestamp = {
      wallTimeMs: 1700000000000,
      logicalCounter: 5,
      replicaId: 'device-01',
    };
    const ts2: HLCTimestamp = {
      wallTimeMs: 1700000000000,
      logicalCounter: 5,
      replicaId: 'device-02',
    };

    const comp1 = HybridLogicalClock.compare(ts1, ts2);
    const comp2 = HybridLogicalClock.compare(ts2, ts1);
    const compEqual = HybridLogicalClock.compare(ts1, { ...ts1 });

    const deterministic = comp1 < 0 && comp2 > 0 && compEqual === 0;

    harness.record({
      scenarioId: 'hlc_deterministic_tie_breaking',
      category: 'hlc',
      scenarioName: 'Deterministic Total Ordering Tie-Breaking',
      expectedOutcome: 'Identical (l, c) broken deterministically by lexicographical replicaId',
      actualOutcome: deterministic
        ? 'Total ordering invariant verified: device-01 < device-02'
        : 'Inconsistent ordering',
      passed: deterministic,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(comp1 < 0, 'device-01 must order before device-02');
    assert.ok(comp2 > 0, 'device-02 must order after device-01');
    assert.strictEqual(compEqual, 0, 'Identical timestamps must compare equal');
  });

  // 6. Formatting & String Parsing Round-Trip
  await t.test('6. Formatting and Parsing: Round-trip preservation of HLC string format', () => {
    const start = performance.now();
    const original: HLCTimestamp = {
      wallTimeMs: 1700000012345,
      logicalCounter: 42,
      replicaId: 'worker-tablet-99',
    };

    const formatted = HybridLogicalClock.format(original);
    const parsed = HybridLogicalClock.parse(formatted);

    const roundTripMatches =
      parsed.wallTimeMs === original.wallTimeMs &&
      parsed.logicalCounter === original.logicalCounter &&
      parsed.replicaId === original.replicaId;

    harness.record({
      scenarioId: 'hlc_formatting_and_parsing',
      category: 'hlc',
      scenarioName: 'HLC Serialization Round-Trip',
      expectedOutcome: 'Formatted string parsed back into identical timestamp vector',
      actualOutcome: roundTripMatches
        ? `Formatted: "${formatted}" -> Parsed exactly: l=${parsed.wallTimeMs}, c=${parsed.logicalCounter}, id=${parsed.replicaId}`
        : 'Serialization mismatch',
      passed: roundTripMatches,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(roundTripMatches, 'Parsed timestamp must exactly match original');
  });
});

