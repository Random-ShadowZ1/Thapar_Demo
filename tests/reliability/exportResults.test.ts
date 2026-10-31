import test from 'node:test';
import assert from 'node:assert';
import { harness } from './reliabilityHarness.js';

test('Export Reliability Test Suite Results Artifact', async () => {
  const exportedPath = harness.exportResultsToFile('docs/demo/RELIABILITY_TEST_RESULTS.json');
  const summary = harness.getSummary();

  console.log('\n======================================================');
  console.log('📊 RELIABILITY & CONSISTENCY TEST SUITE SUMMARY');
  console.log('======================================================');
  console.log(`Test Run ID:      ${summary.testRunId}`);
  console.log(`Total Scenarios:  ${summary.totalScenarios}`);
  console.log(`Passed:           ${summary.passed}`);
  console.log(`Failed:           ${summary.failed}`);
  console.log(`Pass Rate:        ${summary.passRatePercent}%`);
  console.log(`Results File:     ${exportedPath}`);
  console.log('======================================================\n');

  assert.strictEqual(summary.failed, 0, 'All reliability scenarios must pass');
});

