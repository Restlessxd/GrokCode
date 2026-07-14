/**
 * Spawn and run subagents via nested runAgentLoop.
 * Strengthened: per-agent cancel, concurrency limit, live progress,
 * parallel batch spawn, wait-many, shared scratchpad hooks.
 */

import * as vscode from "vscode";
import type { ChatMessage } from "../api/xaiClient";
import { runAgentLoop } from "../tools/agentLoop";
import { selectTools } from "../tools/toolSelect";
import { getMcpManager } from "../mcp/mcpManager";
import { getAgentType } from "./agentDefs";
import { getPersona } from "./personas";
import { getSubagentRegistry } from "./registry";
import { readScratchpad } from "./scratchpad";
import type {
  CapabilityMode,
  SpawnBatchItem,
  SpawnSubagentArgs,
  SubagentRunResult,
} from "./types";
import { createSubagentWorktree } from "./worktree";

export interface SubagentHostContext {
  baseUrl: string;
  token: string;
  model: string;
  reasoningEffort?: string;
  signal?: AbortSignal;
  sessionId?: string;
  /** Parent depth (0 = main chat) */
  depth: number;
  allowRead: boolean;
  allowWrite: boolean;
  allowTerminal: boolean;
  confirmWrite: boolean;
  confirmTerminal: boolean;
  confirm?: Parameters<typeof runAgentLoop>[0]["confirm"];
  onBeforeWrite?: Parameters<typeof runAgentLoop>[0]["onBeforeWrite"];
  onAskUser?: Parameters<typeof runAgentLoop>[0]["onAskUser"];
  /** UI callbacks */
  onSubagentEvent?: (ev: {
    id: string;
    phase: "start" | "delta" | "tool" | "done";
    text?: string;
    summary?: string;
    status?: string;
  }) => void;
}

function resolveCapability(
  requested: CapabilityMode | undefined,
  typeDefault: CapabilityMode
): CapabilityMode {
  return requested || typeDefault;
}

function capsToFlags(cap: CapabilityMode): {
  allowRead: boolean;
  allowWrite: boolean;
  allowTerminal: boolean;
} {
  switch (cap) {
    case "read-only":
      return { allowRead: true, allowWrite: false, allowTerminal: false };
    case "read-write":
      return { allowRead: true, allowWrite: true, allowTerminal: false };
    case "execute":
      return { allowRead: true, allowWrite: false, allowTerminal: true };
    case "all":
    default:
      return { allowRead: true, allowWrite: true, allowTerminal: true };
  }
}

function maxConcurrent(): number {
  const cfg = vscode.workspace.getConfiguration("grokcode");
  const n = Number(cfg.get<number>("subagents.maxConcurrent", 4));
  if (!Number.isFinite(n)) {
    return 4;
  }
  return Math.max(1, Math.min(12, Math.floor(n)));
}

function buildSystem(
  typePrompt: string,
  personaInstructions?: string,
  worktreePath?: string,
  sessionId?: string
): string {
  const parts = [
    typePrompt,
    "",
    "Constraints:",
    "- Stay focused on the task in the user message.",
    "- End with a concise summary for the parent agent (what you did / found).",
    "- Prefer workspace-relative paths in the summary.",
    "- You cannot spawn further subagents.",
  ];
  if (sessionId) {
    const pad = readScratchpad(sessionId).trim();
    if (pad) {
      parts.push(
        "",
        "## Shared scratchpad (session)",
        "Notes shared with the parent and other subagents. Read-only context — parent updates via tools.",
        pad.slice(0, 12_000)
      );
    }
  }
  if (worktreePath) {
    parts.push(
      "",
      `You are running in an isolated git worktree:`,
      worktreePath,
      "Edits apply only inside this worktree until the user merges."
    );
  }
  if (personaInstructions?.trim()) {
    parts.push("", "## Persona", personaInstructions.trim());
  }
  return parts.join("\n");
}

/** Merge parent abort + per-agent abort into one signal. */
function mergeSignals(
  parent?: AbortSignal,
  child?: AbortSignal
): AbortSignal | undefined {
  if (!parent && !child) {
    return undefined;
  }
  if (parent?.aborted || child?.aborted) {
    const ac = new AbortController();
    ac.abort();
    return ac.signal;
  }
  if (!parent) {
    return child;
  }
  if (!child) {
    return parent;
  }
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  parent.addEventListener("abort", onAbort, { once: true });
  child.addEventListener("abort", onAbort, { once: true });
  return ac.signal;
}

/**
 * Serialize "wait for free slot + create record" so parallel batch spawns
 * never oversubscribe maxConcurrent.
 */
let slotLock: Promise<void> = Promise.resolve();

function withSlotLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = slotLock.then(fn, fn);
  slotLock = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function withConcurrencySlot<T>(
  _sessionId: string | undefined,
  limit: number,
  parentSignal: AbortSignal | undefined,
  fn: () => T | Promise<T>
): Promise<T> {
  const reg = getSubagentRegistry();
  const deadline = Date.now() + 60_000;
  while (true) {
    if (parentSignal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    // Process-wide cap (API/tokens) — not per-session, so 4 means 4 total runners
    const result = await withSlotLock(async () => {
      if (reg.countRunning() < limit) {
        return { ok: true as const, value: await fn() };
      }
      return { ok: false as const };
    });
    if (result.ok) {
      return result.value;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Subagent concurrency limit (${limit}) reached. ` +
          `Wait with wait_subagents / get_subagent_output, or cancel_subagent, ` +
          `or raise grokcode.subagents.maxConcurrent.`
      );
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * Spawn a subagent. If background=true, returns immediately with id + running status.
 */
export async function spawnSubagent(
  args: SpawnSubagentArgs,
  host: SubagentHostContext
): Promise<{
  id: string;
  background: boolean;
  status: string;
  summary: string;
  result?: SubagentRunResult;
}> {
  const reg = getSubagentRegistry();
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const typeName = (args.subagent_type || "general-purpose").toLowerCase();
  const typeDef = getAgentType(typeName, root);
  if (!typeDef) {
    throw new Error(
      `Unknown subagent_type: ${typeName}. Use list from /agents or spawn general-purpose|explore|plan|review.`
    );
  }

  // Nested spawn limit
  if (host.depth >= 1 && !typeDef.allowNestedSpawn) {
    throw new Error(
      "Nested subagents are disabled (depth limit). Complete this task yourself or return findings to the parent."
    );
  }

  // Config kill-switch
  const cfg = vscode.workspace.getConfiguration("grokcode");
  if (cfg.get<boolean>("subagents.enabled", true) === false) {
    throw new Error("Subagents are disabled (grokcode.subagents.enabled).");
  }

  let prompt = (args.prompt || "").trim();
  if (!prompt) {
    throw new Error("spawn_subagent requires prompt");
  }

  // resume_from: prepend prior transcript summary
  let resumeMessages: ChatMessage[] | undefined;
  if (args.resume_from) {
    const prev = reg.get(args.resume_from);
    if (!prev) {
      throw new Error(`resume_from not found: ${args.resume_from}`);
    }
    if (prev.status === "running" || prev.status === "queued") {
      throw new Error(
        `Subagent ${args.resume_from} is still ${prev.status}; wait with get_subagent_output first.`
      );
    }
    if (prev.messages?.length) {
      resumeMessages = prev.messages.map((m) => ({
        role: m.role as "user" | "assistant" | "system",
        content: m.content,
      })) as ChatMessage[];
    } else if (prev.resultText) {
      prompt =
        `Continue from previous subagent work.\n\n## Prior result\n${prev.resultText.slice(0, 24_000)}\n\n## New task\n${prompt}`;
    }
  }

  const capability = resolveCapability(
    args.capability_mode,
    typeDef.defaultCapability
  );
  const isolation = args.isolation === "worktree" ? "worktree" : "none";
  const persona = args.persona ? getPersona(args.persona, root) : undefined;
  if (args.persona && !persona) {
    throw new Error(`Unknown persona: ${args.persona}`);
  }

  const model = args.model || typeDef.model || persona?.model || host.model;
  const description =
    (args.description || "").trim() || `${typeName}: ${prompt.slice(0, 40)}`;

  const limit = maxConcurrent();
  // Create immediately as queued so batch spawn can return all ids at once
  const rec = reg.create({
    parentSessionId: host.sessionId,
    type: typeDef.name,
    description,
    prompt,
    capability,
    isolation,
    persona: persona?.name,
    model,
    depth: host.depth + 1,
    liveText: "",
    steps: 0,
    status: "queued",
  });

  const childAc = new AbortController();
  reg.setAbort(rec.id, childAc);

  // Parent cancel → child cancel
  if (host.signal) {
    if (host.signal.aborted) {
      childAc.abort();
    } else {
      host.signal.addEventListener(
        "abort",
        () => {
          if (!childAc.signal.aborted) {
            childAc.abort();
          }
        },
        { once: true }
      );
    }
  }

  const runPromise = (async (): Promise<SubagentRunResult> => {
    const existing = reg.get(rec.id);
    if (existing?.status === "cancelled" || childAc.signal.aborted) {
      return cancelledResult(rec.id, "cancelled before start");
    }

    // Gate concurrent *running* workers (queued can exceed max)
    await withConcurrencySlot(host.sessionId, limit, childAc.signal, async () => {
      const cur = reg.get(rec.id);
      if (cur?.status === "cancelled" || childAc.signal.aborted) {
        return;
      }
      reg.update(rec.id, { status: "running", startedAt: Date.now() });
    });

    if (reg.get(rec.id)?.status === "cancelled" || childAc.signal.aborted) {
      return cancelledResult(rec.id, "cancelled before start");
    }
    host.onSubagentEvent?.({
      id: rec.id,
      phase: "start",
      summary: description,
      status: "running",
    });

    let worktreePath: string | undefined;
    if (isolation === "worktree" && root) {
      const wt = await createSubagentWorktree(root, rec.id);
      if (wt.ok && wt.path) {
        worktreePath = wt.path;
        reg.update(rec.id, { worktreePath });
      } else {
        host.onSubagentEvent?.({
          id: rec.id,
          phase: "delta",
          text: `Worktree failed (${wt.error || "unknown"}); using shared workspace.\n`,
        });
      }
    }

    const flags = capsToFlags(capability);
    const allowRead = flags.allowRead && host.allowRead;
    const allowWrite = flags.allowWrite && host.allowWrite;
    const allowTerminal = flags.allowTerminal && host.allowTerminal;

    const system = buildSystem(
      typeDef.systemPrompt,
      persona?.instructions,
      worktreePath,
      host.sessionId
    );

    const toolSel = selectTools({
      userText: prompt,
      allowRead,
      allowWrite,
      allowTerminal,
      allowWeb: true,
      planMode: false,
      allowSubagents: false,
      forceFull: capability === "all" && allowWrite && allowTerminal,
    });

    // Strip spawn tools from child always
    let tools = (toolSel.tools || []).filter(
      (t) =>
        t.function.name !== "spawn_subagent" &&
        t.function.name !== "spawn_subagents" &&
        t.function.name !== "get_subagent_output" &&
        t.function.name !== "wait_subagents" &&
        t.function.name !== "cancel_subagent" &&
        t.function.name !== "list_subagents" &&
        t.function.name !== "subagent_scratchpad"
    );

    // Children may read/append scratchpad for coordination notes
    try {
      const { GROKCODE_TOOLS } = await import("../tools/definitions");
      const padTool = GROKCODE_TOOLS.find(
        (t) => t.function.name === "subagent_scratchpad"
      );
      if (padTool) {
        tools = [...tools, padTool];
      }
    } catch {
      /* ignore */
    }

    try {
      const mcp = getMcpManager().getToolDefinitions();
      if (mcp.length) {
        tools = [...tools, ...mcp];
      }
    } catch {
      /* ignore */
    }

    const messages: ChatMessage[] = [{ role: "system", content: system }];
    if (resumeMessages?.length) {
      for (const m of resumeMessages) {
        if (m.role === "system") {
          continue;
        }
        messages.push(m as ChatMessage);
      }
      messages.push({
        role: "user",
        content: `## Follow-up task\n${prompt}`,
      });
    } else {
      messages.push({ role: "user", content: prompt });
    }

    const signal = mergeSignals(host.signal, childAc.signal);
    let stepCount = 0;

    try {
      const result = await runAgentLoop({
        baseUrl: host.baseUrl,
        token: host.token,
        model,
        messages,
        reasoningEffort: persona?.reasoningEffort || host.reasoningEffort,
        signal,
        maxSteps: typeDef.maxSteps ?? 32,
        toolsEnabled: true,
        allowRead,
        allowWrite,
        allowTerminal,
        confirmWrite: host.confirmWrite,
        confirmTerminal: host.confirmTerminal,
        confirm: host.confirm,
        onBeforeWrite: host.onBeforeWrite,
        onAskUser: host.onAskUser,
        sessionId: host.sessionId,
        userTextForTools: prompt,
        tools,
        allowWeb: true,
        planMode: false,
        agentDepth: host.depth + 1,
        subagentHost: undefined,
        onDelta: (t) => {
          const cur = reg.get(rec.id);
          const live = ((cur?.liveText || "") + t).slice(-24_000);
          reg.update(rec.id, { liveText: live });
          host.onSubagentEvent?.({ id: rec.id, phase: "delta", text: t });
        },
        onStep: (step) => {
          stepCount = step;
          reg.update(rec.id, { steps: step });
        },
        onTool: (ev) => {
          const line = `${ev.name}: ${ev.summary || ev.status}`;
          reg.update(rec.id, {
            lastTool: line,
            steps: stepCount,
          });
          host.onSubagentEvent?.({
            id: rec.id,
            phase: "tool",
            summary: line,
            status: ev.status,
          });
        },
      });

      // Cancel won the race
      const after = reg.get(rec.id);
      if (after?.status === "cancelled" || childAc.signal.aborted) {
        return cancelledResult(rec.id, "cancelled");
      }

      const text = (result.finalText || "").trim();
      const summary =
        text.slice(0, 600) + (text.length > 600 ? "…" : "") ||
        `(subagent ${typeDef.name} finished, ${result.steps} steps)`;

      const storeMsgs = [
        { role: "user", content: prompt },
        { role: "assistant", content: text.slice(0, 32_000) },
      ];

      reg.update(rec.id, {
        status: "completed",
        finishedAt: Date.now(),
        resultSummary: summary,
        resultText: text.slice(0, 48_000),
        messages: storeMsgs,
        worktreePath,
        steps: result.steps,
        liveText: text.slice(0, 24_000),
      });
      reg.prune(40);

      const out: SubagentRunResult = {
        id: rec.id,
        status: "completed",
        summary,
        text: text.slice(0, 48_000),
        worktreePath,
        steps: result.steps,
      };
      host.onSubagentEvent?.({
        id: rec.id,
        phase: "done",
        summary,
        status: "completed",
        text: summary,
      });
      return out;
    } catch (e) {
      if (
        (e instanceof Error && e.name === "AbortError") ||
        childAc.signal.aborted ||
        host.signal?.aborted
      ) {
        reg.update(rec.id, {
          status: "cancelled",
          finishedAt: Date.now(),
          error: "aborted",
          resultSummary: "Subagent cancelled",
        });
        const out = cancelledResult(rec.id, "aborted");
        host.onSubagentEvent?.({
          id: rec.id,
          phase: "done",
          status: "cancelled",
          summary: "cancelled",
        });
        return out;
      }
      const msg = e instanceof Error ? e.message : String(e);
      reg.update(rec.id, {
        status: "failed",
        finishedAt: Date.now(),
        error: msg,
        resultSummary: msg,
      });
      const out: SubagentRunResult = {
        id: rec.id,
        status: "failed",
        summary: msg,
        text: "",
        error: msg,
        steps: stepCount,
      };
      host.onSubagentEvent?.({
        id: rec.id,
        phase: "done",
        status: "failed",
        summary: msg,
      });
      return out;
    }
  })();

  reg.setRunner(rec.id, runPromise);

  if (args.background) {
    return {
      id: rec.id,
      background: true,
      status: "running",
      summary: `Subagent ${rec.id} started in background (${typeDef.name}). Use get_subagent_output or wait_subagents.`,
    };
  }

  const result = await runPromise;
  return {
    id: rec.id,
    background: false,
    status: result.status,
    summary: formatResultForParent(result),
    result,
  };
}

/**
 * Spawn multiple subagents in parallel (all background).
 * Returns ids immediately; use wait_subagents to join.
 */
export async function spawnSubagentsBatch(
  tasks: SpawnBatchItem[],
  host: SubagentHostContext
): Promise<{
  ids: string[];
  summary: string;
}> {
  if (!tasks.length) {
    throw new Error("spawn_subagents requires at least one task");
  }
  if (tasks.length > 8) {
    throw new Error("spawn_subagents: max 8 tasks per batch");
  }
  const ids: string[] = [];
  const lines: string[] = [];
  // Start all as background without awaiting each other
  await Promise.all(
    tasks.map(async (t, i) => {
      const out = await spawnSubagent(
        {
          prompt: t.prompt,
          description: t.description,
          subagent_type: t.subagent_type,
          capability_mode: t.capability_mode,
          isolation: t.isolation,
          persona: t.persona,
          model: t.model,
          background: true,
        },
        host
      );
      ids[i] = out.id;
      lines[i] = `- ${out.id} · ${t.subagent_type || "general-purpose"} · ${
        (t.description || t.prompt).slice(0, 60)
      }`;
    })
  );
  return {
    ids: ids.filter(Boolean),
    summary:
      `Started ${ids.filter(Boolean).length} background subagent(s):\n` +
      lines.filter(Boolean).join("\n") +
      `\n\nUse wait_subagents with these ids (or omit ids to wait for all running).`,
  };
}

export async function getSubagentOutput(
  id: string,
  waitMs = 0
): Promise<string> {
  const reg = getSubagentRegistry();
  const rec = reg.get(id);
  if (!rec) {
    return `Error: unknown subagent id ${id}`;
  }
  if (rec.status === "running" || rec.status === "queued") {
    const runner = reg.getRunner(id);
    if (runner && waitMs > 0) {
      const timeout = new Promise<null>((r) =>
        setTimeout(() => r(null), waitMs)
      );
      const done = await Promise.race([runner.then((x) => x), timeout]);
      if (done) {
        return formatResultForParent(done);
      }
    }
    // Live progress for mid-run polling
    const live = (rec.liveText || "").trim();
    const bits = [
      `Subagent ${id} is still ${rec.status}`,
      `type: ${rec.type}`,
      `desc: ${rec.description}`,
      typeof rec.steps === "number" ? `steps: ${rec.steps}` : "",
      rec.lastTool ? `last tool: ${rec.lastTool}` : "",
      live
        ? `\n### Live output (partial)\n${live.slice(-4000)}`
        : "(no streamed text yet)",
      "",
      "Poll again with get_subagent_output or wait_subagents.",
    ];
    return bits.filter(Boolean).join("\n");
  }
  if (rec.resultText || rec.resultSummary) {
    return formatResultForParent({
      id: rec.id,
      status: rec.status,
      summary: rec.resultSummary || "",
      text: rec.resultText || rec.resultSummary || "",
      error: rec.error,
      worktreePath: rec.worktreePath,
      steps: rec.steps || 0,
    });
  }
  return `Subagent ${id}: ${rec.status}${rec.error ? " — " + rec.error : ""}`;
}

/**
 * Wait until listed (or all session) subagents finish, or timeout.
 */
export async function waitSubagents(
  opts: {
    ids?: string[];
    parentSessionId?: string;
    waitMs?: number;
  } = {}
): Promise<string> {
  const reg = getSubagentRegistry();
  const waitMs = Math.max(0, Math.min(180_000, opts.waitMs ?? 60_000));
  const deadline = Date.now() + waitMs;

  const resolveTargets = () => {
    if (opts.ids?.length) {
      return opts.ids
        .map((id) => reg.get(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
    }
    return reg
      .list(opts.parentSessionId)
      .filter((r) => r.status === "running" || r.status === "queued");
  };

  // Also wait on runner promises when we have ids
  const targets = resolveTargets();
  if (!targets.length && opts.ids?.length) {
    return `No known subagents for ids: ${opts.ids.join(", ")}`;
  }
  if (!targets.length) {
    return "No running subagents to wait for.";
  }

  const pendingIds = new Set(
    targets
      .filter((t) => t.status === "running" || t.status === "queued")
      .map((t) => t.id)
  );

  while (pendingIds.size && Date.now() < deadline) {
    for (const id of [...pendingIds]) {
      const r = reg.get(id);
      if (!r || (r.status !== "running" && r.status !== "queued")) {
        pendingIds.delete(id);
        continue;
      }
      const runner = reg.getRunner(id);
      if (runner) {
        const left = Math.max(0, deadline - Date.now());
        if (left <= 0) {
          break;
        }
        await Promise.race([
          runner.then(() => undefined),
          new Promise((res) => setTimeout(res, Math.min(2000, left))),
        ]);
        const after = reg.get(id);
        if (!after || (after.status !== "running" && after.status !== "queued")) {
          pendingIds.delete(id);
        }
      } else {
        await new Promise((res) => setTimeout(res, 200));
      }
    }
  }

  const finalList = opts.ids?.length
    ? opts.ids.map((id) => reg.get(id)).filter(Boolean)
    : reg.list(opts.parentSessionId).slice(0, 30);

  const lines = [
    `## wait_subagents (${pendingIds.size ? "timeout — still running" : "done"})`,
    "",
  ];
  for (const r of finalList) {
    if (!r) {
      continue;
    }
    lines.push(
      `### ${r.id} [${r.status}] ${r.type} — ${r.description}`,
      typeof r.steps === "number" ? `steps: ${r.steps}` : "",
      r.worktreePath ? `worktree: ${r.worktreePath}` : "",
      r.error ? `error: ${r.error}` : "",
      r.resultText
        ? r.resultText.slice(0, 12_000)
        : r.liveText
          ? `(partial)\n${r.liveText.slice(-3000)}`
          : r.resultSummary || "(no output)",
      ""
    );
  }
  if (pendingIds.size) {
    lines.push(
      `Still running: ${[...pendingIds].join(", ")}. Call wait_subagents again.`
    );
  }
  return lines.filter((l) => l !== undefined).join("\n");
}

export function cancelSubagent(id: string): string {
  const reg = getSubagentRegistry();
  const rec = reg.get(id);
  if (!rec) {
    return `Error: unknown subagent id ${id}`;
  }
  if (rec.status !== "running" && rec.status !== "queued") {
    return `Subagent ${id} is already ${rec.status}`;
  }
  const ok = reg.cancel(id);
  return ok
    ? `Cancelled subagent ${id} (${rec.description})`
    : `Could not cancel ${id}`;
}

function cancelledResult(id: string, error: string): SubagentRunResult {
  return {
    id,
    status: "cancelled",
    summary: "Subagent cancelled",
    text: "",
    error,
    steps: 0,
  };
}

function formatResultForParent(r: SubagentRunResult): string {
  const lines = [
    `## Subagent ${r.id} (${r.status})`,
    r.steps ? `Steps: ${r.steps}` : "",
    r.worktreePath ? `Worktree: ${r.worktreePath}` : "",
    r.error ? `Error: ${r.error}` : "",
    "",
    r.text || r.summary || "(no output)",
  ];
  return lines.filter(Boolean).join("\n");
}

export function listSubagentsText(parentSessionId?: string): string {
  const list = getSubagentRegistry().list(parentSessionId);
  if (!list.length) {
    return "No subagents in this session yet.";
  }
  const running = list.filter(
    (r) => r.status === "running" || r.status === "queued"
  ).length;
  return (
    `Subagents (${list.length}, ${running} active, max concurrent ${maxConcurrent()}):\n` +
    list
      .slice(0, 30)
      .map((r) => {
        const bits = [
          `- ${r.id} [${r.status}] ${r.type} — ${r.description}`,
          typeof r.steps === "number" && r.status === "running"
            ? `  steps: ${r.steps}`
            : "",
          r.lastTool && r.status === "running" ? `  last: ${r.lastTool}` : "",
          r.resultSummary ? `  ${r.resultSummary.slice(0, 120)}` : "",
        ];
        return bits.filter(Boolean).join("\n");
      })
      .join("\n")
  );
}
