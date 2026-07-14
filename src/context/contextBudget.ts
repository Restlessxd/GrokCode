import {
  contentToPlainText,
  estimateContentTokens,
  type ChatMessage,
} from "../api/xaiClient";
import {
  countChatMessagesTokens,
  estimateTokensFallback,
  type TokenizeAuth,
} from "../api/tokenizer";

/**
 * Context budget helpers for GrokCode.
 *
 * Compact policy follows **Grok Build**:
 * - Auto-compact at `autoCompactThresholdPercent` of the model context window (default 85%).
 * - LLM structured summary + tool pruning live in `grokBuildCompact.ts`.
 * - Token counts prefer official xAI `/v1/tokenize-text` (Grok tokenizer).
 */

export interface ContextBudgetConfig {
  /** Model context window size in tokens. */
  contextWindowTokens: number;
  /**
   * Auto-compact when usage ≥ this % of the context window (Grok Build default 85).
   */
  autoCompactThresholdPercent: number;
  /** Auto-run compact when over threshold. */
  autoCompact: boolean;
  /**
   * Absolute compact threshold override in tokens. 0 = use percent of window.
   */
  compactThresholdOverride: number;
  /** Keep this many most recent user turns as raw messages after compact. */
  keepRecentUserTurns: number;
  /** Grok Build–style tool pruning */
  pruningEnabled: boolean;
  keepLastNTurns: number;
  softTrimThreshold: number;
  softTrimHead: number;
  softTrimTail: number;
  hardClearAgeTurns: number;
}

export const DEFAULT_CONTEXT_BUDGET: ContextBudgetConfig = {
  contextWindowTokens: 128_000,
  /** A6: compact earlier than Grok Build default 85 → 75. */
  autoCompactThresholdPercent: 75,
  autoCompact: true,
  compactThresholdOverride: 0,
  keepRecentUserTurns: 2,
  pruningEnabled: true,
  /** A4: tighter tool-result retention */
  keepLastNTurns: 2,
  softTrimThreshold: 2_500,
  softTrimHead: 800,
  softTrimTail: 800,
  hardClearAgeTurns: 6,
};

export interface PrepareHistoryResult {
  messages: ChatMessage[];
  tokensBefore: number;
  tokensAfter: number;
  usageBefore: number;
  usageAfter: number;
  threshold: number;
  contextWindowTokens: number;
  toolsShrunk: number;
  compacted: boolean;
  summaryChars: number;
  /** How history tokens were counted. */
  tokenSource?: "api" | "local" | "local-calibrated" | "fallback" | "mixed";
}

export interface PrepareHistoryOptions {
  forceCompact?: boolean;
  overheadTokens?: number;
  userFocus?: string;
}

/**
 * Grok Build threshold: floor(window * percent / 100), or absolute override.
 */
export function resolveAutocompactThreshold(
  config: Pick<
    ContextBudgetConfig,
    | "contextWindowTokens"
    | "autoCompactThresholdPercent"
    | "compactThresholdOverride"
  >
): number {
  const window = Math.max(8_000, config.contextWindowTokens || 128_000);

  if (config.compactThresholdOverride > 0) {
    return Math.min(
      window - 1_000,
      Math.max(4_000, config.compactThresholdOverride)
    );
  }

  const pct = Math.min(
    99,
    Math.max(1, config.autoCompactThresholdPercent || 85)
  );
  return Math.min(
    window - 1_000,
    Math.max(4_000, Math.floor((window * pct) / 100))
  );
}

/**
 * Local fallback estimate (chars/4). Prefer `countMessagesTokensGrok` when
 * auth is available — that uses official Grok tokenize-text.
 */
export function estimateTokens(text: string): number {
  return estimateTokensFallback(text);
}

export function estimateMessageTokens(msg: ChatMessage): number {
  let n = 4; // framing
  if (msg.role === "assistant") {
    if (typeof msg.content === "string" && msg.content) {
      n += estimateTokens(msg.content);
    }
    if (msg.tool_calls?.length) {
      for (const tc of msg.tool_calls) {
        n += 4;
        n += estimateTokens(tc.function?.name || "");
        n += estimateTokens(tc.function?.arguments || "");
      }
    }
    return n;
  }
  if (msg.role === "tool") {
    n += estimateTokens(msg.name || "");
    n += estimateTokens(msg.content || "");
    return n;
  }
  n += estimateContentTokens(msg.content, estimateTokens);
  return n;
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += estimateMessageTokens(m);
  }
  return total + 3; // reply priming
}

/**
 * Token count for compact decisions.
 * Default: **local Grok-calibrated** (fast, Grok Build style).
 * Pass `preferLocal: false` to use official `/v1/tokenize-text`.
 */
export async function countMessagesTokensGrok(
  messages: ChatMessage[],
  auth: TokenizeAuth | undefined,
  opts?: { preferLocal?: boolean }
): Promise<{
  count: number;
  source: "api" | "local" | "local-calibrated" | "fallback" | "mixed";
}> {
  const r = await countChatMessagesTokens(messages, auth, {
    includeReplyPriming: true,
    // Compact preflight: local first (Grok Build). Periodic API refine optional.
    preferLocal: opts?.preferLocal !== false,
  });
  return { count: r.count, source: r.source };
}

/** Rough overhead when all tool packs are enabled (~10 tools). */
export const TOOL_DEFS_OVERHEAD_TOKENS = 2_500;

/** Estimate tool-def overhead from selected tool count (B1). */
export function estimateToolDefsOverhead(toolCount: number): number {
  if (toolCount <= 0) {
    return 0;
  }
  // ~180–220 tok per tool schema + framing
  return Math.min(2_500, 120 + toolCount * 200);
}

/**
 * Mid-loop: shrink older tool payloads so multi-step agent turns stay under window.
 * Defaults tightened (A4 spirit): keep 2 recent tools fuller; older stubbed hard.
 */
export function shrinkWorkingToolHistory(
  messages: ChatMessage[],
  opts?: { keepRecentTools?: number; maxChars?: number; oldMaxChars?: number }
): ChatMessage[] {
  const keep = opts?.keepRecentTools ?? 2;
  const maxChars = opts?.maxChars ?? 6_000;
  const oldMax = opts?.oldMaxChars ?? 300;
  const toolIdx: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "tool") {
      toolIdx.push(i);
    }
  }
  if (!toolIdx.length) {
    return messages;
  }
  const recent = new Set(toolIdx.slice(-keep));
  return messages.map((m, i) => {
    if (m.role !== "tool") {
      return m;
    }
    const limit = recent.has(i) ? maxChars : oldMax;
    const c = m.content || "";
    if (c.length <= limit) {
      return m;
    }
    const head = Math.max(100, Math.floor(limit * 0.7));
    const tail = Math.max(50, limit - head - 60);
    return {
      ...m,
      content:
        c.slice(0, head) +
        `\n\n…[truncated ${c.length - head - tail} chars]…\n\n` +
        c.slice(-tail),
    };
  });
}

function isCompactSummaryMessage(msg: ChatMessage): boolean {
  return (
    msg.role === "user" &&
    typeof msg.content === "string" &&
    (msg.content.startsWith("[Conversation summary") ||
      msg.content.startsWith("[GrokCode compact") ||
      msg.content.startsWith("[GrokCode warm"))
  );
}

/**
 * Extractive fallback when LLM compact fails (Grok Build always uses LLM;
 * we only use this offline / on API error).
 */
export function buildExtractiveSummary(messages: ChatMessage[]): string {
  const bullets: string[] = [];
  let userN = 0;
  let assistantN = 0;
  let toolN = 0;

  for (const m of messages) {
    if (isCompactSummaryMessage(m)) {
      const body = contentToPlainText(m.content)
        .replace(/^\[(?:Conversation summary|GrokCode compact)[^\]]*\]\s*/i, "")
        .trim()
        .slice(0, 2_000);
      if (body) {
        bullets.push(`(earlier compact) ${body}`);
      }
      continue;
    }
    if (m.role === "user") {
      userN += 1;
      const t = contentToPlainText(m.content).replace(/\s+/g, " ").trim();
      if (t) {
        bullets.push(`User: ${t.slice(0, 400)}${t.length > 400 ? "…" : ""}`);
      }
    } else if (m.role === "assistant") {
      assistantN += 1;
      const text = (typeof m.content === "string" ? m.content : "") || "";
      const t = text.replace(/\s+/g, " ").trim();
      if (t) {
        bullets.push(
          `Assistant: ${t.slice(0, 500)}${t.length > 500 ? "…" : ""}`
        );
      } else if (m.tool_calls?.length) {
        bullets.push(
          `Assistant called tools: ${m.tool_calls.map((c) => c.function.name).join(", ")}`
        );
      }
    } else if (m.role === "tool") {
      toolN += 1;
    }
  }

  const maxBullets = 28;
  let kept = bullets;
  if (bullets.length > maxBullets) {
    kept = [...bullets.slice(0, 8), "…", ...bullets.slice(-(maxBullets - 8))];
  }

  const lines = [
    `1. Primary Request and Intent: (see user messages below)`,
    `2. Key Technical Concepts: (see assistant notes)`,
    `3. Files and Code Sections: re-read with tools as needed`,
    `4. Errors and Fixes: see tool errors if any`,
    `5. Problem Solving: extractive fallback summary`,
    `6. All User Messages:`,
    ...kept.filter((b) => b.startsWith("User:")).map((b) => `   - ${b}`),
    `7. Pending Tasks: continue from latest user request`,
    `8. Current Work: last assistant notes`,
    `9. Optional Next Step: ask user or continue pending work`,
    ``,
    `Stats: ${userN} user · ${assistantN} assistant · ${toolN} tool messages.`,
    ``,
    `Highlights:`,
    ...kept.map((b) => `- ${b}`),
  ];
  let text = lines.join("\n");
  if (text.length > 8_000) {
    text = text.slice(0, 8_000) + "\n…[summary truncated]";
  }
  return text;
}

/**
 * Context left until auto-compact, 0–100 (Grok Build status style).
 */
export function contextLeftUntilCompactPct(
  usageTokens: number,
  threshold: number
): number {
  if (threshold <= 0) {
    return 0;
  }
  const left = Math.max(0, threshold - usageTokens);
  return Math.max(0, Math.min(100, Math.round((left / threshold) * 100)));
}

export function formatBudgetToast(
  result: PrepareHistoryResult & { method?: string }
): string {
  const win = result.contextWindowTokens;
  const th = result.threshold;
  const pct = win > 0 ? Math.round((th / win) * 100) : 0;
  const src =
    result.tokenSource === "api"
      ? "grok-api"
      : result.tokenSource === "local-calibrated"
        ? "local*"
        : result.tokenSource === "local"
          ? "local"
          : result.tokenSource === "mixed"
            ? "mixed"
            : result.tokenSource === "fallback"
              ? "est"
              : "tok";
  if (result.compacted) {
    const how = result.method ? ` via ${result.method}` : "";
    return (
      `compacted${how} ${result.usageBefore.toLocaleString()} → ${result.usageAfter.toLocaleString()} ${src}` +
      ` (threshold ${th.toLocaleString()} = ${pct}% of ${win.toLocaleString()})`
    );
  }
  if (result.toolsShrunk > 0) {
    const left = contextLeftUntilCompactPct(result.usageAfter, th);
    return (
      `pruned ${result.toolsShrunk} tool result(s) · ${result.usageAfter.toLocaleString()} ${src}` +
      ` · ${left}% until compact`
    );
  }
  const left = contextLeftUntilCompactPct(result.usageAfter, th);
  return (
    `${result.usageAfter.toLocaleString()} ${src} · ${left}% until compact` +
    ` (${pct}% of window)`
  );
}
