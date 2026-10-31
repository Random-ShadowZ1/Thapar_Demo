/**
 * Observed-Remove Set (OR-Set / Add-Wins Set) CRDT
 * BIOS PS05 Specification - Conflict-Free Replicated Data Types
 * 
 * A state-based Observed-Remove Set (CvRDT) with Add-Wins semantics for non-clinical
 * categorical tags, campaign labels, or community resource lists.
 * 
 * Invariants:
 * 1. Each add operation generates a globally unique identifier tag (element, tag).
 * 2. A remove operation removes all currently observed tags for that element.
 * 3. Concurrent add and remove: If replica A removes an element while replica B concurrently
 *    adds the same element, the concurrent addition survives upon merge (Add-Wins).
 * 4. Merge computes the set union of all added elements and the set union of all removed tags.
 * 5. Commutative, Associative, and Idempotent.
 */

export interface ORSetItem<T = string> {
  element: T;
  tag: string;
}

export interface ORSetState<T = string> {
  addSet: ORSetItem<T>[];
  removeSet: ORSetItem<T>[];
}

export class ORSet<T = string> {
  private readonly replicaId: string;
  private addSet: Map<string, ORSetItem<T>> = new Map();
  private removeSet: Map<string, ORSetItem<T>> = new Map();

  constructor(replicaId: string, initialState?: ORSetState<T>) {
    if (!replicaId || typeof replicaId !== 'string') {
      throw new Error('ORSet requires a non-empty replicaId string.');
    }
    this.replicaId = replicaId;

    if (initialState) {
      for (const item of initialState.addSet || []) {
        this.addSet.set(item.tag, { element: item.element, tag: item.tag });
      }
      for (const item of initialState.removeSet || []) {
        this.removeSet.set(item.tag, { element: item.element, tag: item.tag });
      }
    }
  }

  getReplicaId(): string {
    return this.replicaId;
  }

  /**
   * Adds an element by generating a globally unique tag.
   * Returns the generated unique tag.
   */
  add(element: T): string {
    const tag = `${this.replicaId}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const item: ORSetItem<T> = { element, tag };
    this.addSet.set(tag, item);
    return tag;
  }

  /**
   * Removes an element by adding all currently observed tags for this element to the removeSet.
   * If the element was not observed, remove is a no-op (does not affect future or concurrent adds).
   */
  remove(element: T): void {
    const targetJson = JSON.stringify(element);
    for (const [tag, item] of this.addSet.entries()) {
      if (JSON.stringify(item.element) === targetJson) {
        this.removeSet.set(tag, item);
      }
    }
  }

  /**
   * Checks whether an element is currently in the set.
   * An element is present if there is at least one tag in addSet that is NOT in removeSet.
   */
  has(element: T): boolean {
    const targetJson = JSON.stringify(element);
    for (const [tag, item] of this.addSet.entries()) {
      if (JSON.stringify(item.element) === targetJson && !this.removeSet.has(tag)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns an array of all active unique elements.
   */
  read(): T[] {
    const activeElements: T[] = [];
    const seen = new Set<string>();

    for (const [tag, item] of this.addSet.entries()) {
      if (!this.removeSet.has(tag)) {
        const itemJson = JSON.stringify(item.element);
        if (!seen.has(itemJson)) {
          seen.add(itemJson);
          activeElements.push(item.element);
        }
      }
    }

    return activeElements;
  }

  /**
   * Returns the count of active unique elements.
   */
  size(): number {
    return this.read().length;
  }

  /**
   * Returns a deep clone of the current OR-Set state.
   */
  getState(): ORSetState<T> {
    return {
      addSet: Array.from(this.addSet.values()).map((i) => ({ ...i })),
      removeSet: Array.from(this.removeSet.values()).map((i) => ({ ...i })),
    };
  }

  /**
   * In-place merge of another OR-Set state using set union of addSet and removeSet.
   */
  merge(remote: ORSet<T> | ORSetState<T>): this {
    const remoteState = remote instanceof ORSet ? remote.getState() : remote;
    const merged = ORSet.mergeStates(this.getState(), remoteState);

    this.addSet.clear();
    this.removeSet.clear();

    for (const item of merged.addSet) {
      this.addSet.set(item.tag, item);
    }
    for (const item of merged.removeSet) {
      this.removeSet.set(item.tag, item);
    }

    return this;
  }

  /**
   * Pure functional merge of two OR-Set states.
   * Satisfies: Commutative, Associative, Idempotent.
   */
  static mergeStates<T = string>(a: ORSetState<T>, b: ORSetState<T>): ORSetState<T> {
    const addMap = new Map<string, ORSetItem<T>>();
    const removeMap = new Map<string, ORSetItem<T>>();

    for (const item of [...(a.addSet || []), ...(b.addSet || [])]) {
      addMap.set(item.tag, item);
    }

    for (const item of [...(a.removeSet || []), ...(b.removeSet || [])]) {
      removeMap.set(item.tag, item);
    }

    return {
      addSet: Array.from(addMap.values()),
      removeSet: Array.from(removeMap.values()),
    };
  }

  /**
   * Serializes to JSON.
   */
  toJSON(): ORSetState<T> {
    return this.getState();
  }

  /**
   * Deserializes state into an ORSet instance.
   */
  static fromJSON<T = string>(json: ORSetState<T> | string, replicaId: string): ORSet<T> {
    const parsed: ORSetState<T> = typeof json === 'string' ? JSON.parse(json) : json;
    return new ORSet<T>(replicaId, parsed);
  }
}

