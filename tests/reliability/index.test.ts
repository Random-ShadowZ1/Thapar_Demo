/**
 * Comprehensive Reliability & Consistency Test Suite Runner
 * BIOS Hackathon Problem Statement 05
 * 
 * Runs all reliability suites sequentially in a single process to guarantee
 * deterministic fault injection, shared telemetry harness recording, and
 * complete export of docs/demo/RELIABILITY_TEST_RESULTS.json.
 */

import './hlc.test.js';
import './idempotency.test.js';
import './resumablePull.test.js';
import './deviceRecovery.test.js';
import './conflictCorrectness.test.js';
import './exportResults.test.js';

