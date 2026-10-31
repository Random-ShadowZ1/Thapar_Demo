/**
 * Reliability Scenario Results Collector & Machine-Readable Exporter
 * BIOS Hackathon Problem Statement 05 - Phase 4 Reliability Verification
 */

import fs from 'node:fs';
import path from 'node:path';

export interface ReliabilityScenarioResult {
  testRunId: string;
  scenarioId: string;
  category: 'idempotency' | 'resumable_pull' | 'device_recovery' | 'conflict' | 'hlc' | 'fault_injection';
  scenarioName: string;
  expectedOutcome: string;
  actualOutcome: string;
  passed: boolean;
  durationMs: number;
  failureReason?: string;
  details?: Record<string, unknown>;
}

export interface ReliabilitySuiteSummary {
  testRunId: string;
  timestamp: string;
  totalScenarios: number;
  passed: number;
  failed: number;
  passRatePercent: number;
  totalDurationMs: number;
  scenarios: ReliabilityScenarioResult[];
}

export class ReliabilityHarness {
  private static instance: ReliabilityHarness | null = null;
  private testRunId: string;
  private results: ReliabilityScenarioResult[] = [];
  private startTime: number;

  private constructor() {
    this.testRunId = `rel_run_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.startTime = Date.now();
  }

  static getInstance(): ReliabilityHarness {
    if (!ReliabilityHarness.instance) {
      ReliabilityHarness.instance = new ReliabilityHarness();
    }
    return ReliabilityHarness.instance;
  }

  getRunId(): string {
    return this.testRunId;
  }

  record(result: Omit<ReliabilityScenarioResult, 'testRunId'>): void {
    this.results.push({
      ...result,
      testRunId: this.testRunId,
    });
  }

  getSummary(): ReliabilitySuiteSummary {
    const passed = this.results.filter((r) => r.passed).length;
    const failed = this.results.length - passed;
    const passRatePercent = this.results.length > 0 ? Math.round((passed / this.results.length) * 10000) / 100 : 0;
    const totalDurationMs = Date.now() - this.startTime;

    return {
      testRunId: this.testRunId,
      timestamp: new Date().toISOString(),
      totalScenarios: this.results.length,
      passed,
      failed,
      passRatePercent,
      totalDurationMs,
      scenarios: this.results,
    };
  }

  exportResultsToFile(relativePath: string = 'docs/demo/RELIABILITY_TEST_RESULTS.json'): string {
    const summary = this.getSummary();
    const fullPath = path.resolve(process.cwd(), relativePath);
    const dir = path.dirname(fullPath);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(fullPath, JSON.stringify(summary, null, 2), 'utf8');
    return fullPath;
  }
}

export const harness = ReliabilityHarness.getInstance();

