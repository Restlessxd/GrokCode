import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { grokcodeHome, ensureGrokcodeHome } from "../config/paths";
import { estimateContentTokens, type ChatMessage } from "./xaiClient";

/**
 * Local token accounting modeled after Grok Build:
 *
 * From grok.exe strings (no extractable BPE/vocab/tiktoken tables):
 * - `GetEstimatedMessagesTokens` / `estimated_tokens_since_model`
 * - `extract_initial_tokens: … rely on conversation estimate until first model response`
 * - then sync to model-reported `prompt_tokens` / `totalTokens`
 *
 * We cannot rip a real tokenizer binary out of Grok Build. Instead we ship a
 * **Grok-calibrated local estimator** + **live calibration** from
 * `/v1/tokenize-text` and chat `usage.prompt_tokens` (same sources Grok Build uses).
 */

/** Empirically: Grok ≈ 3.6 chars/token on mixed EN/code/RU (vs API tokenize-text). */
const DEFAULT_CHARS_PER_TOKEN = 3.6;

/** ChatML-ish framing (role separators) — matches Grok Build style estimates. */
export const LOCAL_TOKENS_PER_MESSAGE = 4;
export const LOCAL_REPLY_PRIMING = 3;

export interface LocalCountResult {
  count: number;
  source: "local" | "local-calibrated";
}

export interface CalibrationSample {
  at: string;
  /** actual / localRaw */
  ratio: number;
  actual: number;
  estimated: number;
  kind: "tokenize-api" | "prompt-usage";
}

export interface CalibrationState {
  version: 1;
  /** Multiplier applied to raw local estimates. 1.0 = uncalibrated. */
  ratio: number;
  samples: CalibrationSample[];
  updatedAt?: string;
}

const MAX_SAMPLES = 40;

function calibrationPath(): string {
  return path.join(grokcodeHome(), "tokenizer-calibration.json");
}

let memState: CalibrationState | null = null;

function defaultState(): CalibrationState {
  return { version: 1, ratio: 1, samples: [] };
}

export function loadCalibration(): CalibrationState {
  if (memState) {
    return memState;
  }
  try {
    const p = calibrationPath();
    if (!fs.existsSync(p)) {
      memState = defaultState();
      return memState;
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<CalibrationState>;
    memState = {
      version: 1,
      ratio:
        typeof raw.ratio === "number" && raw.ratio > 0.2 && raw.ratio < 5
          ? raw.ratio
          : 1,
      samples: Array.isArray(raw.samples) ? raw.samples.slice(-MAX_SAMPLES) : [],
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    };
    return memState;
  } catch {
    memState = defaultState();
    return memState;
  }
}

function saveCalibration(state: CalibrationState): void {
  try {
    ensureGrokcodeHome();
    memState = state;
    fs.writeFileSync(
      calibrationPath(),
      JSON.stringify(state, null, 2),
      "utf8"
    );
  } catch {
    memState = state;
  }
}

/**
 * Record ground-truth vs local estimate → update running ratio.
 * Grok Build effectively does this when first model usage arrives.
 */
export function recordCalibration(
  estimated: number,
  actual: number,
  kind: CalibrationSample["kind"]
): number {
  if (estimated <= 0 || actual <= 0) {
    return loadCalibration().ratio;
  }
  const ratio = actual / estimated;
  if (!Number.isFinite(ratio) || ratio < 0.25 || ratio > 4) {
    return loadCalibration().ratio;
  }
  const state = loadCalibration();
  state.samples.push({
    at: new Date().toISOString(),
    ratio,
    actual,
    estimated,
    kind,
  });
  if (state.samples.length > MAX_SAMPLES) {
    state.samples = state.samples.slice(-MAX_SAMPLES);
  }
  // Exponential-ish average favoring recent samples
  let w = 0;
  let sum = 0;
  state.samples.forEach((s, i) => {
    const weight = i + 1;
    sum += s.ratio * weight;
    w += weight;
  });
  state.ratio = w > 0 ? sum / w : 1;
  // Clamp
  state.ratio = Math.min(2.5, Math.max(0.4, state.ratio));
  state.updatedAt = new Date().toISOString();
  saveCalibration(state);
  return state.ratio;
}

/**
 * Raw local estimate before calibration multiplier.
 * Tuned to Grok tokenize-text (not OpenAI cl100k).
 */
export function estimateTokensLocalRaw(text: string): number {
  if (!text) {
    return 0;
  }
  // CJK: ~1 token per char. Latin/Cyrillic: ~3.6 chars/token (matches Grok tokenize-text).
  // Use code-point length for density (not UTF-8 bytes — Cyrillic is 2 bytes/char
  // but tokenizes like Latin, not denser).
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (
      (c >= 0x4e00 && c <= 0x9fff) ||
      (c >= 0x3400 && c <= 0x4dbf) ||
      (c >= 0x3040 && c <= 0x30ff) ||
      (c >= 0xac00 && c <= 0xd7af)
    ) {
      cjk += 1;
    }
  }
  if (cjk > text.length * 0.3) {
    return Math.max(1, Math.ceil(text.length / 1.5));
  }
  return Math.max(1, Math.ceil(text.length / DEFAULT_CHARS_PER_TOKEN));
}

/** Local estimate with live calibration ratio. */
export function estimateTokensLocal(text: string): LocalCountResult {
  const raw = estimateTokensLocalRaw(text);
  const { ratio } = loadCalibration();
  const count = Math.max(0, Math.ceil(raw * ratio));
  return {
    count,
    source: ratio !== 1 ? "local-calibrated" : "local",
  };
}

export function estimateMessageTokensLocal(msg: ChatMessage): number {
  let n = LOCAL_TOKENS_PER_MESSAGE;
  if (msg.role === "assistant") {
    if (typeof msg.content === "string" && msg.content) {
      n += estimateTokensLocal(msg.content).count;
    }
    if (msg.tool_calls?.length) {
      for (const tc of msg.tool_calls) {
        n += 4;
        n += estimateTokensLocal(tc.function?.name || "").count;
        n += estimateTokensLocal(tc.function?.arguments || "").count;
      }
    }
    return n;
  }
  if (msg.role === "tool") {
    if (msg.name) {
      n += 1 + estimateTokensLocal(msg.name).count;
    }
    n += estimateTokensLocal(msg.content || "").count;
    return n;
  }
  n += estimateContentTokens(
    msg.content,
    (t) => estimateTokensLocal(t).count
  );
  return n;
}

export function estimateMessagesTokensLocal(
  messages: ChatMessage[],
  opts?: { includeReplyPriming?: boolean }
): LocalCountResult {
  let total = 0;
  for (const m of messages) {
    total += estimateMessageTokensLocal(m);
  }
  if (opts?.includeReplyPriming !== false) {
    total += LOCAL_REPLY_PRIMING;
  }
  const { ratio } = loadCalibration();
  return {
    count: total,
    source: ratio !== 1 ? "local-calibrated" : "local",
  };
}

export interface RecomputeOpts {
  /**
   * When true, allow the displayed total to drop (real LLM compact only).
   * Soft tool pruning must NOT set this — it was resetting the bar downward
   * after every tool-heavy turn (e.g. 2.7K → 1.6K).
   */
  allowDrop?: boolean;
  /** @deprecated use allowDrop */
  allowDropBelowApi?: boolean;
  /** Override tool-def overhead for this recompute only. */
  toolOverhead?: number;
}

/**
 * Grok Build–style running counter for a session.
 *
 * Display uses a **high-water mark** (peak) so the topbar does not thrash
 * downward when:
 * - mid-loop tool results are soft-trimmed (`shrinkWorkingToolHistory`)
 * - the final API step reports a smaller `prompt_tokens`
 * - quiet prune trims old tool payloads after the turn
 *
 * Peak only resets on new chat or full compact (`allowDrop`).
 */
export class SessionTokenTracker {
  private estimated = 0;
  /** Latest API prompt_tokens (may be lower than peak after shrink). */
  private lastModelPromptTokens: number | undefined;
  /** High-water mark for UI — never decreases unless allowDrop / reset. */
  private peakTokens = 0;
  /** Tokens for tool JSON schemas sent every request (not in message bodies). */
  private toolOverhead = 0;
  private model: string;

  constructor(model = "grok-4.5") {
    this.model = model;
  }

  setModel(model: string): void {
    this.model = model;
  }

  /**
   * Approximate tokens for active tool definitions (OpenAI function schemas).
   * API prompt_tokens includes these; message-only local counts do not.
   */
  setToolOverhead(tokens: number): void {
    this.toolOverhead = Math.max(0, Math.round(Number(tokens) || 0));
  }

  getToolOverhead(): number {
    return this.toolOverhead;
  }

  /**
   * Local estimate of system + history (+ tool overhead).
   * Raises the peak when history grows; never drops unless allowDrop.
   */
  recomputeFromMessages(
    messages: ChatMessage[],
    opts?: RecomputeOpts
  ): number {
    const oh =
      opts?.toolOverhead !== undefined
        ? Math.max(0, Math.round(opts.toolOverhead))
        : this.toolOverhead;
    const local = estimateMessagesTokensLocal(messages).count + oh;
    const allowDrop = Boolean(opts?.allowDrop ?? opts?.allowDropBelowApi);

    if (allowDrop) {
      this.estimated = local;
      this.peakTokens = local;
      this.lastModelPromptTokens = local > 0 ? local : undefined;
      return this.estimated;
    }

    // Never display below the high-water mark (API peak or prior estimate)
    this.peakTokens = Math.max(this.peakTokens, local, this.estimated);
    this.estimated = this.peakTokens;
    return this.estimated;
  }

  addDelta(text: string): number {
    const d = estimateTokensLocal(text).count;
    this.estimated += d;
    this.peakTokens = Math.max(this.peakTokens, this.estimated);
    return this.estimated;
  }

  /**
   * After a chat completion: ground-truth prompt_tokens from Grok.
   * Raises the peak; does not lower the display if this step is smaller
   * (common after mid-loop tool shrinking).
   */
  onModelUsage(promptTokens: number, estimatedPrompt?: number): number {
    if (promptTokens > 0) {
      const est =
        estimatedPrompt && estimatedPrompt > 0
          ? estimatedPrompt
          : this.estimated;
      // Only calibrate when estimates are comparable (avoid tool-def mismatch).
      if (est > 0) {
        const ratio = promptTokens / est;
        if (ratio >= 0.5 && ratio <= 2.0) {
          recordCalibration(est, promptTokens, "prompt-usage");
        }
      }
      this.lastModelPromptTokens = promptTokens;
      // High-water: final step can be smaller than a mid-turn peak
      this.peakTokens = Math.max(this.peakTokens, promptTokens);
      this.estimated = this.peakTokens;
    }
    return this.estimated;
  }

  getEstimated(): number {
    return this.estimated;
  }

  getPeakTokens(): number {
    return this.peakTokens;
  }

  getLastModelPromptTokens(): number | undefined {
    return this.lastModelPromptTokens;
  }

  getModel(): string {
    return this.model;
  }

  /** Clear peak (new chat / session switch). */
  reset(): void {
    this.estimated = 0;
    this.peakTokens = 0;
    this.lastModelPromptTokens = undefined;
  }

  /**
   * Replace estimate for a loaded session (always drops the previous peak).
   * Use when switching chats so the topbar reflects that session only.
   */
  loadSessionMessages(messages: ChatMessage[], toolOverhead?: number): number {
    if (toolOverhead !== undefined) {
      this.setToolOverhead(toolOverhead);
    }
    return this.recomputeFromMessages(messages, { allowDrop: true });
  }
}

/** Stable hash for optional offline fingerprinting (debug). */
export function textFingerprint(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

export function getCalibrationInfo(): {
  ratio: number;
  samples: number;
  path: string;
  updatedAt?: string;
} {
  const s = loadCalibration();
  return {
    ratio: s.ratio,
    samples: s.samples.length,
    path: calibrationPath(),
    updatedAt: s.updatedAt,
  };
}
