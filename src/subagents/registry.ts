/**
 * In-memory registry of subagents for the current extension host lifetime.
 * Parent session can list / poll / resume / cancel children.
 */

import type { SubagentRecord, SubagentRunResult, SubagentStatus } from "./types";

function uuid(): string {
  return (
    "sa-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9)
  );
}

class SubagentRegistry {
  private records = new Map<string, SubagentRecord>();
  private runners = new Map<string, Promise<SubagentRunResult>>();
  /** Per-agent abort — cancel one without killing the parent */
  private aborts = new Map<string, AbortController>();
  private listeners = new Set<(r: SubagentRecord) => void>();

  create(
    partial: Omit<SubagentRecord, "id" | "createdAt" | "status"> & {
      status?: SubagentStatus;
    }
  ): SubagentRecord {
    const rec: SubagentRecord = {
      id: uuid(),
      createdAt: Date.now(),
      status: partial.status || "queued",
      ...partial,
    };
    this.records.set(rec.id, rec);
    this.emit(rec);
    return rec;
  }

  update(id: string, patch: Partial<SubagentRecord>): SubagentRecord | undefined {
    const cur = this.records.get(id);
    if (!cur) {
      return undefined;
    }
    const next = { ...cur, ...patch };
    this.records.set(id, next);
    this.emit(next);
    return next;
  }

  get(id: string): SubagentRecord | undefined {
    return this.records.get(id);
  }

  list(parentSessionId?: string): SubagentRecord[] {
    let all = [...this.records.values()];
    if (parentSessionId) {
      all = all.filter((r) => r.parentSessionId === parentSessionId);
    }
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Actively executing (not merely queued).
   * When parentSessionId is omitted, counts process-wide (for concurrency caps).
   */
  countRunning(parentSessionId?: string): number {
    if (parentSessionId === undefined) {
      // Explicit global count — do not use list(undefined) semantics alone;
      // every record with status running.
      let n = 0;
      for (const r of this.records.values()) {
        if (r.status === "running") {
          n += 1;
        }
      }
      return n;
    }
    return this.list(parentSessionId).filter((r) => r.status === "running")
      .length;
  }

  countActive(parentSessionId?: string): number {
    return this.list(parentSessionId).filter(
      (r) => r.status === "running" || r.status === "queued"
    ).length;
  }

  /** Attach / replace AbortController for a subagent. */
  setAbort(id: string, ac: AbortController): void {
    this.aborts.set(id, ac);
  }

  getAbort(id: string): AbortController | undefined {
    return this.aborts.get(id);
  }

  /**
   * Cancel a running/queued subagent. Returns false if not found or already done.
   */
  cancel(id: string): boolean {
    const rec = this.records.get(id);
    if (!rec) {
      return false;
    }
    if (rec.status !== "running" && rec.status !== "queued") {
      return false;
    }
    const ac = this.aborts.get(id);
    if (ac && !ac.signal.aborted) {
      ac.abort();
    }
    this.update(id, {
      status: "cancelled",
      finishedAt: Date.now(),
      error: rec.error || "cancelled",
      resultSummary: rec.resultSummary || "Cancelled",
    });
    return true;
  }

  /** Cancel all running/queued for a parent session (or all). */
  cancelAll(parentSessionId?: string): number {
    let n = 0;
    for (const r of this.list(parentSessionId)) {
      if (r.status === "running" || r.status === "queued") {
        if (this.cancel(r.id)) {
          n += 1;
        }
      }
    }
    return n;
  }

  setRunner(id: string, p: Promise<SubagentRunResult>): void {
    this.runners.set(id, p);
    void p.finally(() => {
      this.runners.delete(id);
      this.aborts.delete(id);
    });
  }

  getRunner(id: string): Promise<SubagentRunResult> | undefined {
    return this.runners.get(id);
  }

  onChange(fn: (r: SubagentRecord) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(r: SubagentRecord): void {
    for (const fn of this.listeners) {
      try {
        fn(r);
      } catch {
        /* ignore */
      }
    }
  }

  /** Prune old completed records (keep last N) */
  prune(max = 40): void {
    const done = this.list().filter(
      (r) =>
        r.status === "completed" ||
        r.status === "failed" ||
        r.status === "cancelled"
    );
    if (done.length <= max) {
      return;
    }
    const drop = done.slice(max);
    for (const r of drop) {
      this.records.delete(r.id);
      this.aborts.delete(r.id);
    }
  }
}

let singleton: SubagentRegistry | undefined;

export function getSubagentRegistry(): SubagentRegistry {
  if (!singleton) {
    singleton = new SubagentRegistry();
  }
  return singleton;
}
