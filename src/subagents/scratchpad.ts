/**
 * Shared scratchpad for parent + subagents in a session.
 * File-backed under the session dir so all nested loops see the same notes
 * without peer-to-peer messaging (Teams-lite coordination).
 */

import * as fs from "fs";
import * as path from "path";
import { ensureGrokcodeHome, sessionDir } from "../config/paths";

const MAX_CHARS = 48_000;

function padPath(sessionId: string): string {
  ensureGrokcodeHome();
  const dir = sessionDir(sessionId);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "subagent-scratchpad.md");
}

export function readScratchpad(sessionId?: string): string {
  if (!sessionId) {
    return "";
  }
  try {
    const p = padPath(sessionId);
    if (!fs.existsSync(p)) {
      return "";
    }
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}

export function writeScratchpad(sessionId: string, content: string): string {
  const p = padPath(sessionId);
  const body = String(content ?? "").slice(0, MAX_CHARS);
  fs.writeFileSync(p, body, "utf8");
  return p;
}

export function appendScratchpad(
  sessionId: string,
  content: string,
  opts?: { author?: string }
): string {
  const prev = readScratchpad(sessionId);
  const author = (opts?.author || "agent").trim() || "agent";
  const ts = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const chunk = String(content ?? "").trim();
  if (!chunk) {
    return padPath(sessionId);
  }
  const block = `\n\n---\n### ${author} · ${ts}\n\n${chunk}\n`;
  const next = (prev + block).slice(-MAX_CHARS);
  return writeScratchpad(sessionId, next);
}

export function clearScratchpad(sessionId: string): void {
  try {
    const p = padPath(sessionId);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  } catch {
    /* ignore */
  }
}

export function scratchpadPath(sessionId: string): string {
  return padPath(sessionId);
}
