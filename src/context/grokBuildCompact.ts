import * as fs from "fs";
import * as path from "path";
import {
  completeChat,
  contentToPlainText,
  type ChatMessage,
  XaiClientError,
} from "../api/xaiClient";
import { sessionCompactionDir, ensureGrokcodeHome } from "../config/paths";
import type { TokenizeAuth } from "../api/tokenizer";
import {
  buildExtractiveSummary,
  countMessagesTokensGrok,
  estimateMessagesTokens,
  estimateTokens,
  type ContextBudgetConfig,
  type PrepareHistoryResult,
} from "./contextBudget";
import { applyHistoryTiers } from "./historyTiers";

/**
 * Grok Build–style conversation compaction:
 * - Tool-result pruning (soft trim / hard clear by turn age)
 * - LLM structured summary (9-section brief)
 * - Optional focus from `/compact keep …`
 * - Segment archive under ~/.grok/grokcode/sessions/<id>/compaction/
 */

const COMPACT_SYSTEM = `You are a conversation compaction engine for GrokCode (a VS Code coding agent).
Compress the conversation into a structured brief that preserves ALL critical state needed to continue coding work.
Drop verbose tool dumps, repeated file contents, and chit-chat. Keep decisions, paths, errors, pending tasks, and user constraints.

Output ONLY the summary using this exact skeleton (fill every section; use "None" if empty):

Summary:
1. Primary Request and Intent:
2. Key Technical Concepts:
3. Files and Code Sections:
4. Errors and Fixes:
5. Problem Solving:
6. All User Messages: (concise list of what the user asked, in order)
7. Pending Tasks:
8. Current Work:
9. Optional Next Step:

Rules:
- Be specific: real file paths, function names, error messages, settings keys.
- Prefer facts over narration. No markdown fences around the whole summary.
- If User focus is provided, prioritize preserving that information.
- Do not invent files, commits, or results that did not appear in the conversation.`;

export interface GrokBuildCompactOptions {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  config: ContextBudgetConfig;
  /** Tokens outside history (system + tool defs + pending user). */
  overheadTokens?: number;
  force?: boolean;
  /** From `/compact keep the auth details` */
  userFocus?: string;
  sessionId?: string;
  signal?: AbortSignal;
  /** Prefer a smaller/faster model for compact; defaults to session model. */
  compactModel?: string;
}

/**
 * Grok Build pruning for tool results by turn age.
 * A "turn" ≈ one user message boundary (messages after the Nth-from-last user).
 */
export function pruneToolResultsGrokBuild(
  messages: ChatMessage[],
  config: ContextBudgetConfig
): { messages: ChatMessage[]; pruned: number } {
  if (!config.pruningEnabled || messages.length === 0) {
    return { messages, pruned: 0 };
  }

  // Assign turn index: increments on each user message (non-summary)
  let turn = 0;
  const turnOf: number[] = new Array(messages.length).fill(0);
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m) {
      continue;
    }
    if (
      m.role === "user" &&
      !(
        typeof m.content === "string" &&
        m.content.startsWith("[Conversation summary")
      ) &&
      !(
        typeof m.content === "string" &&
        m.content.startsWith("[GrokCode compact")
      ) &&
      !(
        typeof m.content === "string" &&
        m.content.startsWith("[GrokCode warm")
      )
    ) {
      turn += 1;
    }
    turnOf[i] = turn;
  }
  const maxTurn = turn;
  const keepFromTurn = Math.max(0, maxTurn - config.keepLastNTurns + 1);
  const hardClearBeforeTurn = Math.max(
    0,
    maxTurn - config.hardClearAgeTurns + 1
  );

  let pruned = 0;
  const out = messages.map((m, i) => {
    if (m.role !== "tool") {
      return m;
    }
    const t = turnOf[i] ?? 0;
    const content = m.content || "";

    // Recent turns: keep full
    if (t >= keepFromTurn) {
      return m;
    }

    // Very old: hard clear
    if (t < hardClearBeforeTurn) {
      pruned += 1;
      return {
        ...m,
        content: `[tool result cleared — age ${maxTurn - t} turns; re-run tool if needed]`,
      };
    }

    // Soft trim
    if (content.length > config.softTrimThreshold) {
      pruned += 1;
      const head = content.slice(0, config.softTrimHead);
      const tail = content.slice(-config.softTrimTail);
      const omitted = content.length - head.length - tail.length;
      return {
        ...m,
        content:
          head +
          `\n\n…[soft-trimmed ${omitted} chars — re-read with tools if needed]…\n\n` +
          tail,
      };
    }
    return m;
  });

  return { messages: out, pruned };
}

function historyToCompactableText(messages: ChatMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.role === "system") {
      continue;
    }
    if (m.role === "user") {
      parts.push(`### User\n${contentToPlainText(m.content)}`);
    } else if (m.role === "assistant") {
      const text = typeof m.content === "string" ? m.content : "";
      const tools = m.tool_calls?.length
        ? `\n[tool_calls: ${m.tool_calls.map((c) => c.function.name).join(", ")}]`
        : "";
      // Cap huge assistant payloads in the compact request itself
      const body =
        text.length > 8_000
          ? text.slice(0, 8_000) + "\n…[truncated for compact request]"
          : text;
      parts.push(`### Assistant${tools}\n${body || "(tool-only)"}`);
    } else if (m.role === "tool") {
      const body = (m.content || "").slice(0, 2_000);
      const more =
        (m.content || "").length > 2_000
          ? `\n…[+${(m.content || "").length - 2_000} chars]`
          : "";
      parts.push(`### Tool ${m.name || "tool"}\n${body}${more}`);
    }
  }
  let text = parts.join("\n\n");
  // Hard cap compact input (~120k chars ≈ 30k tokens) so compact itself fits
  const max = 120_000;
  if (text.length > max) {
    text =
      text.slice(0, Math.floor(max * 0.55)) +
      "\n\n…[middle of conversation omitted for compact request]…\n\n" +
      text.slice(-Math.floor(max * 0.4));
  }
  return text;
}

function buildCompactUserPrompt(
  transcript: string,
  userFocus?: string
): string {
  const focus = (userFocus || "").trim();
  const focusBlock = focus
    ? `\n\nUser focus (prioritize preserving this):\n${focus}`
    : "";
  return (
    `Compress the following agent conversation into the required Summary skeleton.${focusBlock}\n\n` +
    `--- CONVERSATION ---\n${transcript}\n--- END ---`
  );
}

function wrapSummaryMessage(summary: string, meta: string): ChatMessage {
  const body = summary.trim().startsWith("Summary:")
    ? summary.trim()
    : `Summary:\n${summary.trim()}`;
  return {
    role: "user",
    content:
      `[GrokCode compact — ${meta}]\n` +
      `The following is a lossy compaction of earlier turns. Re-read files with tools; do not invent omitted code.\n\n` +
      body,
  };
}

function isCompactUserMessage(msg: ChatMessage): boolean {
  return (
    msg.role === "user" &&
    typeof msg.content === "string" &&
    (msg.content.startsWith("[GrokCode compact") ||
      msg.content.startsWith("[GrokCode warm") ||
      msg.content.startsWith("[Conversation summary"))
  );
}

/**
 * Keep a small recent tail of messages after the summary (Grok Build keeps
 * working memory; we keep last N *real* user turns as raw messages).
 * Prior compact summary blobs do not count toward keepUserTurns.
 */
function takeRecentTail(
  messages: ChatMessage[],
  keepUserTurns: number
): ChatMessage[] {
  if (keepUserTurns <= 0 || messages.length === 0) {
    return [];
  }
  let users = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === "user" && !isCompactUserMessage(m)) {
      users += 1;
      start = i;
      if (users >= keepUserTurns) {
        break;
      }
    }
  }
  if (users === 0) {
    return [];
  }
  // Avoid starting mid tool-result chain
  while (start > 0 && messages[start]?.role === "tool") {
    start -= 1;
  }
  // Prefer not to start on a prior compact blob
  while (start < messages.length) {
    const at = messages[start];
    if (!at || !isCompactUserMessage(at)) {
      break;
    }
    start += 1;
  }
  return messages.slice(start);
}

/**
 * Avoid back-to-back user messages (summary + first tail user), which some
 * chat APIs handle poorly. Insert a short assistant bridge when needed.
 */
function withAssistantBridge(
  summaryMsg: ChatMessage,
  tail: ChatMessage[]
): ChatMessage[] {
  if (tail.length === 0) {
    return [summaryMsg];
  }
  if (tail[0]?.role === "user") {
    return [
      summaryMsg,
      {
        role: "assistant",
        content:
          "Acknowledged compacted context. Continuing from the summary and recent turns.",
      },
      ...tail,
    ];
  }
  return [summaryMsg, ...tail];
}

export function saveCompactionSegment(opts: {
  sessionId: string;
  summary: string;
  messages: ChatMessage[];
  trigger: "auto" | "manual";
  focus?: string;
}): string | undefined {
  try {
    ensureGrokcodeHome();
    const dir = sessionCompactionDir(opts.sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const existing = fs
      .readdirSync(dir)
      .filter((f) => /^segment_\d+\.md$/i.test(f));
    const nextIdx = existing.length;
    const name = `segment_${String(nextIdx).padStart(3, "0")}.md`;
    const file = path.join(dir, name);
    const stats = {
      messages: opts.messages.length,
      tools: opts.messages.filter((m) => m.role === "tool").length,
      users: opts.messages.filter((m) => m.role === "user").length,
    };
    const body = [
      `# HISTORICAL -- DO NOT EDIT`,
      `# GrokCode compaction segment ${String(nextIdx).padStart(3, "0")} (${opts.trigger})`,
      ``,
      `## Segment metadata`,
      `- Index: ${String(nextIdx).padStart(3, "0")}`,
      `- Timestamp: ${new Date().toISOString()}`,
      `- Trigger: ${opts.trigger}`,
      `- Messages: ${stats.messages} (user=${stats.users}, tool=${stats.tools})`,
      opts.focus ? `- User focus: ${opts.focus}` : ``,
      ``,
      `## Summary (curated by compaction step)`,
      ``,
      opts.summary.trim(),
      ``,
    ]
      .filter((l) => l !== undefined)
      .join("\n");
    fs.writeFileSync(file, body, "utf8");

    // Update INDEX.md
    const indexPath = path.join(dir, "INDEX.md");
    let index = `# Compaction Segment Index\n\n| Segment | File | Messages | Trigger |\n|---|---|---|---|\n`;
    if (fs.existsSync(indexPath)) {
      index = fs.readFileSync(indexPath, "utf8");
      if (!index.includes("| Segment |")) {
        index =
          `# Compaction Segment Index\n\n| Segment | File | Messages | Trigger |\n|---|---|---|---|\n` +
          index;
      }
    }
    index +=
      `| ${String(nextIdx).padStart(3, "0")} | ${name} | ${stats.messages} | ${opts.trigger} |\n`;
    fs.writeFileSync(indexPath, index, "utf8");
    return file;
  } catch {
    return undefined;
  }
}

/**
 * Run Grok Build–style prepare: prune tools, maybe LLM-compact.
 */
export async function prepareApiHistoryGrokBuild(
  options: GrokBuildCompactOptions
): Promise<PrepareHistoryResult & { method: "none" | "prune" | "llm" | "extractive" }> {
  const config = options.config;
  const overhead = Math.max(0, options.overheadTokens ?? 0);
  const threshold = resolveThreshold(config);

  // Prefer official Grok tokenizer (/v1/tokenize-text); fallback chars/4
  const tokAuth: TokenizeAuth | undefined = options.token
    ? {
        baseUrl: options.baseUrl,
        token: options.token,
        model: options.model,
        signal: options.signal,
      }
    : undefined;

  async function countMsgs(
    msgs: ChatMessage[]
  ): Promise<{
    count: number;
    source: "api" | "local" | "local-calibrated" | "fallback" | "mixed";
  }> {
    try {
      // Local first (Grok Build). Use API every Nth compact or when forced for refine.
      return await countMessagesTokensGrok(msgs, tokAuth, {
        preferLocal: true,
      });
    } catch {
      return {
        count: estimateMessagesTokens(msgs),
        source: "fallback",
      };
    }
  }

  const before = await countMsgs(options.messages);
  const tokensBefore = before.count;
  const usageBefore = tokensBefore + overhead;
  let tokenSource:
    | "api"
    | "local"
    | "local-calibrated"
    | "fallback"
    | "mixed" = before.source;

  // 1) Always prune tool results (Grok Build pruning)
  const pruned = pruneToolResultsGrokBuild(options.messages, config);
  let working = pruned.messages;
  let toolsShrunk = pruned.pruned;

  // 1b) C3: hot / warm / cold tiering (extractive warm collapse under threshold)
  const tiered = applyHistoryTiers(working, config, {
    force: Boolean(options.force),
  });
  if (tiered.collapsed) {
    working = tiered.messages;
    toolsShrunk += tiered.coldDropped > 0 ? 1 : 0;
  }

  const mid = await countMsgs(working);
  let tokensMid = mid.count;
  let usageMid = tokensMid + overhead;
  if (mid.source !== tokenSource) {
    tokenSource = "mixed";
  }

  const shouldCompact =
    Boolean(options.force) ||
    (config.autoCompact && usageMid >= threshold);

  if (!shouldCompact) {
    return {
      messages: working,
      tokensBefore,
      tokensAfter: tokensMid,
      usageBefore,
      usageAfter: usageMid,
      threshold,
      contextWindowTokens: config.contextWindowTokens,
      toolsShrunk,
      compacted: false,
      summaryChars: 0,
      method:
        tiered.method === "extractive_warm"
          ? "prune"
          : toolsShrunk > 0
            ? "prune"
            : "none",
      tokenSource,
    };
  }

  // Too little history for a meaningful compact (auto only)
  if (working.length < 3 && tokensMid < 1_500 && !options.force) {
    return {
      messages: working,
      tokensBefore,
      tokensAfter: tokensMid,
      usageBefore,
      usageAfter: usageMid,
      threshold,
      contextWindowTokens: config.contextWindowTokens,
      toolsShrunk,
      compacted: false,
      summaryChars: 0,
      method: toolsShrunk > 0 ? "prune" : "none",
      tokenSource,
    };
  }

  // Already just a compact blob (+ tiny tail): skip re-LLM on empty work
  const working0 = working[0];
  const onlyCompact =
    working0 !== undefined &&
    isCompactUserMessage(working0) &&
    working.length <= 4 &&
    tokensMid < 4_000;
  if (onlyCompact && !options.userFocus) {
    return {
      messages: working,
      tokensBefore,
      tokensAfter: tokensMid,
      usageBefore,
      usageAfter: usageMid,
      threshold,
      contextWindowTokens: config.contextWindowTokens,
      toolsShrunk,
      compacted: false,
      summaryChars: 0,
      method: toolsShrunk > 0 ? "prune" : "none",
      tokenSource,
    };
  }

  // 2) LLM compact (primary). Fall back to extractive on failure.
  let summaryText = "";
  let method: "llm" | "extractive" = "llm";
  try {
    summaryText = await llmCompactSummary({
      baseUrl: options.baseUrl,
      token: options.token,
      model: options.compactModel || options.model,
      messages: working,
      userFocus: options.userFocus,
      signal: options.signal,
    });
  } catch (e) {
    method = "extractive";
    summaryText =
      "Summary:\n" +
      buildExtractiveSummary(working) +
      (e instanceof Error
        ? `\n\n(Note: LLM compact failed: ${e.message}; used extractive fallback.)`
        : "\n\n(Note: LLM compact failed; used extractive fallback.)");
  }

  const meta = `${new Date().toISOString().slice(0, 19)}Z · ${method}`;
  const summaryMsg = wrapSummaryMessage(summaryText, meta);
  const tail = takeRecentTail(working, config.keepRecentUserTurns);
  let next: ChatMessage[] = withAssistantBridge(summaryMsg, tail);

  // Re-prune tail tools (summary/bridge are not tools)
  const rePrune = pruneToolResultsGrokBuild(next, config);
  next = rePrune.messages;
  toolsShrunk += rePrune.pruned;

  let after = await countMsgs(next);
  let tokensAfter = after.count;
  let usageAfter = tokensAfter + overhead;
  if (after.source !== "api") {
    tokenSource = tokenSource === "api" ? "mixed" : after.source;
  }

  // If still over threshold, drop tail (keep summary + optional bridge only)
  if (usageAfter >= threshold && tail.length > 0) {
    next = [summaryMsg];
    after = await countMsgs(next);
    tokensAfter = after.count;
    usageAfter = tokensAfter + overhead;
  }

  // Archive segment (best-effort)
  if (options.sessionId) {
    saveCompactionSegment({
      sessionId: options.sessionId,
      summary: summaryText,
      messages: options.messages,
      trigger: options.force ? "manual" : "auto",
      focus: options.userFocus,
    });
  }

  return {
    messages: next,
    tokensBefore,
    tokensAfter,
    usageBefore,
    usageAfter,
    threshold,
    contextWindowTokens: config.contextWindowTokens,
    toolsShrunk,
    compacted: true,
    summaryChars: summaryText.length,
    method,
    tokenSource,
  };
}

async function llmCompactSummary(opts: {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  userFocus?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const transcript = historyToCompactableText(opts.messages);
  const { content } = await completeChat({
    baseUrl: opts.baseUrl,
    token: opts.token,
    model: opts.model,
    maxTokens: 4_096,
    temperature: 0.2,
    signal: opts.signal,
    messages: [
      { role: "system", content: COMPACT_SYSTEM },
      {
        role: "user",
        content: buildCompactUserPrompt(transcript, opts.userFocus),
      },
    ],
  });
  const text = content.trim();
  if (text.length < 40) {
    throw new XaiClientError("Compact summary too short");
  }
  // Bound summary size stored in history
  if (text.length > 12_000) {
    return text.slice(0, 12_000) + "\n…[summary truncated]";
  }
  return text;
}

function resolveThreshold(config: ContextBudgetConfig): number {
  const window = Math.max(8_000, config.contextWindowTokens || 128_000);
  if (config.compactThresholdOverride > 0) {
    return Math.min(
      window - 1_000,
      Math.max(4_000, config.compactThresholdOverride)
    );
  }
  const pct = Math.min(99, Math.max(1, config.autoCompactThresholdPercent || 85));
  return Math.min(window - 1_000, Math.max(4_000, Math.floor((window * pct) / 100)));
}

export function estimateCompactOverhead(
  systemPrompt: string,
  toolDefsTokens = 2_500
): number {
  return estimateTokens(systemPrompt || "") + toolDefsTokens;
}
