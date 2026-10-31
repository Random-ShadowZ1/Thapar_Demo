/**
 * Hybrid Logical Clock (HLC)
 * 
 * Based on Kulkarni et al. (2014):
 * "Logical Physical Clocks and Consistent Snapshots in Globally Distributed Databases"
 * 
 * An HLC timestamp combines:
 * 1. wallTimeMs: bounded physical millisecond timestamp
 * 2. logicalCounter: monotonically increasing integer for causal ordering within same ms or under clock skew
 * 3. replicaId: tie-breaker ensuring a strict global order
 */

export interface HLCTimestamp {
  wallTimeMs: number;
  logicalCounter: number;
  replicaId: string;
}

export class HybridLogicalClock {
  private latestTime: number = 0;
  private logicalCounter: number = 0;
  private replicaId: string;

  constructor(replicaId: string, checkpoint?: HLCTimestamp) {
    this.replicaId = replicaId;
    if (checkpoint) {
      this.latestTime = checkpoint.wallTimeMs;
      this.logicalCounter = checkpoint.logicalCounter;
    }
  }

  getReplicaId(): string {
    return this.replicaId;
  }

  /**
   * Generates a new HLC timestamp for a local event (e.g. creating/updating a record).
   * Enforces: l.j = max(l.j, pt.j)
   */
  now(physicalNowMs: number = Date.now()): HLCTimestamp {
    const pt = physicalNowMs;
    if (pt > this.latestTime) {
      this.latestTime = pt;
      this.logicalCounter = 0;
    } else {
      // Clock skew detected or sub-millisecond concurrency -> increment logical counter
      this.logicalCounter += 1;
    }

    return {
      wallTimeMs: this.latestTime,
      logicalCounter: this.logicalCounter,
      replicaId: this.replicaId,
    };
  }

  /**
   * Updates the local clock upon receiving a remote operation or message.
   * Enforces: l.j = max(l.j, remote.l, pt.j)
   */
  update(remote: HLCTimestamp, physicalNowMs: number = Date.now()): HLCTimestamp {
    const pt = physicalNowMs;
    const maxTime = Math.max(this.latestTime, remote.wallTimeMs, pt);

    if (maxTime === this.latestTime && maxTime === remote.wallTimeMs) {
      this.logicalCounter = Math.max(this.logicalCounter, remote.logicalCounter) + 1;
    } else if (maxTime === this.latestTime) {
      this.logicalCounter += 1;
    } else if (maxTime === remote.wallTimeMs) {
      this.logicalCounter = remote.logicalCounter + 1;
    } else {
      this.logicalCounter = 0;
    }

    this.latestTime = maxTime;

    return {
      wallTimeMs: this.latestTime,
      logicalCounter: this.logicalCounter,
      replicaId: this.replicaId,
    };
  }

  /**
   * String representation in standard ISO:counter:replica format.
   * Example: 2026-10-31T15:20:00.000Z:0:worker-A
   */
  static format(hlc: HLCTimestamp): string {
    return `${new Date(hlc.wallTimeMs).toISOString()}:${hlc.logicalCounter}:${hlc.replicaId}`;
  }

  /**
   * Parses standard ISO:counter:replica string back into HLCTimestamp vector.
   */
  static parse(formatted: string): HLCTimestamp {
    const lastColon = formatted.lastIndexOf(':');
    const secondLastColon = formatted.lastIndexOf(':', lastColon - 1);
    const isoStr = formatted.substring(0, secondLastColon);
    const counterStr = formatted.substring(secondLastColon + 1, lastColon);
    const replicaId = formatted.substring(lastColon + 1);

    return {
      wallTimeMs: new Date(isoStr).getTime(),
      logicalCounter: parseInt(counterStr, 10),
      replicaId,
    };
  }

  /**
   * Total ordering comparison: a < b returns negative, a === b returns 0, a > b returns positive.
   */
  static compare(a: HLCTimestamp, b: HLCTimestamp): number {
    if (a.wallTimeMs !== b.wallTimeMs) {
      return a.wallTimeMs - b.wallTimeMs;
    }
    if (a.logicalCounter !== b.logicalCounter) {
      return a.logicalCounter - b.logicalCounter;
    }
    return a.replicaId.localeCompare(b.replicaId);
  }
}

