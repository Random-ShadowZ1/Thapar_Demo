/**
 * Grow-Only Counter (G-Counter) CRDT
 * BIOS PS05 Specification - Conflict-Free Replicated Data Types
 * 
 * A state-based G-Counter (CvRDT) for non-clinical community healthcare activity counts
 * (e.g., outreach visits, health awareness attendee tallies, kit distributions).
 * 
 * Invariants:
 * 1. Monotonic: Values can only grow (increments >= 0).
 * 2. Component-wise Maximum: Merging state A and state B takes max(A[r], B[r]) for each replica r.
 * 3. Commutative: merge(A, B) === merge(B, A).
 * 4. Associative: merge(merge(A, B), C) === merge(A, merge(B, C)).
 * 5. Idempotent: merge(A, A) === A.
 * 6. Repeated delivery of the same increment state does not increase the counter.
 */

export interface GCounterState {
  counts: Record<string, number>;
}

export class GCounter {
  private readonly replicaId: string;
  private counts: Record<string, number>;

  constructor(replicaId: string, initialState?: GCounterState | Record<string, number>) {
    if (!replicaId || typeof replicaId !== 'string') {
      throw new Error('GCounter requires a non-empty replicaId string.');
    }
    this.replicaId = replicaId;
    this.counts = {};

    if (initialState) {
      const source = 'counts' in initialState ? initialState.counts : initialState;
      for (const [k, v] of Object.entries(source)) {
        if (typeof v === 'number' && v >= 0) {
          this.counts[k] = Math.floor(v);
        }
      }
    }

    if (!this.counts[this.replicaId]) {
      this.counts[this.replicaId] = 0;
    }
  }

  getReplicaId(): string {
    return this.replicaId;
  }

  /**
   * Increments the local replica's counter.
   * Increments must be non-negative integers.
   */
  increment(amount: number = 1): number {
    if (typeof amount !== 'number' || amount < 0 || !Number.isFinite(amount)) {
      throw new Error(`GCounter increment amount must be a non-negative finite number. Received: ${amount}`);
    }
    const current = this.counts[this.replicaId] || 0;
    const added = Math.floor(amount);
    this.counts[this.replicaId] = current + added;
    return this.counts[this.replicaId];
  }

  /**
   * Returns the value for a specific replica component.
   */
  getComponent(replicaId: string): number {
    return this.counts[replicaId] || 0;
  }

  /**
   * Calculates the global total across all replica components.
   */
  value(): number {
    let total = 0;
    for (const count of Object.values(this.counts)) {
      total += count;
    }
    return total;
  }

  /**
   * Returns a deep clone of the current G-Counter state.
   */
  getState(): GCounterState {
    return {
      counts: { ...this.counts },
    };
  }

  /**
   * Merges remote G-Counter state into this instance using component-wise maximum.
   * In-place mutation for efficiency, returns this instance for chaining.
   */
  merge(remote: GCounter | GCounterState): this {
    const remoteState = remote instanceof GCounter ? remote.getState() : remote;
    const merged = GCounter.mergeStates(this.getState(), remoteState);
    this.counts = merged.counts;
    return this;
  }

  /**
   * Pure functional merge of two G-Counter states using component-wise maximum.
   * Satisfies: Commutative, Associative, Idempotent.
   */
  static mergeStates(a: GCounterState, b: GCounterState): GCounterState {
    const result: Record<string, number> = {};
    const allReplicas = new Set([
      ...Object.keys(a.counts || {}),
      ...Object.keys(b.counts || {}),
    ]);

    for (const r of allReplicas) {
      const valA = a.counts?.[r] ?? 0;
      const valB = b.counts?.[r] ?? 0;
      result[r] = Math.max(valA, valB);
    }

    return { counts: result };
  }

  /**
   * Serialization to JSON-safe representation.
   */
  toJSON(): GCounterState {
    return this.getState();
  }

  /**
   * Deserializes state back into a GCounter instance.
   */
  static fromJSON(json: GCounterState | string, replicaId: string): GCounter {
    const parsed: GCounterState = typeof json === 'string' ? JSON.parse(json) : json;
    return new GCounter(replicaId, parsed);
  }

  /**
   * Compares two states for mathematical equivalence.
   */
  static isEqual(a: GCounterState, b: GCounterState): boolean {
    const keysA = Object.keys(a.counts || {}).filter((k) => a.counts[k] > 0);
    const keysB = Object.keys(b.counts || {}).filter((k) => b.counts[k] > 0);
    const allKeys = new Set([...keysA, ...keysB]);

    for (const k of allKeys) {
      if ((a.counts?.[k] ?? 0) !== (b.counts?.[k] ?? 0)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Partial order (lattice dominance): a <= b if for all replicas r, a[r] <= b[r].
   */
  static isLesserOrEqual(a: GCounterState, b: GCounterState): boolean {
    const allKeys = new Set([
      ...Object.keys(a.counts || {}),
      ...Object.keys(b.counts || {}),
    ]);
    for (const k of allKeys) {
      if ((a.counts?.[k] ?? 0) > (b.counts?.[k] ?? 0)) {
        return false;
      }
    }
    return true;
  }
}

