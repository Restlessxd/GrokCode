/**
 * Per-session runtime snapshot on disk so reload restores:
 * - plan mode
 * - agent run interrupted flag
 * - checkpoint stack (file rewind after reload)
 *
 * Path: ~/.grok/grokcode/sessions/<id>/runtime.json
 */

import * as fs from "fs";
import * as path from "path";
import { ensureGrokcodeHome, sessionDir } from "../config/paths";
import type { Checkpoint } from "../tools/checkpointStore";

export interface SessionRuntimeSnapshot {
  version: 1;
  sessionId: string;
  updatedAt: number;
  /** Plan mode was active */
  planMode: boolean;
  /**
   * True while a main-agent turn is in flight.
   * On reload we clear this and mark the chat as interrupted.
   */
  agentRunning: boolean;
  /** Optional short label for the interrupted run */
  runLabel?: string;
  /** Checkpoint stack for undo / rewind */
  checkpoints?: {
    seq: number;
    stack: Checkpoint[];
  };
}

function runtimePath(sessionId: string): string {
  ensureGrokcodeHome();
  const dir = sessionDir(sessionId);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "runtime.json");
}

export function loadSessionRuntime(
  sessionId: string
): SessionRuntimeSnapshot | undefined {
  if (!sessionId) {
    return undefined;
  }
  try {
    const p = runtimePath(sessionId);
    if (!fs.existsSync(p)) {
      return undefined;
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<SessionRuntimeSnapshot>;
    if (!raw || raw.version !== 1) {
      return undefined;
    }
    return {
      version: 1,
      sessionId: String(raw.sessionId || sessionId),
      updatedAt: Number(raw.updatedAt) || 0,
      planMode: Boolean(raw.planMode),
      agentRunning: Boolean(raw.agentRunning),
      runLabel:
        typeof raw.runLabel === "string" ? raw.runLabel : undefined,
      checkpoints:
        raw.checkpoints &&
        typeof raw.checkpoints === "object" &&
        Array.isArray(raw.checkpoints.stack)
          ? {
              seq: Number(raw.checkpoints.seq) || 0,
              stack: raw.checkpoints.stack as Checkpoint[],
            }
          : undefined,
    };
  } catch {
    return undefined;
  }
}

export function saveSessionRuntime(
  snapshot: SessionRuntimeSnapshot
): string {
  const p = runtimePath(snapshot.sessionId);
  const body: SessionRuntimeSnapshot = {
    version: 1,
    sessionId: snapshot.sessionId,
    updatedAt: Date.now(),
    planMode: Boolean(snapshot.planMode),
    agentRunning: Boolean(snapshot.agentRunning),
    runLabel: snapshot.runLabel,
    checkpoints: snapshot.checkpoints
      ? {
          seq: snapshot.checkpoints.seq,
          stack: snapshot.checkpoints.stack,
        }
      : undefined,
  };
  fs.writeFileSync(p, JSON.stringify(body, null, 2), "utf8");
  return p;
}

export function clearSessionRuntime(sessionId: string): void {
  try {
    const p = runtimePath(sessionId);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  } catch {
    /* ignore */
  }
}

export function patchSessionRuntime(
  sessionId: string,
  patch: Partial<
    Omit<SessionRuntimeSnapshot, "version" | "sessionId" | "updatedAt">
  >
): SessionRuntimeSnapshot {
  const prev = loadSessionRuntime(sessionId);
  const next: SessionRuntimeSnapshot = {
    version: 1,
    sessionId,
    updatedAt: Date.now(),
    planMode: patch.planMode ?? prev?.planMode ?? false,
    agentRunning: patch.agentRunning ?? prev?.agentRunning ?? false,
    runLabel:
      patch.runLabel !== undefined ? patch.runLabel : prev?.runLabel,
    checkpoints:
      patch.checkpoints !== undefined
        ? patch.checkpoints
        : prev?.checkpoints,
  };
  saveSessionRuntime(next);
  return next;
}
