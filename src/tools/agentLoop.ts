import {
  streamChat,
  type ChatMessage,
  type ChatUsage,
  type StreamChatResult,
} from "../api/xaiClient";
import { isAllowlisted } from "../config/permissionMode";
import { loadPermissions } from "../config/permissionsStore";
import { shrinkWorkingToolHistory } from "../context/contextBudget";
import type { ConfirmFn } from "./confirm";
import { GROKCODE_TOOLS } from "./definitions";
import {
  executeTool,
  parseToolArgsJson,
  type ExecutorOptions,
} from "./executor";
import { runOnStopHooks, runPreToolHooks } from "../hooks/hooksRunner";
import { getMcpManager } from "../mcp/mcpManager";
import { isMcpToolName } from "../mcp/mcpNames";
import {
  expandPacksForMissingTool,
  selectTools,
  type ToolPack,
} from "./toolSelect";
import type { ToolCall, ToolDefinition, ToolRunEvent } from "./types";

export interface AgentLoopOptions {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  reasoningEffort?: string;
  signal?: AbortSignal;
  /** Max model↔tool rounds (default 12). */
  maxSteps?: number;
  toolsEnabled: boolean;
  allowRead: boolean;
  allowWrite: boolean;
  allowTerminal: boolean;
  confirmWrite: boolean;
  confirmTerminal: boolean;
  /** Prompt for MCP tools not on allowlist (manual / acceptEdits). */
  confirmMcp?: boolean;
  allowedTools?: string[];
  allowedShell?: string[];
  allowedMcp?: string[];
  /** Plan mode: read-only + update_plan / exit_plan_mode. */
  planMode?: boolean;
  sessionId?: string;
  onExitPlanMode?: ExecutorOptions["onExitPlanMode"];
  onPlanModeChange?: (active: boolean) => void;
  onAskUser?: ExecutorOptions["onAskUser"];
  /** 0 = main chat, >=1 = subagent (no nested spawn). */
  agentDepth?: number;
  subagentHost?: ExecutorOptions["subagentHost"];
  /** Latest user text for B1 tool-pack selection. */
  userTextForTools?: string;
  /** Preselected tools; if omitted, selected from userText + perms. */
  tools?: ToolDefinition[];
  /** When false, web_search/web_fetch omitted (default true). */
  allowWeb?: boolean;
  /** Extra tools (e.g. MCP) merged into the tool list. */
  extraTools?: ToolDefinition[];
  /** Call MCP-encoded tools (mcp__server__tool). */
  callMcpTool?: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ ok: boolean; content: string; summary: string }>;
  confirm?: ConfirmFn;
  onBeforeWrite?: (info: {
    abs: string;
    rel: string;
    previousContent: string | null;
  }) => void;
  onDelta: (text: string) => void;
  onReasoning?: (text: string) => void;
  onTool?: (event: ToolRunEvent) => void;
  /**
   * Timeline phase markers for Claude Code–style UI:
   * - tool_calls_started: model began emitting tools → close current thinking
   * - tools_done: all tools in this step finished → next reasoning is a new block
   * - step_done: plain-text step finished
   */
  onPhase?: (phase: AgentPhase) => void;
  /** Grok Build–style status: fires at the start of each agent loop step (1-based). */
  onStep?: (step: number, maxSteps: number) => void;
  /** Ground-truth usage from Grok stream (prompt_tokens) — for local tokenizer calibration. */
  onUsage?: (usage: ChatUsage) => void;
}

export type AgentPhase =
  | { type: "tool_calls_started"; step: number }
  | { type: "tools_done"; step: number }
  | { type: "step_done"; step: number };

/** One interleaved slice of an assistant turn (for session restore). */
export type AgentTimelineItem =
  | { kind: "thinking"; text: string }
  | {
      kind: "tool";
      id: string;
      name: string;
      args: Record<string, unknown>;
      status: "ok" | "error";
      summary?: string;
      diff?: ToolRunEvent["diff"];
      preview?: ToolRunEvent["preview"];
    }
  | { kind: "content"; text: string };

export interface AgentLoopResult {
  /** Final assistant text (last non-tool turn content). */
  finalText: string;
  /** Messages to append to history after the user message (assistant/tool…). */
  newMessages: ChatMessage[];
  /** All reasoning text concatenated (legacy / search). */
  reasoning: string;
  /** Ordered UI timeline: thinking → tools → thinking → content … */
  timeline: AgentTimelineItem[];
  steps: number;
  /** Last reported API usage (if any step returned it). */
  lastUsage?: ChatUsage;
}

/**
 * Run chat with optional tool loop until the model returns plain text or max steps.
 */
export async function runAgentLoop(
  options: AgentLoopOptions
): Promise<AgentLoopResult> {
  const maxSteps = options.maxSteps ?? 192;
  const working: ChatMessage[] = [...options.messages];
  const newMessages: ChatMessage[] = [];
  const timeline: AgentTimelineItem[] = [];
  let finalText = "";
  let reasoning = "";
  let steps = 0;

  // Mutable plan mode — exit_plan_mode approve flips this mid-loop
  let planModeActive = Boolean(options.planMode);

  const rebuildTools = (): {
    packs: ToolPack[];
    tools: ToolDefinition[] | undefined;
  } => {
    if (!options.toolsEnabled) {
      return { packs: [], tools: undefined };
    }
    const depth = options.agentDepth ?? 0;
    const selected = selectTools({
      userText: options.userTextForTools || "",
      allowRead: options.allowRead,
      allowWrite: planModeActive ? false : options.allowWrite,
      allowTerminal: planModeActive ? false : options.allowTerminal,
      allowWeb: options.allowWeb !== false,
      planMode: planModeActive,
      allowSubagents: depth === 0 && !planModeActive,
    });
    let nextTools = selected.tools.length ? selected.tools : GROKCODE_TOOLS;
    if (depth > 0) {
      // Nested agents: no orchestration tools (scratchpad may be injected by runner)
      nextTools = nextTools.filter(
        (t) =>
          t.function.name !== "spawn_subagent" &&
          t.function.name !== "spawn_subagents" &&
          t.function.name !== "get_subagent_output" &&
          t.function.name !== "wait_subagents" &&
          t.function.name !== "cancel_subagent" &&
          t.function.name !== "list_subagents"
      );
    }
    // MCP: allow in plan mode for research (tools may still write remotely — best-effort)
    if (options.extraTools?.length) {
      nextTools = [...nextTools, ...options.extraTools];
    } else {
      try {
        const mcpTools = getMcpManager().getToolDefinitions();
        if (mcpTools.length) {
          nextTools = [...nextTools, ...mcpTools];
        }
      } catch {
        // mcp not ready
      }
    }
    return { packs: selected.packs, tools: nextTools };
  };

  // B1: start with intent-selected packs (or explicit tools / full set)
  let packs: ToolPack[] = ["core", "edit"];
  let tools: ToolDefinition[] | undefined;
  if (!options.toolsEnabled) {
    tools = undefined;
  } else if (options.tools?.length && !planModeActive) {
    tools = options.tools;
    if (options.extraTools?.length) {
      tools = [...tools, ...options.extraTools];
    }
  } else {
    const rebuilt = rebuildTools();
    tools = rebuilt.tools;
    packs = rebuilt.packs;
  }
  const toolNameSet = () => new Set((tools || []).map((t) => t.function.name));
  let lastUsage: ChatUsage | undefined;

  while (steps < maxSteps) {
    steps += 1;
    options.onStep?.(steps, maxSteps);
    if (options.signal?.aborted) {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      throw err;
    }

    let stepReasoning = "";
    let toolCallsStarted = false;

    const result: StreamChatResult = await streamChat({
      baseUrl: options.baseUrl,
      token: options.token,
      model: options.model,
      messages: working,
      tools,
      reasoningEffort: options.reasoningEffort,
      signal: options.signal,
      onDelta: options.onDelta,
      onReasoning: (t) => {
        stepReasoning += t;
        reasoning += t;
        options.onReasoning?.(t);
      },
      onToolCallsStarted: () => {
        if (toolCallsStarted) {
          return;
        }
        toolCallsStarted = true;
        // Close thinking as soon as tools appear mid-stream (Claude Code style)
        if (stepReasoning.trim()) {
          timeline.push({ kind: "thinking", text: stepReasoning });
          stepReasoning = "";
        }
        options.onPhase?.({ type: "tool_calls_started", step: steps });
      },
    });

    if (result.usage) {
      lastUsage = result.usage;
      options.onUsage?.(result.usage);
    }

    const hasTools = result.toolCalls.length > 0;

    // Flush any reasoning that wasn't closed by early tool signal
    if (stepReasoning.trim()) {
      timeline.push({ kind: "thinking", text: stepReasoning });
      stepReasoning = "";
    } else if (!toolCallsStarted && reasoning && !hasTools) {
      // no-op: already pushed or empty
    }

    // If tools were in the result but stream never sent deltas early, still phase
    if (hasTools && !toolCallsStarted) {
      options.onPhase?.({ type: "tool_calls_started", step: steps });
    }

    if (!hasTools) {
      finalText = result.content;
      if (result.content) {
        timeline.push({ kind: "content", text: result.content });
      }
      const assistantMsg: ChatMessage = {
        role: "assistant",
        content: result.content || "",
      };
      working.push(assistantMsg);
      newMessages.push(assistantMsg);
      options.onPhase?.({ type: "step_done", step: steps });
      break;
    }

    // Assistant requested tools
    const assistantMsg: ChatMessage = {
      role: "assistant",
      content: result.content || null,
      tool_calls: result.toolCalls,
    };
    working.push(assistantMsg);
    newMessages.push(assistantMsg);

    // Pre-tool content is rare; keep as content segment before tools if present
    if (result.content?.trim()) {
      timeline.push({ kind: "content", text: result.content });
      finalText = result.content;
    }

    // B1: if model called a tool outside current packs, expand packs for next steps
    const available = toolNameSet();
    for (const call of result.toolCalls) {
      const name = call.function.name;
      if (!available.has(name)) {
        const expanded = expandPacksForMissingTool(packs, name, {
          allowWrite: planModeActive ? false : options.allowWrite,
          allowTerminal: planModeActive ? false : options.allowTerminal,
          allowWeb: options.allowWeb !== false,
          planMode: planModeActive,
        });
        if (expanded) {
          packs = expanded;
          const rebuilt = rebuildTools();
          tools = rebuilt.tools;
          packs = rebuilt.packs;
        }
      }
    }

    for (const call of result.toolCalls) {
      const prevPlan = planModeActive;
      await runOneTool(
        call,
        {
          ...options,
          planMode: planModeActive,
          allowWrite: planModeActive ? false : options.allowWrite,
          allowTerminal: planModeActive ? false : options.allowTerminal,
          onPlanModeChange: (active) => {
            planModeActive = active;
            options.onPlanModeChange?.(active);
            if (!active) {
              const rebuilt = rebuildTools();
              tools = rebuilt.tools;
              packs = rebuilt.packs;
            }
          },
        },
        working,
        newMessages,
        timeline
      );
      // If plan was approved mid-tool, tools already rebuilt
      if (prevPlan && !planModeActive) {
        const rebuilt = rebuildTools();
        tools = rebuilt.tools;
        packs = rebuilt.packs;
      }
    }

    // Shrink older tool payloads in-place so multi-step loops stay in budget (A4).
    const shrunkWorking = shrinkWorkingToolHistory(working, {
      keepRecentTools: 2,
      maxChars: 6_000,
      oldMaxChars: 300,
    });
    // Mutate arrays in place (same object refs for trailing messages where unchanged)
    working.length = 0;
    working.push(...shrunkWorking);
    // Mirror shrink onto newMessages by tool_call_id
    const byId = new Map<string, string>();
    for (const m of working) {
      if (m.role === "tool") {
        byId.set(m.tool_call_id, m.content);
      }
    }
    for (let i = 0; i < newMessages.length; i++) {
      const m = newMessages[i];
      if (m && m.role === "tool" && byId.has(m.tool_call_id)) {
        const content = byId.get(m.tool_call_id);
        if (content !== undefined && content !== m.content) {
          newMessages[i] = { ...m, content };
        }
      }
    }

    // After tools finish, next reasoning must open a NEW thought block
    options.onPhase?.({ type: "tools_done", step: steps });
  }

  if (steps >= maxSteps && !finalText) {
    finalText =
      finalText ||
      "(Stopped: max tool steps reached. Ask me to continue if needed.)";
    const stopMsg: ChatMessage = {
      role: "assistant",
      content: finalText,
    };
    // Only add if last message wasn't already plain assistant text
    const last = newMessages[newMessages.length - 1];
    if (
      !last ||
      last.role !== "assistant" ||
      (last.role === "assistant" && last.tool_calls?.length)
    ) {
      working.push(stopMsg);
      newMessages.push(stopMsg);
      timeline.push({ kind: "content", text: finalText });
    }
  }

  // on_stop hooks (fire-and-forget errors swallowed)
  try {
    await runOnStopHooks(
      steps >= maxSteps ? "max_steps" : "turn_complete",
      options.sessionId
    );
  } catch {
    /* ignore */
  }

  return { finalText, newMessages, reasoning, timeline, steps, lastUsage };
}

async function runOneTool(
  call: ToolCall,
  options: AgentLoopOptions,
  working: ChatMessage[],
  newMessages: ChatMessage[],
  timeline: AgentTimelineItem[]
): Promise<void> {
  const name = call.function.name;
  const args = parseToolArgsJson(call.function.arguments);
  options.onTool?.({
    id: call.id,
    name,
    args,
    status: "running",
  });

  let exec: import("./types").ToolExecResult;

  // pre_tool hooks can block
  try {
    const pre = await runPreToolHooks(name, args, options.sessionId);
    if (pre.blocked) {
      exec = {
        ok: false,
        content: `Error: blocked by pre_tool hook\n${pre.messages.join("\n")}`,
        summary: "blocked by hook",
      };
      options.onTool?.({
        id: call.id,
        name,
        args,
        status: "error",
        summary: exec.summary,
      });
      const toolMsgBlocked: ChatMessage = {
        role: "tool",
        tool_call_id: call.id,
        content: exec.content,
      };
      working.push(toolMsgBlocked);
      newMessages.push(toolMsgBlocked);
      timeline.push({
        kind: "tool",
        id: call.id,
        name,
        args,
        status: "error",
        summary: exec.summary,
      });
      return;
    }
  } catch {
    /* ignore hook errors */
  }

  if (isMcpToolName(name)) {
    // Mid-run prompt for MCP tools not on allowlist (Claude Code style).
    // Re-read disk so "Always allow" applies to later tools in the same turn.
    const permsNow = loadPermissions();
    const mcpAllowed = [
      ...(permsNow.allowedMcp || []),
      ...(permsNow.allowedTools || []),
      ...(options.allowedMcp || []),
      ...(options.allowedTools || []),
    ];
    // Bypass / Accept-edits with confirmMcp false skips; also honor live mode
    const liveConfirmMcp =
      options.confirmMcp &&
      permsNow.permissionMode !== "bypass";
    if (
      liveConfirmMcp &&
      options.confirm &&
      !isAllowlisted(name, mcpAllowed)
    ) {
      const allowed = await options.confirm({
        kind: "mcp",
        tool: name,
        title: "MCP tool",
        target: name,
        offerAlways: true,
        alwaysPattern: name,
        alwaysList: "mcp",
        detail: `Call ${name}\n\nArgs:\n${JSON.stringify(args, null, 2).slice(0, 2000)}`,
      });
      if (!allowed) {
        exec = {
          ok: false,
          content: "Error: User denied MCP tool",
          summary: "Denied by user",
        };
        options.onTool?.({
          id: call.id,
          name,
          args,
          status: "error",
          summary: "Denied by user",
        });
        timeline.push({
          kind: "tool",
          id: call.id,
          name,
          args,
          status: "error",
          summary: "Denied by user",
        });
        const denyMsg: ChatMessage = {
          role: "tool",
          tool_call_id: call.id,
          name,
          content: "Error: User denied MCP tool",
        };
        working.push(denyMsg);
        newMessages.push(denyMsg);
        return;
      }
    }
    const callMcp =
      options.callMcpTool ||
      ((n, a) => getMcpManager().callTool(n, a));
    try {
      const r = await callMcp(name, args);
      exec = {
        ok: true,
        content: r.content,
        summary: r.summary,
        preview: {
          kind: "text",
          content: r.content.slice(0, 12_000),
        },
      };
      // Preserve ok flag from MCP
      if (!r.ok) {
        exec.ok = false;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      exec = {
        ok: false,
        content: `Error: ${msg}`,
        summary: msg,
      };
    }
  } else {
    exec = await executeTool(name, call.function.arguments, {
      allowRead: options.allowRead,
      allowWrite: options.allowWrite,
      allowTerminal: options.allowTerminal,
      confirmWrite: options.confirmWrite,
      confirmTerminal: options.confirmTerminal,
      allowedTools: options.allowedTools,
      allowedShell: options.allowedShell,
      confirm: options.confirm,
      onBeforeWrite: options.onBeforeWrite,
      planMode: options.planMode,
      sessionId: options.sessionId,
      onExitPlanMode: options.onExitPlanMode,
      onPlanModeChange: options.onPlanModeChange,
      onAskUser: options.onAskUser,
      subagentHost: options.subagentHost,
      agentDepth: options.agentDepth ?? 0,
    });
  }

  options.onTool?.({
    id: call.id,
    name,
    args,
    status: exec.ok ? "ok" : "error",
    summary: exec.summary,
    diff: exec.diff,
    preview: exec.preview,
  });

  timeline.push({
    kind: "tool",
    id: call.id,
    name,
    args,
    status: exec.ok ? "ok" : "error",
    summary: exec.summary,
    diff: exec.diff,
    preview: exec.preview,
  });

  const toolMsg: ChatMessage = {
    role: "tool",
    tool_call_id: call.id,
    name,
    content: exec.content,
  };
  working.push(toolMsg);
  newMessages.push(toolMsg);
}
