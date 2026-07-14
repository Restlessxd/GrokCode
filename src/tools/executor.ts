import * as fs from "fs";
import * as path from "path";
import { spawn } from "child_process";
import * as vscode from "vscode";
import {
  closeNativeDiff,
  languageIdFromPath,
  openNativeDiff,
} from "../editor/diffViewer";

function langOf(filePath: string): string | undefined {
  return languageIdFromPath(filePath);
}

function countDiffStats(lines: string[]): { adds: number; dels: number } {
  let adds = 0;
  let dels = 0;
  for (const ln of lines) {
    if (ln.startsWith("+ ") || ln === "+") {
      adds += 1;
    } else if (ln.startsWith("- ") || ln === "-") {
      dels += 1;
    }
  }
  return { adds, dels };
}
import { isAllowlisted, isShellAllowlisted } from "../config/permissionMode";
import { loadPermissions } from "../config/permissionsStore";
import { runPostEditHooks } from "../hooks/hooksRunner";
import {
  readPlanFile,
  writePlanFile,
  type PlanReviewResult,
} from "../plan/planMode";
import type { ConfirmFn } from "./confirm";
import {
  gitCommitTool,
  gitDiffTool,
  gitLogTool,
  gitStatusTool,
} from "./gitTools";
import { resolveWorkspacePath, truncate } from "./pathSafety";
import { findBlockedTerminalCommand } from "./terminalSafety";
import type { ToolDiffHunk, ToolExecResult } from "./types";
import { webFetchTool, webSearchTool } from "./webTools";

export interface ExecutorOptions {
  allowRead: boolean;
  allowWrite: boolean;
  allowTerminal: boolean;
  confirmWrite: boolean;
  confirmTerminal: boolean;
  /** Extra tool names that skip confirm (merged with permissions.allowedTools). */
  allowedTools?: string[];
  /** Shell patterns that skip confirm (merged with permissions.allowedShell). */
  allowedShell?: string[];
  /** In-GUI confirm (Claude Code style). Falls back to VS Code modal if omitted. */
  confirm?: ConfirmFn;
  /**
   * Called before a successful write/str_replace with the pre-edit contents
   * (null if file did not exist). Used for undo checkpoints.
   */
  onBeforeWrite?: (info: {
    abs: string;
    rel: string;
    previousContent: string | null;
  }) => void;
  /** Plan mode: block project mutations; allow update_plan / exit_plan_mode. */
  planMode?: boolean;
  sessionId?: string;
  /** Present plan for user approval (Approve / revise / quit). */
  onExitPlanMode?: (info: {
    plan: string;
    summary?: string;
    planPath: string;
  }) => Promise<PlanReviewResult>;
  /** Called when plan mode should turn off after approve/quit. */
  onPlanModeChange?: (active: boolean) => void;
  /** Ask the user a question (blocks until answer). */
  onAskUser?: (req: {
    question: string;
    options?: Array<{ id: string; label: string }>;
    allowFreeText?: boolean;
  }) => Promise<{
    selectedIds?: string[];
    freeText?: string;
    cancelled?: boolean;
  }>;
  /** Host context for spawn_subagent (parent only). */
  subagentHost?: import("../subagents/runner").SubagentHostContext;
  /** Current agent depth (0 = main). Subagents cannot spawn. */
  agentDepth?: number;
}

function toolAllowlist(opts: ExecutorOptions): string[] {
  const p = loadPermissions();
  return [...(p.allowedTools || []), ...(opts.allowedTools || [])];
}

function shellAllowlist(opts: ExecutorOptions): string[] {
  const p = loadPermissions();
  return [...(p.allowedShell || []), ...(opts.allowedShell || [])];
}

async function askConfirm(
  opts: ExecutorOptions,
  req: Parameters<ConfirmFn>[0]
): Promise<boolean> {
  if (opts.confirm) {
    return opts.confirm(req);
  }
  const pick = await vscode.window.showWarningMessage(
    `${req.title}: ${req.target}`,
    { modal: true, detail: req.detail },
    "Allow",
    "Deny"
  );
  return pick === "Allow";
}

/** Whether writes need interactive confirm (mode + allowlist). */
function needsWriteConfirm(opts: ExecutorOptions, toolName: string): boolean {
  if (!opts.confirmWrite) {
    return false;
  }
  if (isAllowlisted(toolName, toolAllowlist(opts))) {
    return false;
  }
  // Also re-check disk (mode may have changed mid-session)
  const p = loadPermissions();
  if (!p.confirmWrite && p.permissionMode !== "manual" && p.permissionMode !== "plan") {
    // acceptEdits/bypass already set confirmWrite false on opts usually
  }
  return true;
}

function needsTerminalConfirm(
  opts: ExecutorOptions,
  command: string
): boolean {
  if (!opts.confirmTerminal) {
    return false;
  }
  if (isShellAllowlisted(command, shellAllowlist(opts))) {
    return false;
  }
  if (isAllowlisted("run_terminal", toolAllowlist(opts))) {
    return false;
  }
  return true;
}

function ok(content: string, summary: string): ToolExecResult {
  return { ok: true, content: truncate(content), summary };
}

function fail(message: string): ToolExecResult {
  return { ok: false, content: `Error: ${message}`, summary: message };
}

/** Build a focused unified-style hunk with a bit of context (Claude Code look). */
function buildReplaceHunk(
  fileText: string,
  oldStr: string,
  newStr: string,
  context = 3
): { lines: string[]; startLine: number } {
  const normalized = fileText.replace(/\r\n/g, "\n");
  const idx = normalized.indexOf(oldStr);
  if (idx < 0) {
    const del = oldStr.replace(/\r\n/g, "\n").split("\n");
    const add = newStr.replace(/\r\n/g, "\n").split("\n");
    return {
      startLine: 1,
      lines: [
        ...del.map((l) => `- ${l}`),
        ...add.map((l) => `+ ${l}`),
      ],
    };
  }
  const before = normalized.slice(0, idx);
  const startLine = before.split("\n").length;
  const oldLines = oldStr.replace(/\r\n/g, "\n").split("\n");
  const newLines = newStr.replace(/\r\n/g, "\n").split("\n");
  const allLines = normalized.split("\n");
  const endLine = startLine + oldLines.length - 1;
  const ctxStart = Math.max(0, startLine - 1 - context);
  const ctxEnd = Math.min(allLines.length, endLine + context);
  const lines: string[] = [];
  for (let i = ctxStart; i < startLine - 1; i++) {
    lines.push(`  ${allLines[i]}`);
  }
  for (const l of oldLines) {
    lines.push(`- ${l}`);
  }
  for (const l of newLines) {
    lines.push(`+ ${l}`);
  }
  for (let i = endLine; i < ctxEnd; i++) {
    lines.push(`  ${allLines[i]}`);
  }
  return { lines, startLine: ctxStart + 1 };
}

function buildWriteHunk(
  oldText: string | null,
  newText: string
): { lines: string[]; startLine: number } {
  if (!oldText) {
    return {
      startLine: 1,
      lines: newText
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((l) => `+ ${l}`),
    };
  }
  // Full-file style: show simple line walk (capped)
  const a = oldText.replace(/\r\n/g, "\n").split("\n");
  const b = newText.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];
  const max = 120;
  let i = 0;
  let j = 0;
  while ((i < a.length || j < b.length) && lines.length < max) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push(`  ${a[i]}`);
      i += 1;
      j += 1;
      continue;
    }
    if (i < a.length && j < b.length) {
      lines.push(`- ${a[i]}`);
      lines.push(`+ ${b[j]}`);
      i += 1;
      j += 1;
    } else if (i < a.length) {
      lines.push(`- ${a[i]}`);
      i += 1;
    } else {
      lines.push(`+ ${b[j]}`);
      j += 1;
    }
  }
  if (i < a.length || j < b.length) {
    lines.push("  …");
  }
  return { lines, startLine: 1 };
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}") as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return v as Record<string, unknown>;
    }
    return {};
  } catch {
    throw new Error(`Invalid tool arguments JSON: ${raw.slice(0, 200)}`);
  }
}

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === "string" ? v : v === undefined || v === null ? "" : String(v);
}

function num(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  if (typeof v === "number" && Number.isFinite(v)) {
    return v;
  }
  if (typeof v === "string" && v.trim() && !Number.isNaN(Number(v))) {
    return Number(v);
  }
  return undefined;
}

function bool(args: Record<string, unknown>, key: string): boolean {
  return Boolean(args[key]);
}

async function readFileTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.allowRead) {
    return fail("Read is disabled in permissions");
  }
  const p = str(args, "path");
  if (!p) {
    return fail("path is required");
  }
  const { abs, rel } = resolveWorkspacePath(p);
  if (!fs.existsSync(abs)) {
    return fail(`File not found: ${rel}`);
  }
  const stat = fs.statSync(abs);
  if (!stat.isFile()) {
    return fail(`Not a file: ${rel}`);
  }
  if (stat.size > 2_000_000) {
    return fail(`File too large (${stat.size} bytes): ${rel}`);
  }
  let text = fs.readFileSync(abs, "utf8");
  const offset = num(args, "offset");
  const limit = num(args, "limit");
  const language = langOf(rel);
  if (offset !== undefined || limit !== undefined) {
    const lines = text.split(/\r?\n/);
    const start = Math.max(0, (offset ?? 1) - 1);
    const end =
      limit !== undefined ? start + Math.max(0, limit) : lines.length;
    const slice = lines.slice(start, end);
    const body = slice.join("\n");
    const numbered = slice
      .map((line, i) => `${start + i + 1}|${line}`)
      .join("\n");
    return {
      ok: true,
      content: numbered,
      summary: `Read ${rel} L${start + 1}–${start + slice.length}`,
      preview: {
        kind: "code",
        path: rel,
        language,
        content: body,
        startLine: start + 1,
      },
    };
  }
  const numbered = text
    .split(/\r?\n/)
    .map((line, i) => `${i + 1}|${line}`)
    .join("\n");
  // Cap UI preview for huge files
  const previewBody =
    text.length > 40_000 ? text.slice(0, 40_000) + "\n…" : text;
  return {
    ok: true,
    content: numbered,
    summary: `Read ${rel} (${stat.size} bytes)`,
    preview: {
      kind: "code",
      path: rel,
      language,
      content: previewBody,
      startLine: 1,
    },
  };
}

async function writeFileTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (opts.planMode) {
    return fail(
      "Plan mode is active — cannot write project files. Use update_plan for the session plan, then exit_plan_mode."
    );
  }
  if (!opts.allowWrite) {
    return fail("File writes are disabled in permissions");
  }
  const p = str(args, "path");
  const content = str(args, "content");
  if (!p) {
    return fail("path is required");
  }
  const { abs, rel } = resolveWorkspacePath(p);
  const prev =
    fs.existsSync(abs) && fs.statSync(abs).isFile()
      ? fs.readFileSync(abs, "utf8")
      : null;

  // Native VS Code diff only when user must confirm — skip for auto-edit/bypass.
  const needsConfirm = needsWriteConfirm(opts, "write_file");
  let diffOpened = false;
  if (needsConfirm) {
    try {
      await openNativeDiff({
        relPath: rel,
        absPath: prev !== null ? abs : undefined,
        original: prev ?? "",
        proposed: content,
        languageId: languageIdFromPath(rel),
      });
      diffOpened = true;
    } catch (e) {
      console.error("[GrokCode] openNativeDiff failed:", e);
    }

    const allowed = await askConfirm(opts, {
      kind: "write",
      tool: "write_file",
      title: "Write file",
      target: rel,
      offerAlways: true,
      alwaysPattern: "write_file",
      alwaysList: "tools",
      detail:
        (prev === null
          ? `New file · ${content.split(/\r?\n/).length} lines`
          : `Overwrite · ${content.split(/\r?\n/).length} lines`) +
        (diffOpened
          ? `\n\nA VS Code diff tab opened beside the editor (Original | Proposed).\nReview it, then Allow or Reject here.`
          : `\n\n(Could not open native diff — review details below.)`),
    });
    if (!allowed) {
      if (diffOpened) {
        await closeNativeDiff(rel);
      }
      return fail("User denied write_file");
    }
  }

  opts.onBeforeWrite?.({ abs, rel, previousContent: prev });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  try {
    void vscode.workspace.openTextDocument(vscode.Uri.file(abs));
  } catch {
    // ignore
  }
  if (diffOpened) {
    await closeNativeDiff(rel);
  }
  void runPostEditHooks(rel, "write", opts.sessionId);

  const hunk = buildWriteHunk(prev, content);
  const stats = countDiffStats(hunk.lines);
  const language = langOf(rel);
  const diff: ToolDiffHunk = {
    path: rel,
    lines: hunk.lines,
    startLine: hunk.startLine,
    language,
    adds: stats.adds,
    dels: stats.dels,
  };
  return {
    ok: true,
    content: `Wrote ${content.length} chars to ${rel}`,
    summary: `Wrote ${rel}`,
    diff,
    preview: { kind: "diff", path: rel, language, diff },
  };
}

async function strReplaceTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (opts.planMode) {
    return fail(
      "Plan mode is active — cannot edit project files. Use update_plan, then exit_plan_mode."
    );
  }
  if (!opts.allowWrite) {
    return fail("File writes are disabled in permissions");
  }
  const p = str(args, "path");
  const oldStr = str(args, "old_string");
  const newStr = str(args, "new_string");
  if (!p || !oldStr) {
    return fail("path and old_string are required");
  }
  const { abs, rel } = resolveWorkspacePath(p);
  if (!fs.existsSync(abs)) {
    return fail(`File not found: ${rel}`);
  }
  const text = fs.readFileSync(abs, "utf8");
  const count = text.split(oldStr).length - 1;
  if (count === 0) {
    return fail(`old_string not found in ${rel}`);
  }
  if (count > 1) {
    return fail(
      `old_string found ${count} times in ${rel}; must be unique. Provide more context.`
    );
  }
  const next = text.replace(oldStr, newStr);
  const hunk = buildReplaceHunk(text, oldStr, newStr, 3);

  const needsConfirm = needsWriteConfirm(opts, "str_replace");
  let diffOpened = false;
  if (needsConfirm) {
    try {
      await openNativeDiff({
        relPath: rel,
        absPath: abs,
        original: text,
        proposed: next,
        languageId: languageIdFromPath(rel),
      });
      diffOpened = true;
    } catch (e) {
      console.error("[GrokCode] openNativeDiff failed:", e);
    }

    const delN = oldStr.split(/\r?\n/).length;
    const addN = newStr.split(/\r?\n/).length;
    const allowed = await askConfirm(opts, {
      kind: "edit",
      tool: "str_replace",
      title: "Edit file",
      target: rel,
      offerAlways: true,
      alwaysPattern: "str_replace",
      alwaysList: "tools",
      detail:
        `~${delN} removed / ~${addN} added · around L${hunk.startLine}` +
        (diffOpened
          ? `\n\nA VS Code diff tab opened beside the editor (Original | Proposed).\nReview it, then Allow or Reject here.`
          : `\n\n(Could not open native diff.)`),
    });
    if (!allowed) {
      if (diffOpened) {
        await closeNativeDiff(rel);
      }
      return fail("User denied str_replace");
    }
  }

  opts.onBeforeWrite?.({ abs, rel, previousContent: text });
  fs.writeFileSync(abs, next, "utf8");
  if (diffOpened) {
    await closeNativeDiff(rel);
  }
  void runPostEditHooks(rel, "edit", opts.sessionId);

  const stats = countDiffStats(hunk.lines);
  const language = langOf(rel);
  const diff: ToolDiffHunk = {
    path: rel,
    lines: hunk.lines,
    startLine: hunk.startLine,
    language,
    adds: stats.adds,
    dels: stats.dels,
  };
  return {
    ok: true,
    content: `Replaced 1 occurrence in ${rel}`,
    summary: `Edited ${rel}`,
    diff,
    preview: { kind: "diff", path: rel, language, diff },
  };
}

function parseCapMode(
  raw: string
): "read-only" | "read-write" | "execute" | "all" | undefined {
  const v = raw.trim();
  if (
    v === "read-only" ||
    v === "read-write" ||
    v === "execute" ||
    v === "all"
  ) {
    return v;
  }
  return undefined;
}

function parseIso(raw: string): "none" | "worktree" | undefined {
  const v = raw.trim();
  if (v === "none" || v === "worktree") {
    return v;
  }
  return undefined;
}

async function spawnSubagentTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if ((opts.agentDepth ?? 0) > 0) {
    return fail(
      "Cannot spawn nested subagents from a subagent. Return findings to the parent."
    );
  }
  if (!opts.subagentHost) {
    return fail("Subagent host not available");
  }
  const prompt = str(args, "prompt").trim();
  if (!prompt) {
    return fail("prompt is required");
  }
  try {
    const { spawnSubagent } = await import("../subagents/runner");
    const out = await spawnSubagent(
      {
        prompt,
        description: str(args, "description") || undefined,
        subagent_type: str(args, "subagent_type") || undefined,
        background: bool(args, "background"),
        capability_mode: parseCapMode(str(args, "capability_mode")),
        isolation: parseIso(str(args, "isolation")),
        resume_from: str(args, "resume_from") || undefined,
        persona: str(args, "persona") || undefined,
        model: str(args, "model") || undefined,
      },
      opts.subagentHost
    );
    return ok(
      out.summary +
        (out.result?.text && !out.background
          ? `\n\n### Full output\n${out.result.text.slice(0, 24_000)}`
          : ""),
      out.background
        ? `spawned ${out.id} (bg)`
        : `subagent ${out.id} ${out.status}`
    );
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function spawnSubagentsTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if ((opts.agentDepth ?? 0) > 0) {
    return fail(
      "Cannot spawn nested subagents from a subagent. Return findings to the parent."
    );
  }
  if (!opts.subagentHost) {
    return fail("Subagent host not available");
  }
  const raw = args.tasks;
  if (!Array.isArray(raw) || !raw.length) {
    return fail("tasks array is required (1–8 items)");
  }
  const tasks: import("../subagents/types").SpawnBatchItem[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const o = item as Record<string, unknown>;
    const prompt = String(o.prompt || "").trim();
    if (!prompt) {
      continue;
    }
    tasks.push({
      prompt,
      description: o.description ? String(o.description) : undefined,
      subagent_type: o.subagent_type ? String(o.subagent_type) : undefined,
      capability_mode: parseCapMode(String(o.capability_mode || "")),
      isolation: parseIso(String(o.isolation || "")),
      persona: o.persona ? String(o.persona) : undefined,
      model: o.model ? String(o.model) : undefined,
    });
  }
  if (!tasks.length) {
    return fail("No valid tasks (each needs prompt)");
  }
  try {
    const { spawnSubagentsBatch } = await import("../subagents/runner");
    const out = await spawnSubagentsBatch(tasks, opts.subagentHost);
    return ok(
      out.summary + `\n\nids: ${JSON.stringify(out.ids)}`,
      `spawned ${out.ids.length} bg`
    );
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function getSubagentOutputTool(
  args: Record<string, unknown>,
  _opts: ExecutorOptions
): Promise<ToolExecResult> {
  const id = str(args, "subagent_id").trim();
  if (!id) {
    return fail("subagent_id is required");
  }
  let wait = num(args, "wait_ms") ?? 0;
  wait = Math.max(0, Math.min(120_000, wait));
  try {
    const { getSubagentOutput } = await import("../subagents/runner");
    const text = await getSubagentOutput(id, wait);
    return ok(text, `subagent ${id}`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function waitSubagentsTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if ((opts.agentDepth ?? 0) > 0) {
    return fail("wait_subagents is only available on the parent agent");
  }
  let wait = num(args, "wait_ms") ?? 60_000;
  wait = Math.max(0, Math.min(180_000, wait));
  const rawIds = args.subagent_ids;
  const ids = Array.isArray(rawIds)
    ? rawIds.map((x) => String(x).trim()).filter(Boolean)
    : undefined;
  try {
    const { waitSubagents } = await import("../subagents/runner");
    const text = await waitSubagents({
      ids,
      parentSessionId: opts.sessionId,
      waitMs: wait,
    });
    return ok(text, ids?.length ? `wait ${ids.length}` : "wait all");
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function cancelSubagentTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if ((opts.agentDepth ?? 0) > 0) {
    return fail("cancel_subagent is only available on the parent agent");
  }
  const id = str(args, "subagent_id").trim();
  if (!id) {
    return fail("subagent_id is required");
  }
  try {
    const { cancelSubagent } = await import("../subagents/runner");
    const text = cancelSubagent(id);
    return ok(text, `cancel ${id}`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function listSubagentsTool(
  _args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  try {
    const { listSubagentsText } = await import("../subagents/runner");
    const text = listSubagentsText(opts.sessionId);
    return ok(text, "list subagents");
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function subagentScratchpadTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  const sessionId = opts.sessionId;
  if (!sessionId) {
    return fail("No session id for scratchpad");
  }
  const action = (str(args, "action") || "read").toLowerCase().trim();
  try {
    const pad = await import("../subagents/scratchpad");
    if (action === "read" || action === "get") {
      const body = pad.readScratchpad(sessionId);
      return ok(
        body
          ? `## Scratchpad\n\n${body}`
          : "Scratchpad is empty. Use action=append or write to add notes.",
        "scratchpad read"
      );
    }
    if (action === "clear" || action === "reset") {
      pad.clearScratchpad(sessionId);
      return ok("Scratchpad cleared.", "scratchpad clear");
    }
    const content = str(args, "content");
    if (!content.trim()) {
      return fail("content is required for write/append");
    }
    if (action === "write" || action === "set") {
      const p = pad.writeScratchpad(sessionId, content);
      return ok(`Scratchpad written (${content.length} chars).\nPath: ${p}`, "scratchpad write");
    }
    if (action === "append" || action === "add") {
      const author =
        str(args, "author").trim() ||
        ((opts.agentDepth ?? 0) > 0 ? "subagent" : "parent");
      const p = pad.appendScratchpad(sessionId, content, { author });
      return ok(`Appended to scratchpad.\nPath: ${p}`, "scratchpad append");
    }
    return fail(`Unknown action: ${action}. Use read | write | append | clear.`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function askUserQuestionTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  const question = str(args, "question").trim();
  if (!question) {
    return fail("question is required");
  }
  const rawOpts = args.options;
  const options: Array<{ id: string; label: string }> = [];
  if (Array.isArray(rawOpts)) {
    for (const o of rawOpts) {
      if (o && typeof o === "object") {
        const id = String((o as { id?: string }).id || "").trim();
        const label = String((o as { label?: string }).label || "").trim();
        if (id && label) {
          options.push({ id, label });
        }
      }
    }
  }
  const allowFreeText = args.allow_free_text !== false;

  if (!opts.onAskUser) {
    // Fallback VS Code QuickPick
    if (options.length) {
      const pick = await vscode.window.showQuickPick(
        [
          ...options.map((o) => ({ label: o.label, description: o.id, id: o.id })),
          ...(allowFreeText
            ? [{ label: "Other…", description: "free text", id: "__other__" }]
            : []),
        ],
        { title: question, ignoreFocusOut: true }
      );
      if (!pick) {
        return fail("User cancelled ask_user_question");
      }
      if (pick.id === "__other__") {
        const text = await vscode.window.showInputBox({
          title: question,
          ignoreFocusOut: true,
        });
        if (text === undefined) {
          return fail("User cancelled ask_user_question");
        }
        return ok(`User answered: ${text}`, "user answered");
      }
      return ok(
        `User selected: ${pick.label} (id=${pick.id})`,
        `selected ${pick.id}`
      );
    }
    const text = await vscode.window.showInputBox({
      title: "GrokCode question",
      prompt: question,
      ignoreFocusOut: true,
    });
    if (text === undefined) {
      return fail("User cancelled ask_user_question");
    }
    return ok(`User answered: ${text}`, "user answered");
  }

  const res = await opts.onAskUser({
    question,
    options: options.length ? options : undefined,
    allowFreeText,
  });
  if (res.cancelled) {
    return fail("User cancelled ask_user_question");
  }
  const parts: string[] = [];
  if (res.selectedIds?.length) {
    const labels = res.selectedIds.map((id) => {
      const o = options.find((x) => x.id === id);
      return o ? `${o.label} (${id})` : id;
    });
    parts.push(`Selected: ${labels.join(", ")}`);
  }
  if (res.freeText?.trim()) {
    parts.push(`Free text: ${res.freeText.trim()}`);
  }
  if (!parts.length) {
    return fail("User gave empty answer");
  }
  return ok(parts.join("\n"), "user answered");
}

async function grepTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.allowRead) {
    return fail("Read is disabled in permissions");
  }
  const pattern = str(args, "pattern");
  if (!pattern) {
    return fail("pattern is required");
  }
  let flags = "g";
  if (bool(args, "case_insensitive")) {
    flags += "i";
  }
  let re: RegExp;
  try {
    re = new RegExp(pattern, flags);
  } catch (e) {
    return fail(`Invalid regex: ${e instanceof Error ? e.message : String(e)}`);
  }

  const maxMatches = Math.min(200, Math.max(1, num(args, "max_matches") ?? 50));
  const glob = str(args, "glob") || undefined;
  const searchPath = str(args, "path") || ".";
  const { abs: rootAbs, rel: rootRel, folder } = resolveWorkspacePath(searchPath);

  let uris: vscode.Uri[] = [];
  if (fs.existsSync(rootAbs) && fs.statSync(rootAbs).isFile()) {
    uris = [vscode.Uri.file(rootAbs)];
  } else {
    const pattern = glob
      ? (rootRel === "."
          ? glob
          : `${rootRel.replace(/\\/g, "/")}/${glob}`
        ).replace(/\/+/g, "/")
      : rootRel === "."
        ? "**/*"
        : `${rootRel.replace(/\\/g, "/")}/**/*`;
    uris = await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, pattern),
      "**/{node_modules,.git,out,dist,.grok}/**",
      500
    );
  }

  const hits: string[] = [];
  for (const uri of uris) {
    if (hits.length >= maxMatches) {
      break;
    }
    try {
      if (!uri.fsPath.startsWith(folder.uri.fsPath)) {
        continue;
      }
      const stat = fs.statSync(uri.fsPath);
      if (!stat.isFile() || stat.size > 500_000) {
        continue;
      }
      const text = fs.readFileSync(uri.fsPath, "utf8");
      const lines = text.split(/\r?\n/);
      const rel = path.relative(folder.uri.fsPath, uri.fsPath);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        re.lastIndex = 0;
        if (re.test(line)) {
          hits.push(`${rel}:${i + 1}:${line}`);
          if (hits.length >= maxMatches) {
            break;
          }
        }
      }
    } catch {
      // skip unreadable
    }
  }

  if (hits.length === 0) {
    return {
      ok: true,
      content: "No matches.",
      summary: `grep: 0 hits for /${pattern}/`,
      preview: { kind: "text", content: "No matches." },
    };
  }
  const body = hits.join("\n");
  return {
    ok: true,
    content: body,
    summary: `grep: ${hits.length} hit(s) for /${pattern}/`,
    preview: { kind: "text", content: body },
  };
}

async function listDirTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.allowRead) {
    return fail("Read is disabled in permissions");
  }
  const p = str(args, "path") || ".";
  const { abs, rel } = resolveWorkspacePath(p);
  if (!fs.existsSync(abs)) {
    return fail(`Not found: ${rel}`);
  }
  const stat = fs.statSync(abs);
  if (!stat.isDirectory()) {
    return fail(`Not a directory: ${rel}`);
  }
  const entries = fs.readdirSync(abs, { withFileTypes: true });
  const lines = entries
    .slice(0, 200)
    .map((e) => {
      const name = e.name;
      if (e.isDirectory()) {
        return `${name}/`;
      }
      return name;
    })
    .sort((a, b) => a.localeCompare(b));
  const more =
    entries.length > 200 ? `\n… +${entries.length - 200} more` : "";
  const listing = lines.join("\n") + more;
  return {
    ok: true,
    content: listing,
    summary: `list ${rel}: ${entries.length} entries`,
    preview: {
      kind: "text",
      path: rel,
      content: listing,
    },
  };
}

function severityLabel(s: vscode.DiagnosticSeverity): string {
  switch (s) {
    case vscode.DiagnosticSeverity.Error:
      return "error";
    case vscode.DiagnosticSeverity.Warning:
      return "warning";
    case vscode.DiagnosticSeverity.Information:
      return "info";
    case vscode.DiagnosticSeverity.Hint:
      return "hint";
    default:
      return "note";
  }
}

async function getDiagnosticsTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.allowRead) {
    return fail("Read is disabled in permissions");
  }

  const severityFilter = str(args, "severity").toLowerCase() || "all";
  const pathArg = str(args, "path");
  const max = Math.min(200, Math.max(1, num(args, "max") ?? 80));

  type Pair = [vscode.Uri, readonly vscode.Diagnostic[]];
  let pairs: Pair[] = [];

  if (pathArg) {
    const { abs, rel } = resolveWorkspacePath(pathArg);
    const uri = vscode.Uri.file(abs);
    pairs = [[uri, vscode.languages.getDiagnostics(uri)]];
    void rel;
  } else {
    pairs = vscode.languages.getDiagnostics() as Pair[];
  }

  const folders = vscode.workspace.workspaceFolders ?? [];
  const lines: string[] = [];
  let errors = 0;
  let warnings = 0;

  for (const [uri, diags] of pairs) {
    if (lines.length >= max) {
      break;
    }
    let rel = uri.fsPath;
    for (const f of folders) {
      if (uri.fsPath.startsWith(f.uri.fsPath)) {
        rel = path.relative(f.uri.fsPath, uri.fsPath) || path.basename(uri.fsPath);
        break;
      }
    }
    for (const d of diags) {
      if (severityFilter === "error" && d.severity !== vscode.DiagnosticSeverity.Error) {
        continue;
      }
      if (
        severityFilter === "warning" &&
        d.severity !== vscode.DiagnosticSeverity.Warning &&
        d.severity !== vscode.DiagnosticSeverity.Error
      ) {
        continue;
      }
      const sev = severityLabel(d.severity);
      if (sev === "error") {
        errors += 1;
      } else if (sev === "warning") {
        warnings += 1;
      }
      const line = d.range.start.line + 1;
      const col = d.range.start.character + 1;
      const src = d.source ? ` [${d.source}]` : "";
      const code =
        d.code === undefined || d.code === null
          ? ""
          : typeof d.code === "object" && "value" in d.code
            ? ` (${String(d.code.value)})`
            : ` (${String(d.code)})`;
      lines.push(
        `${rel}:${line}:${col} ${sev}${src}${code}: ${d.message.replace(/\s+/g, " ")}`
      );
      if (lines.length >= max) {
        break;
      }
    }
  }

  if (lines.length === 0) {
    const msg = pathArg
      ? `No diagnostics for ${pathArg}.`
      : "No diagnostics in the workspace.";
    return {
      ok: true,
      content: msg,
      summary: "diagnostics: clean",
      preview: { kind: "text", content: msg },
    };
  }

  const header = `${lines.length} issue(s): ${errors} error(s), ${warnings} warning(s)`;
  const body = `${header}\n\n${lines.join("\n")}`;
  return {
    ok: true,
    content: body,
    summary: `diagnostics: ${errors}E ${warnings}W`,
    preview: { kind: "text", content: body },
  };
}

/**
 * Pick a shell that can run model-generated Unix-style commands.
 * On Windows: Git Bash > bash on PATH > PowerShell > cmd.
 */
function resolveShell(): {
  file: string;
  args: string[];
  kind: string;
  /** Build argv for a full command string */
  wrap: (command: string) => string[];
} {
  if (process.platform !== "win32") {
    const bash = fs.existsSync("/bin/bash") ? "/bin/bash" : "bash";
    return {
      file: bash,
      args: [],
      kind: "bash",
      wrap: (cmd) => ["-lc", cmd],
    };
  }

  const candidates: Array<{ file: string; kind: string }> = [];
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA || "";
  for (const file of [
    path.join(pf, "Git", "bin", "bash.exe"),
    path.join(pf, "Git", "usr", "bin", "bash.exe"),
    path.join(pf86, "Git", "bin", "bash.exe"),
    path.join(local, "Programs", "Git", "bin", "bash.exe"),
  ]) {
    candidates.push({ file, kind: "git-bash" });
  }
  // bash from PATH (Scoop/Chocolatey/MSYS2)
  candidates.push({ file: "bash.exe", kind: "bash" });

  for (const c of candidates) {
    try {
      if (c.file === "bash.exe") {
        // let spawn resolve PATH — probe later via error
        return {
          file: "bash.exe",
          args: [],
          kind: c.kind,
          wrap: (cmd) => ["-lc", cmd],
        };
      }
      if (fs.existsSync(c.file)) {
        return {
          file: c.file,
          args: [],
          kind: c.kind,
          wrap: (cmd) => ["-lc", cmd],
        };
      }
    } catch {
      // continue
    }
  }

  // PowerShell 7+ then Windows PowerShell
  for (const ps of [
    path.join(pf, "PowerShell", "7", "pwsh.exe"),
    "pwsh.exe",
    "powershell.exe",
  ]) {
    if (ps.includes("\\") && !fs.existsSync(ps)) {
      continue;
    }
    return {
      file: ps,
      args: [],
      kind: ps.includes("pwsh") ? "pwsh" : "powershell",
      wrap: (cmd) => [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        cmd,
      ],
    };
  }

  return {
    file: "cmd.exe",
    args: [],
    kind: "cmd",
    wrap: (cmd) => ["/d", "/s", "/c", cmd],
  };
}

async function runTerminalTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (opts.planMode) {
    return fail(
      "Plan mode is active — terminal is disabled. Explore with read-only tools and write the plan via update_plan."
    );
  }
  if (!opts.allowTerminal) {
    return fail("Terminal is disabled in permissions");
  }
  const command = str(args, "command").trim();
  if (!command) {
    return fail("command is required");
  }

  // Regex safety filter (built-in system-wipe patterns + user extras)
  const perms = loadPermissions();
  const blocked = findBlockedTerminalCommand(command, {
    useDefaults: perms.terminalBlockDefaults,
    extraPatterns: perms.terminalBlockPatterns,
  });
  if (blocked) {
    const origin =
      blocked.source === "default" ? "built-in" : "user permissions";
    return fail(
      `Command blocked by terminal safety filter (${origin}). ` +
        `Matched pattern: /${blocked.pattern}/i\n` +
        `Command: ${command.slice(0, 200)}\n` +
        `Edit ~/.grok/grokcode/permissions.json → terminalBlockPatterns ` +
        `(or set terminalBlockDefaults: false to disable built-ins).`
    );
  }

  let cwdAbs: string;
  try {
    const cwd = str(args, "cwd") || ".";
    cwdAbs = resolveWorkspacePath(cwd).abs;
    if (!fs.statSync(cwdAbs).isDirectory()) {
      return fail(`cwd is not a directory: ${cwd}`);
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }

  if (needsTerminalConfirm(opts, command)) {
    // Prefer a stable short pattern for "Always" (first token / npm script)
    const alwaysPat =
      command.length <= 80
        ? command
        : command.split(/\s+/).slice(0, 3).join(" ");
    const allowed = await askConfirm(opts, {
      kind: "terminal",
      tool: "run_terminal",
      title: "Run command",
      target: command,
      offerAlways: true,
      alwaysPattern: alwaysPat,
      alwaysList: "shell",
      detail: `cwd: ${cwdAbs}\n\n$ ${command}`,
    });
    if (!allowed) {
      return fail("User denied run_terminal");
    }
  }

  const timeout = Math.min(
    120_000,
    Math.max(1_000, num(args, "timeout_ms") ?? 30_000)
  );

  const shell = resolveShell();
  // Enrich PATH for Git Bash tools (node may already be on PATH)
  const env = { ...process.env };
  if (shell.kind === "git-bash" && shell.file.includes("Git")) {
    const gitRoot = path.dirname(path.dirname(shell.file));
    const extra = [
      path.join(gitRoot, "bin"),
      path.join(gitRoot, "usr", "bin"),
      path.join(gitRoot, "mingw64", "bin"),
    ]
      .filter((p) => fs.existsSync(p))
      .join(path.delimiter);
    if (extra) {
      env.PATH = extra + path.delimiter + (env.PATH || env.Path || "");
    }
  }

  return new Promise((resolve) => {
    const child = spawn(shell.file, shell.wrap(command), {
      cwd: cwdAbs,
      env,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: ToolExecResult) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(result);
    };

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1000);
      finish(
        fail(`Command timed out after ${timeout}ms: ${command.slice(0, 80)}`)
      );
    }, timeout);

    child.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
      if (stdout.length > 200_000) {
        stdout = stdout.slice(0, 200_000) + "\n…[stdout truncated]";
      }
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
      if (stderr.length > 100_000) {
        stderr = stderr.slice(0, 100_000) + "\n…[stderr truncated]";
      }
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      const hint =
        shell.kind === "cmd" || shell.kind === "powershell"
          ? "\n\nHint: install Git for Windows so GrokCode can run bash/Unix pipelines (tee, head, wc, &&, |)."
          : "";
      finish(
        fail(
          `Failed to start shell (${shell.kind}: ${shell.file}): ${err.message}${hint}`
        )
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const body = [
        `$ ${command}`,
        `shell: ${shell.kind} (${shell.file})`,
        `cwd: ${cwdAbs}`,
        `exit ${code ?? "?"}`,
        stdout ? `--- stdout ---\n${stdout}` : "",
        stderr ? `--- stderr ---\n${stderr}` : "",
        code !== 0 &&
        (shell.kind === "cmd" || shell.kind === "powershell") &&
        /tee|head|wc|grep|cat|sed|awk/.test(command)
          ? "\nHint: this command uses Unix tools. Install Git for Windows (includes bash) so pipelines work."
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      const summary =
        code === 0
          ? `ran: ${command.slice(0, 60)}`
          : `exit ${code}: ${command.slice(0, 50)}`;
      const content = truncate(body);
      finish({
        ok: code === 0,
        content,
        summary,
        preview: {
          kind: "text",
          content,
        },
      });
    });
  });
}

async function updatePlanTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.planMode) {
    return fail(
      "update_plan is only available in Plan mode. Toggle Plan mode or run /plan first."
    );
  }
  const sessionId = opts.sessionId;
  if (!sessionId) {
    return fail("No active session for plan file");
  }
  const content = str(args, "content");
  if (!content.trim()) {
    return fail("content is required (markdown plan body)");
  }
  const planPath = writePlanFile(sessionId, content);
  const lines = content.split(/\r?\n/).length;
  const chars = content.length;
  return ok(
    `Updated plan (${lines} lines, ${chars} chars)\nPath: ${planPath}\n\nCall exit_plan_mode when ready for user approval.`,
    `Plan updated (${lines} lines)`
  );
}

async function exitPlanModeTool(
  args: Record<string, unknown>,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  if (!opts.planMode) {
    return fail("exit_plan_mode is only available in Plan mode.");
  }
  const sessionId = opts.sessionId;
  if (!sessionId) {
    return fail("No active session");
  }
  const plan = readPlanFile(sessionId);
  const planPath = writePlanFile(sessionId, plan || ""); // ensure path exists
  const summary = str(args, "summary") || undefined;

  if (!opts.onExitPlanMode) {
    return ok(
      plan
        ? `Plan ready (no UI handler). Path: ${planPath}\n\n${plan.slice(0, 4000)}`
        : `No plan written yet. Use update_plan first. Path: ${planPath}`,
      "exit_plan_mode"
    );
  }

  const result = await opts.onExitPlanMode({
    plan: plan || "",
    summary,
    planPath,
  });

  if (result.action === "approve") {
    opts.onPlanModeChange?.(false);
    return ok(
      "User APPROVED the plan. Plan mode is now OFF.\n" +
        "Implement the plan now: edit files, run tests as needed. Follow the plan steps.\n" +
        (result.feedback ? `User notes: ${result.feedback}\n` : "") +
        (plan ? `\n--- Plan ---\n${plan.slice(0, 12_000)}` : ""),
      "Plan approved — implement now"
    );
  }
  if (result.action === "quit") {
    opts.onPlanModeChange?.(false);
    return ok(
      "User quit Plan mode without approving. Do not implement. Wait for further instructions.",
      "Plan mode quit"
    );
  }
  // revise
  return ok(
    "User requested CHANGES to the plan. Stay in Plan mode.\n" +
      (result.feedback
        ? `Feedback:\n${result.feedback}\n\n`
        : "No specific feedback — refine the plan.\n") +
      "Update the plan with update_plan, then call exit_plan_mode again.",
    "Plan revise requested"
  );
}

/**
 * Execute a named tool with JSON arguments.
 */
export async function executeTool(
  name: string,
  argumentsJson: string,
  opts: ExecutorOptions
): Promise<ToolExecResult> {
  let args: Record<string, unknown>;
  try {
    args = parseArgs(argumentsJson);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }

  try {
    switch (name) {
      case "read_file":
        return await readFileTool(args, opts);
      case "write_file":
        return await writeFileTool(args, opts);
      case "str_replace":
        return await strReplaceTool(args, opts);
      case "grep":
        return await grepTool(args, opts);
      case "list_dir":
        return await listDirTool(args, opts);
      case "run_terminal":
        return await runTerminalTool(args, opts);
      case "get_diagnostics":
        return await getDiagnosticsTool(args, opts);
      case "git_status":
        return await gitStatusTool();
      case "git_diff":
        return await gitDiffTool({
          path: str(args, "path") || undefined,
          staged: bool(args, "staged"),
        });
      case "git_log":
        return await gitLogTool({
          max: num(args, "max"),
          path: str(args, "path") || undefined,
        });
      case "git_commit":
        if (opts.planMode) {
          return fail("Plan mode is active — git_commit is disabled.");
        }
        return await gitCommitTool(
          { message: str(args, "message") },
          async () => {
            if (
              !opts.confirmTerminal ||
              isAllowlisted("git_commit", toolAllowlist(opts)) ||
              isAllowlisted("git *", toolAllowlist(opts))
            ) {
              return true;
            }
            return askConfirm(opts, {
              kind: "terminal",
              tool: "git_commit",
              title: "Git commit",
              target: str(args, "message").slice(0, 120) || "(commit)",
              offerAlways: true,
              alwaysPattern: "git_commit",
              alwaysList: "tools",
              detail:
                "Create a git commit for currently staged files with this message.",
            });
          }
        );
      case "web_search":
        return await webSearchTool({
          query: str(args, "query"),
          max_results: num(args, "max_results"),
        });
      case "web_fetch":
        return await webFetchTool({
          url: str(args, "url"),
          max_chars: num(args, "max_chars"),
        });
      case "update_plan":
        return await updatePlanTool(args, opts);
      case "exit_plan_mode":
        return await exitPlanModeTool(args, opts);
      case "ask_user_question":
        return await askUserQuestionTool(args, opts);
      case "spawn_subagent":
        return await spawnSubagentTool(args, opts);
      case "spawn_subagents":
        return await spawnSubagentsTool(args, opts);
      case "get_subagent_output":
        return await getSubagentOutputTool(args, opts);
      case "wait_subagents":
        return await waitSubagentsTool(args, opts);
      case "cancel_subagent":
        return await cancelSubagentTool(args, opts);
      case "list_subagents":
        return await listSubagentsTool(args, opts);
      case "subagent_scratchpad":
        return await subagentScratchpadTool(args, opts);
      default:
        return fail(`Unknown tool: ${name}`);
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export function parseToolArgsJson(
  argumentsJson: string
): Record<string, unknown> {
  try {
    return parseArgs(argumentsJson);
  } catch {
    return {};
  }
}
