import { createHash } from "crypto";
import { httpFetch } from "../net/httpClient";
import {
  estimateMessagesTokensLocal,
  estimateTokensLocal,
  recordCalibration,
} from "./localTokenizer";
import { XaiClientError, type ChatMessage } from "./xaiClient";

/**
 * Token counting for GrokCode — mirrors Grok Build architecture:
 *
 * 1. **Local** Grok-calibrated estimate (always available, fast) — like
 *    `GetEstimatedMessagesTokens` in Grok Build.
 * 2. **Official API** `POST /v1/tokenize-text` when online (same encoding as Grok).
 * 3. **Ground truth** from chat `usage.prompt_tokens` after completions.
 *
 * Note: Grok Build does **not** ship extractable BPE/vocab tables in grok.exe
 * (no tiktoken/cl100k/o200k assets). Local = estimate + calibration, not a ripped binary.
 */

export interface TokenizeTextOptions {
  baseUrl: string;
  token: string;
  model: string;
  text: string;
  signal?: AbortSignal;
}

export interface TokenizeTextResult {
  count: number;
  /** Present when API returned token list (may be empty on count-only paths). */
  tokenIds?: number[];
}

/** In-process cache: model|sha256(text) → count. Survives within extension host. */
const countCache = new Map<string, number>();
const MAX_CACHE = 4_000;

function cacheKey(model: string, text: string): string {
  const h = createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
  return `${model}|${h}|${text.length}`;
}

function cacheGet(key: string): number | undefined {
  return countCache.get(key);
}

function cacheSet(key: string, n: number): void {
  if (countCache.size >= MAX_CACHE) {
    // Drop oldest ~25%
    let i = 0;
    const drop = Math.floor(MAX_CACHE / 4);
    for (const k of countCache.keys()) {
      countCache.delete(k);
      i += 1;
      if (i >= drop) {
        break;
      }
    }
  }
  countCache.set(key, n);
}

/**
 * Tokenize a string with the Grok model tokenizer.
 * Returns token count (length of token_ids).
 */
export async function tokenizeText(
  options: TokenizeTextOptions
): Promise<TokenizeTextResult> {
  const text = options.text ?? "";
  if (!text) {
    return { count: 0, tokenIds: [] };
  }

  const model = options.model || "grok-4.5";
  const key = cacheKey(model, text);
  const hit = cacheGet(key);
  if (hit !== undefined) {
    return { count: hit };
  }

  const base = options.baseUrl.replace(/\/+$/, "");
  const url = `${base}/tokenize-text`;

  const response = await httpFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      text,
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new XaiClientError(
      `Tokenizer error ${response.status}: ${errBody.slice(0, 200)}`,
      response.status,
      errBody
    );
  }

  const json = (await response.json()) as {
    token_ids?: Array<{ token_id?: number; string_token?: string }>;
    // Some gateways may return a bare count
    token_count?: number;
    count?: number;
  };

  let count = 0;
  let tokenIds: number[] | undefined;
  if (Array.isArray(json.token_ids)) {
    count = json.token_ids.length;
    tokenIds = json.token_ids.map((t) => Number(t.token_id) || 0);
  } else if (typeof json.token_count === "number") {
    count = json.token_count;
  } else if (typeof json.count === "number") {
    count = json.count;
  } else {
    throw new XaiClientError("Tokenizer returned unexpected payload");
  }

  cacheSet(key, count);
  // Calibrate local estimator toward official Grok tokenizer
  try {
    const local = estimateTokensLocal(text).count;
    if (local > 0 && count > 0) {
      recordCalibration(local, count, "tokenize-api");
    }
  } catch {
    // ignore calibration errors
  }
  return { count, tokenIds };
}

/**
 * Local Grok-calibrated estimate (offline / hot path).
 */
export function estimateTokensFallback(text: string): number {
  return estimateTokensLocal(text).count;
}

/**
 * Chat message framing overhead (role / separators).
 * xAI notes that inference adds special tokens beyond raw tokenize-text.
 * OpenAI-style chatml is ~3–4 tokens/message; we use 4 + reply priming 2 on last.
 */
export const TOKENS_PER_MESSAGE = 4;
export const TOKENS_PER_NAME = 1;
/** Extra tokens for assistant reply priming in prompt accounting. */
export const TOKENS_REPLY_PRIMING = 3;

export type TokenizeAuth = {
  baseUrl: string;
  token: string;
  model: string;
  signal?: AbortSignal;
};

export type TokenCountSource = "api" | "local" | "local-calibrated" | "fallback";

/**
 * Count tokens for plain text.
 * @param preferLocal — if true, skip network (Grok Build default for preflight).
 */
export async function countTextTokens(
  text: string,
  auth: TokenizeAuth | undefined,
  opts?: { preferLocal?: boolean }
): Promise<{ count: number; source: TokenCountSource }> {
  if (!text) {
    return { count: 0, source: "local" };
  }
  // Hot path / offline: local calibrated estimate (Grok Build style)
  if (opts?.preferLocal || !auth?.token) {
    const loc = estimateTokensLocal(text);
    return {
      count: loc.count,
      source: loc.source === "local-calibrated" ? "local-calibrated" : "local",
    };
  }
  try {
    const r = await tokenizeText({
      baseUrl: auth.baseUrl,
      token: auth.token,
      model: auth.model,
      text,
      signal: auth.signal,
    });
    return { count: r.count, source: "api" };
  } catch {
    const loc = estimateTokensLocal(text);
    return {
      count: loc.count,
      source: loc.source === "local-calibrated" ? "local-calibrated" : "fallback",
    };
  }
}

/** Concurrency-limited map for many messages. */
async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next;
      next += 1;
      const item = items[i];
      if (item === undefined) {
        continue;
      }
      results[i] = await fn(item, i);
    }
  }
  const n = Math.min(concurrency, Math.max(1, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return results;
}

/**
 * Count chat messages.
 *
 * Default **preferLocal** (Grok Build): fast estimate for compact preflight.
 * Set `preferLocal: false` to hit `/v1/tokenize-text` for higher accuracy
 * (and to calibrate the local model).
 */
export async function countChatMessagesTokens(
  messages: ChatMessage[],
  auth: TokenizeAuth | undefined,
  opts?: { includeReplyPriming?: boolean; preferLocal?: boolean }
): Promise<{
  count: number;
  source: "api" | "local" | "local-calibrated" | "fallback" | "mixed";
  perMessage: number[];
}> {
  if (!messages.length) {
    return { count: 0, source: "local", perMessage: [] };
  }

  const preferLocal = opts?.preferLocal !== false;

  // Fast path: fully local (default, like Grok Build preflight)
  if (preferLocal || !auth?.token) {
    const loc = estimateMessagesTokensLocal(messages, {
      includeReplyPriming: opts?.includeReplyPriming !== false,
    });
    return {
      count: loc.count,
      source: loc.source === "local-calibrated" ? "local-calibrated" : "local",
      perMessage: messages.map(() => 0),
    };
  }

  let apiHits = 0;
  let localHits = 0;

  const perMessage = await mapPool(messages, 4, async (msg) => {
    let n = TOKENS_PER_MESSAGE;
    const addText = async (t: string) => {
      const r = await countTextTokens(t, auth, { preferLocal: false });
      if (r.source === "api") {
        apiHits += 1;
      } else {
        localHits += 1;
      }
      return r.count;
    };
    if (msg.role === "assistant") {
      if (typeof msg.content === "string" && msg.content) {
        n += await addText(msg.content);
      }
      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) {
          n += 4;
          if (tc.function?.name) {
            n += await addText(tc.function.name);
          }
          if (tc.function?.arguments) {
            n += await addText(tc.function.arguments);
          }
        }
      }
      return n;
    }
    if (msg.role === "tool") {
      if (msg.name) {
        n += TOKENS_PER_NAME + (await addText(msg.name));
      }
      if (msg.content) {
        n += await addText(msg.content);
      }
      return n;
    }
    if (msg.content) {
      if (typeof msg.content === "string") {
        n += await addText(msg.content);
      } else if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part.type === "text" && part.text) {
            n += await addText(part.text);
          } else if (part.type === "image_url") {
            n += 1_100;
            localHits += 1;
          }
        }
      }
    }
    return n;
  });

  let total = perMessage.reduce((a, b) => a + b, 0);
  if (opts?.includeReplyPriming !== false) {
    total += TOKENS_REPLY_PRIMING;
  }

  const source: "api" | "local" | "fallback" | "mixed" =
    localHits === 0 && apiHits > 0
      ? "api"
      : apiHits === 0
        ? "local"
        : "mixed";

  return { count: total, source, perMessage };
}

export function clearTokenizerCache(): void {
  countCache.clear();
}
