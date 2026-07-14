import type { ChatMessage } from "../api/xaiClient";
import { contentToPlainText } from "../api/xaiClient";
import type { ContextBudgetConfig } from "./contextBudget";
import { estimateMessagesTokens } from "./contextBudget";

/**
 * C3 — two/three-tier history for API:
 * - **hot**: last `keepRecentUserTurns` user-turn groups (full fidelity)
 * - **warm**: compact / extractive summary messages
 * - **cold**: everything else — never sent (archives live on disk via compaction)
 *
 * Under auto-compact threshold we still collapse pre-hot non-warm content into
 * a single extractive warm stub so long sessions don't wait until 75% to drop fat.
 */

const WARM_PREFIXES = [
  "[Conversation summary",
  "[GrokCode compact",
  "[GrokCode warm",
];

export function isWarmSummaryMessage(msg: ChatMessage): boolean {
  if (msg.role !== "user") {
    return false;
  }
  const text = contentToPlainText(msg.content);
  return WARM_PREFIXES.some((p) => text.startsWith(p));
}

export interface TierApplyResult {
  messages: ChatMessage[];
  /** True if we dropped or collapsed cold segments. */
  collapsed: boolean;
  /** How many raw messages were not included in the API payload. */
  coldDropped: number;
  method: "none" | "hot_warm" | "extractive_warm";
}

/**
 * Select API history: keep warm summaries + hot tail; collapse or drop the rest.
 */
export function applyHistoryTiers(
  messages: ChatMessage[],
  config: Pick<
    ContextBudgetConfig,
    "keepRecentUserTurns" | "contextWindowTokens" | "autoCompactThresholdPercent"
  >,
  opts?: {
    /** When true, always collapse cold even if history is small. */
    force?: boolean;
    /**
     * Fraction of context window above which we extractive-warm collapse
     * cold turns without a full LLM compact (default 0.40).
     */
    warmCollapseAtFraction?: number;
  }
): TierApplyResult {
  if (!messages.length) {
    return {
      messages,
      collapsed: false,
      coldDropped: 0,
      method: "none",
    };
  }

  const keepTurns = Math.max(0, config.keepRecentUserTurns ?? 2);
  const { hotStart, userTurnCount } = findHotStart(messages, keepTurns);

  // Collect warm summaries before hot region
  const warmBefore: ChatMessage[] = [];
  for (let i = 0; i < hotStart; i++) {
    const msg = messages[i];
    if (msg && isWarmSummaryMessage(msg)) {
      warmBefore.push(msg);
    }
  }

  const hot = messages.slice(hotStart);
  const coldSlice = messages.slice(0, hotStart).filter((m) => !isWarmSummaryMessage(m));

  if (coldSlice.length === 0) {
    // Already only warm + hot
    const out = [...warmBefore, ...hot];
    return {
      messages: out,
      collapsed: out.length < messages.length,
      coldDropped: messages.length - out.length,
      method: out.length < messages.length ? "hot_warm" : "none",
    };
  }

  const totalEst = estimateMessagesTokens(messages);
  const window = Math.max(8_000, config.contextWindowTokens || 128_000);
  const frac = opts?.warmCollapseAtFraction ?? 0.4;
  const overWarmFloor = totalEst >= window * frac;
  const manyCold = coldSlice.length >= 6 || userTurnCount > keepTurns + 2;

  if (!opts?.force && !overWarmFloor && !manyCold) {
    // Leave intact; pruning/compact will handle later
    return {
      messages,
      collapsed: false,
      coldDropped: 0,
      method: "none",
    };
  }

  // Build extractive warm stub from cold (no LLM)
  const stub = buildExtractiveWarmStub(coldSlice);
  const warmMsg: ChatMessage = {
    role: "user",
    content: `[GrokCode warm tier]\n${stub}`,
  };

  // Prefer last existing warm summary if any, then our stub, then hot
  const out: ChatMessage[] = [];
  if (warmBefore.length) {
    // Keep only the latest warm summary to avoid stacking
    const latestWarm = warmBefore[warmBefore.length - 1];
    if (latestWarm) {
      out.push(latestWarm);
    }
  }
  out.push(warmMsg);
  // Bridge so next role isn't confused
  out.push({
    role: "assistant",
    content: "Understood — continuing from the warm summary and recent turns.",
  });
  out.push(...hot);

  return {
    messages: out,
    collapsed: true,
    coldDropped: coldSlice.length,
    method: "extractive_warm",
  };
}

function findHotStart(
  messages: ChatMessage[],
  keepTurns: number
): { hotStart: number; userTurnCount: number } {
  if (keepTurns <= 0) {
    return { hotStart: messages.length, userTurnCount: 0 };
  }
  let turns = 0;
  let hotStart = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === "user" && !isWarmSummaryMessage(m)) {
      turns += 1;
      if (turns >= keepTurns) {
        hotStart = i;
        break;
      }
    }
  }
  // Count total user turns
  let userTurnCount = 0;
  for (const m of messages) {
    if (m.role === "user" && !isWarmSummaryMessage(m)) {
      userTurnCount += 1;
    }
  }
  return { hotStart, userTurnCount };
}

function buildExtractiveWarmStub(cold: ChatMessage[]): string {
  const lines: string[] = [
    "Earlier conversation (cold tier collapsed — details archived / re-read files as needed):",
  ];
  let users = 0;
  let tools = 0;
  const paths = new Set<string>();
  const notes: string[] = [];

  for (const m of cold) {
    if (m.role === "user") {
      users += 1;
      const t = contentToPlainText(m.content).replace(/\s+/g, " ").trim();
      if (t && notes.length < 8) {
        notes.push(`- User: ${t.slice(0, 180)}${t.length > 180 ? "…" : ""}`);
      }
    } else if (m.role === "assistant") {
      const t =
        typeof m.content === "string"
          ? m.content.replace(/\s+/g, " ").trim()
          : "";
      if (t && notes.length < 10) {
        notes.push(
          `- Assistant: ${t.slice(0, 140)}${t.length > 140 ? "…" : ""}`
        );
      }
      if (m.tool_calls?.length) {
        for (const tc of m.tool_calls) {
          const n = tc.function?.name || "";
          const args = tc.function?.arguments || "";
          const pathMatch = /"path"\s*:\s*"([^"]+)"/.exec(args);
          const matchedPath = pathMatch?.[1];
          if (matchedPath) {
            paths.add(matchedPath);
          }
          if (n) {
            tools += 1;
          }
        }
      }
    } else if (m.role === "tool") {
      tools += 1;
    }
  }

  lines.push(`- Prior user turns: ${users}; tool calls ≈ ${tools}`);
  if (paths.size) {
    lines.push(
      `- Paths touched: ${[...paths].slice(0, 12).join(", ")}${
        paths.size > 12 ? "…" : ""
      }`
    );
  }
  if (notes.length) {
    lines.push("- Highlights:");
    lines.push(...notes.slice(0, 8));
  }
  lines.push(
    "- Do not invent earlier details; re-read files / git if needed."
  );
  return lines.join("\n");
}
