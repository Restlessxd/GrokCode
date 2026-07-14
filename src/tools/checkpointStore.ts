import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

export interface FileSnapshot {
  abs: string;
  rel: string;
  /** Content before agent edit; null if file did not exist (created by agent). */
  previousContent: string | null;
  existed: boolean;
}

export interface Checkpoint {
  id: string;
  createdAt: number;
  label: string;
  files: FileSnapshot[];
  /**
   * UI turn index of the user prompt that triggered this agent turn.
   * Used by conversation rewind to restore *all* file edits after that point.
   */
  afterUserTurnIndex?: number;
}

export interface UndoResult {
  ok: boolean;
  restored: string[];
  removed: string[];
  errors: string[];
  checkpointsUndone: number;
}

/**
 * Per-turn file snapshots for undo (Claude Code–style rewind of agent edits).
 * First write to a path in a turn wins as the restore baseline.
 */
export class CheckpointStore {
  private stack: Checkpoint[] = [];
  private building: Checkpoint | null = null;
  private seq = 0;

  beginTurn(
    label = "agent",
    opts?: { afterUserTurnIndex?: number }
  ): void {
    this.building = {
      id: `cp-${++this.seq}-${Date.now()}`,
      createdAt: Date.now(),
      label,
      files: [],
      afterUserTurnIndex:
        typeof opts?.afterUserTurnIndex === "number"
          ? opts.afterUserTurnIndex
          : undefined,
    };
  }

  /**
   * Record pre-edit state once per path in the current turn.
   */
  recordBeforeWrite(
    abs: string,
    rel: string,
    previousContent: string | null
  ): void {
    if (!this.building) {
      this.beginTurn("agent");
    }
    const cp = this.building!;
    if (cp.files.some((f) => f.abs === abs || f.rel === rel)) {
      return;
    }
    cp.files.push({
      abs,
      rel,
      previousContent,
      existed: previousContent !== null,
    });
  }

  /** Finalize turn checkpoint if any files were touched. */
  commitTurn(): Checkpoint | null {
    if (!this.building) {
      return null;
    }
    const cp = this.building;
    this.building = null;
    if (!cp.files.length) {
      return null;
    }
    this.stack.push(cp);
    // Keep more history for conversation rewind (Claude Code–style)
    if (this.stack.length > 80) {
      this.stack = this.stack.slice(-80);
    }
    return cp;
  }

  /** Drop in-progress turn without stacking (e.g. abort with no writes). */
  abandonTurn(): void {
    this.building = null;
  }

  canUndo(): boolean {
    return this.stack.length > 0;
  }

  peek(): Checkpoint | undefined {
    return this.stack[this.stack.length - 1];
  }

  /**
   * Restore files from the last checkpoint (LIFO).
   */
  undoLast(): UndoResult {
    const cp = this.stack.pop();
    if (!cp) {
      return {
        ok: false,
        restored: [],
        removed: [],
        errors: ["Nothing to undo"],
        checkpointsUndone: 0,
      };
    }
    const one = this.applyCheckpoint(cp);
    return { ...one, checkpointsUndone: 1 };
  }

  /**
   * Undo checkpoints with afterUserTurnIndex **strictly greater** than
   * `userTurnIndex` (keep that user turn's agent edits; drop later ones).
   * Used for "rewind code to this assistant message".
   */
  undoAfterUserTurn(userTurnIndex: number): UndoResult {
    const restored: string[] = [];
    const removed: string[] = [];
    const errors: string[] = [];
    let checkpointsUndone = 0;

    while (this.stack.length) {
      const top = this.stack[this.stack.length - 1];
      if (!top) {
        break;
      }
      const idx = top.afterUserTurnIndex;
      if (typeof idx !== "number" || idx <= userTurnIndex) {
        break;
      }
      this.stack.pop();
      const r = this.applyCheckpoint(top);
      restored.push(...r.restored);
      removed.push(...r.removed);
      errors.push(...r.errors);
      checkpointsUndone += 1;
    }
    this.building = null;
    return {
      ok: errors.length === 0,
      restored: uniquePaths(restored),
      removed: uniquePaths(removed),
      errors,
      checkpointsUndone,
    };
  }

  /**
   * Undo every checkpoint belonging to user turns at/after `userTurnIndex`
   * (full restore of agent file edits from that prompt onward).
   * Falls back to undoing `fallbackCount` LIFO entries when indices are missing.
   */
  undoFromUserTurn(
    userTurnIndex: number,
    fallbackCount?: number
  ): UndoResult {
    const restored: string[] = [];
    const removed: string[] = [];
    const errors: string[] = [];
    let checkpointsUndone = 0;

    const hasIndexed = this.stack.some(
      (c) => typeof c.afterUserTurnIndex === "number"
    );

    if (hasIndexed) {
      // Pop from top while checkpoint is for this user turn or later
      while (this.stack.length) {
        const top = this.stack[this.stack.length - 1];
        if (!top) {
          break;
        }
        const idx = top.afterUserTurnIndex;
        if (typeof idx !== "number" || idx < userTurnIndex) {
          break;
        }
        this.stack.pop();
        const r = this.applyCheckpoint(top);
        restored.push(...r.restored);
        removed.push(...r.removed);
        errors.push(...r.errors);
        checkpointsUndone += 1;
      }
    } else if (typeof fallbackCount === "number" && fallbackCount > 0) {
      for (let i = 0; i < fallbackCount; i++) {
        if (!this.stack.length) {
          break;
        }
        const r = this.undoLast();
        restored.push(...r.restored);
        removed.push(...r.removed);
        errors.push(...r.errors);
        checkpointsUndone += r.checkpointsUndone;
      }
    }

    // Drop abandoned in-progress turn so it cannot commit later
    this.building = null;

    return {
      ok: errors.length === 0,
      restored: uniquePaths(restored),
      removed: uniquePaths(removed),
      errors,
      checkpointsUndone,
    };
  }

  /** Undo the entire stack (rewind to empty conversation). */
  undoAll(): UndoResult {
    const restored: string[] = [];
    const removed: string[] = [];
    const errors: string[] = [];
    let checkpointsUndone = 0;
    while (this.stack.length) {
      const r = this.undoLast();
      restored.push(...r.restored);
      removed.push(...r.removed);
      errors.push(...r.errors);
      checkpointsUndone += r.checkpointsUndone;
    }
    this.building = null;
    return {
      ok: errors.length === 0,
      restored: uniquePaths(restored),
      removed: uniquePaths(removed),
      errors,
      checkpointsUndone,
    };
  }

  private applyCheckpoint(cp: Checkpoint): Omit<UndoResult, "checkpointsUndone"> {
    const restored: string[] = [];
    const removed: string[] = [];
    const errors: string[] = [];

    // Reverse order — first baseline per path is the restore target
    for (const f of [...cp.files].reverse()) {
      try {
        if (!f.existed || f.previousContent === null) {
          if (fs.existsSync(f.abs)) {
            fs.unlinkSync(f.abs);
            removed.push(f.rel);
            try {
              const dir = path.dirname(f.abs);
              if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
                fs.rmdirSync(dir);
              }
            } catch {
              // ignore
            }
          }
        } else {
          fs.mkdirSync(path.dirname(f.abs), { recursive: true });
          fs.writeFileSync(f.abs, f.previousContent, "utf8");
          restored.push(f.rel);
        }
        void vscode.workspace.openTextDocument(vscode.Uri.file(f.abs)).then(
          (doc) => {
            if (f.previousContent === null && !fs.existsSync(f.abs)) {
              return;
            }
            void vscode.window.showTextDocument(doc, {
              preview: true,
              preserveFocus: true,
            });
          },
          () => undefined
        );
      } catch (e) {
        errors.push(
          `${f.rel}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    return {
      ok: errors.length === 0,
      restored,
      removed,
      errors,
    };
  }

  clear(): void {
    this.stack = [];
    this.building = null;
  }

  /** Short path list for system prompt (no file bodies). */
  summaryForPrompt(): string {
    const last = this.peek();
    if (!last || !last.files.length) {
      return "";
    }
    const list = last.files.map((f) => f.rel).slice(0, 24);
    const more =
      last.files.length > list.length
        ? ` (+${last.files.length - list.length} more)`
        : "";
    return `Last turn touched ${list.length} file(s)${more}: ${list.join(", ")}. Re-read with read_file before further edits if needed. User may Undo last agent edits.`;
  }

  stackSize(): number {
    return this.stack.length;
  }

  /** Serialize stack for session runtime persistence (reload resume). */
  toJSON(): { seq: number; stack: Checkpoint[] } {
    const stack = this.stack.map((cp) => ({
      ...cp,
      files: cp.files.map((f) => ({ ...f })),
    }));
    // Include in-progress turn so mid-run reload still undoes those edits
    if (this.building && this.building.files.length) {
      stack.push({
        ...this.building,
        files: this.building.files.map((f) => ({ ...f })),
      });
    }
    return {
      seq: this.seq,
      stack: stack.slice(-80),
    };
  }

  /** Restore stack after reload (does not apply file contents). */
  loadFromJSON(data?: { seq?: number; stack?: Checkpoint[] } | null): void {
    this.building = null;
    if (!data || !Array.isArray(data.stack)) {
      this.stack = [];
      this.seq = 0;
      return;
    }
    this.seq = Number.isFinite(data.seq) ? Math.max(0, Number(data.seq)) : 0;
    this.stack = data.stack
      .filter((c) => c && typeof c === "object" && Array.isArray(c.files))
      .map((c) => ({
        id: String(c.id || `cp-restored-${Date.now()}`),
        createdAt: Number(c.createdAt) || Date.now(),
        label: String(c.label || "agent"),
        afterUserTurnIndex:
          typeof c.afterUserTurnIndex === "number"
            ? c.afterUserTurnIndex
            : undefined,
        files: (c.files || [])
          .filter((f) => f && typeof f.abs === "string")
          .map((f) => ({
            abs: String(f.abs),
            rel: String(f.rel || f.abs),
            previousContent:
              f.previousContent === null || typeof f.previousContent === "string"
                ? f.previousContent
                : null,
            existed: Boolean(f.existed),
          })),
      }))
      .filter((c) => c.files.length > 0)
      .slice(-80);
  }
}

function uniquePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of paths) {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}
