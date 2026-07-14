import { httpFetch } from "../net/httpClient";
import type { ToolCall, ToolDefinition } from "../tools/types";

/** OpenAI / xAI multimodal content parts (vision). */
export type ContentPart =
  | { type: "text"; text: string }
  | {
      type: "image_url";
      image_url: { url: string; detail?: "auto" | "low" | "high" };
    };

export type MessageContent = string | ContentPart[];

export type ChatMessage =
  | { role: "system" | "user"; content: MessageContent }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      content: string;
      name?: string;
    };

/** Flatten message content to plain text (images → placeholders). */
export function contentToPlainText(
  content: MessageContent | null | undefined
): string {
  if (content == null) {
    return "";
  }
  if (typeof content === "string") {
    return content;
  }
  const texts: string[] = [];
  let images = 0;
  for (const part of content) {
    if (part.type === "text" && part.text) {
      texts.push(part.text);
    } else if (part.type === "image_url") {
      images += 1;
    }
  }
  let out = texts.join("\n").trim();
  if (images > 0) {
    const note = `[${images} image${images === 1 ? "" : "s"} attached]`;
    out = out ? `${out}\n${note}` : note;
  }
  return out;
}

/**
 * Rough token estimate for multimodal content.
 * Images ≈ 1100 tokens each (auto detail); text uses the provided estimator.
 */
export function estimateContentTokens(
  content: MessageContent | null | undefined,
  estimateText: (text: string) => number
): number {
  if (content == null) {
    return 0;
  }
  if (typeof content === "string") {
    return estimateText(content);
  }
  let n = 0;
  for (const part of content) {
    if (part.type === "text") {
      n += estimateText(part.text || "");
    } else if (part.type === "image_url") {
      n += 1_100;
    }
  }
  return n;
}

/** Drop base64 image payloads (for session persistence / compact input). */
export function stripImagesFromContent(content: MessageContent): string {
  return contentToPlainText(content);
}

export function stripImagesFromMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if (
      (m.role === "user" || m.role === "system") &&
      Array.isArray(m.content)
    ) {
      return { ...m, content: stripImagesFromContent(m.content) };
    }
    return m;
  });
}

export interface ImageAttachment {
  /** data URL or raw base64 */
  dataUrl: string;
  mime?: string;
  name?: string;
}

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Build user message content: plain string or multimodal parts for vision.
 */
export function buildUserMessageContent(
  text: string,
  images?: ImageAttachment[]
): MessageContent {
  const cleaned = (text || "").trim();
  const imgs = (images || []).slice(0, MAX_IMAGES);
  if (!imgs.length) {
    return cleaned;
  }

  const parts: ContentPart[] = [];
  if (cleaned) {
    parts.push({ type: "text", text: cleaned });
  } else {
    parts.push({
      type: "text",
      text: "Please analyze the attached image(s).",
    });
  }

  for (const img of imgs) {
    const normalized = normalizeImageDataUrl(img);
    if (!normalized) {
      continue;
    }
    parts.push({
      type: "image_url",
      image_url: { url: normalized, detail: "auto" },
    });
  }

  // If every image failed validation, fall back to text only
  if (!parts.some((p) => p.type === "image_url")) {
    return cleaned || "Please analyze the attached image(s).";
  }
  return parts;
}

function normalizeImageDataUrl(img: ImageAttachment): string | undefined {
  const raw = (img.dataUrl || "").trim();
  if (!raw) {
    return undefined;
  }

  let mime = (img.mime || "").toLowerCase();
  let b64 = raw;

  const dataMatch = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw);
  if (dataMatch) {
    mime = (dataMatch[1] ?? "").toLowerCase();
    b64 = dataMatch[2] ?? raw;
  } else if (!mime) {
    mime = "image/png";
  }

  if (!mime.startsWith("image/")) {
    return undefined;
  }
  // Allow common vision formats
  if (
    !/^image\/(png|jpe?g|webp|gif)$/i.test(mime) &&
    mime !== "image/jpg"
  ) {
    // still allow if browser produced something else common
    if (!/^image\//.test(mime)) {
      return undefined;
    }
  }

  // Size check from base64 length
  const approxBytes = Math.floor((b64.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES) {
    return undefined;
  }
  if (approxBytes < 32) {
    return undefined;
  }

  return `data:${mime};base64,${b64.replace(/\s+/g, "")}`;
}

export const IMAGE_LIMITS = {
  maxImages: MAX_IMAGES,
  maxBytes: MAX_IMAGE_BYTES,
} as const;

export interface StreamChatOptions {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  /** low | medium | high — for reasoning models like grok-4.5 */
  reasoningEffort?: string;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onReasoning?: (text: string) => void;
  /** Fired once when the first tool_calls delta arrives (close thinking early). */
  onToolCallsStarted?: () => void;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
  cachedTokens?: number;
}

export interface StreamChatResult {
  content: string;
  toolCalls: ToolCall[];
  finishReason?: string;
  /** Ground-truth usage from the API when provided (stream_options.include_usage). */
  usage?: ChatUsage;
}

export class XaiClientError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: string
  ) {
    super(message);
    this.name = "XaiClientError";
  }
}

interface StreamDelta {
  content?: string | null;
  reasoning_content?: string | null;
  reasoning?: string | null;
  tool_calls?: Array<{
    index?: number;
    id?: string;
    type?: string;
    function?: { name?: string; arguments?: string };
  }>;
}

export interface CompleteChatOptions {
  baseUrl: string;
  token: string;
  model: string;
  messages: ChatMessage[];
  /** Optional cap on completion size (e.g. compact summaries). */
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

/**
 * Non-streaming chat completion (used for Grok Build–style context compaction).
 */
export async function completeChat(
  options: CompleteChatOptions
): Promise<{ content: string }> {
  const base = options.baseUrl.replace(/\/+$/, "");
  const url = `${base}/chat/completions`;

  const body: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    stream: false,
  };
  if (options.maxTokens !== undefined) {
    body.max_tokens = options.maxTokens;
  }
  if (options.temperature !== undefined) {
    body.temperature = options.temperature;
  }

  const response = await httpFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new XaiClientError(
      formatHttpError(response.status, errBody),
      response.status,
      errBody
    );
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new XaiClientError("Empty completion from API (compact)");
  }
  return { content };
}

/**
 * OpenAI-compatible streaming chat (content + reasoning + tool_calls).
 */
export async function streamChat(
  options: StreamChatOptions
): Promise<StreamChatResult> {
  const base = options.baseUrl.replace(/\/+$/, "");
  const url = `${base}/chat/completions`;

  const body: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    stream: true,
    // Ask xAI for a final usage chunk (prompt_tokens = real Grok tokenizer count)
    stream_options: { include_usage: true },
  };

  if (options.reasoningEffort) {
    body.reasoning_effort = options.reasoningEffort;
  }
  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = "auto";
  }

  const response = await httpFetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    throw new XaiClientError(
      formatHttpError(response.status, errBody),
      response.status,
      errBody
    );
  }

  if (!response.body) {
    throw new XaiClientError("Empty response body from API");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  let finishReason: string | undefined;
  let usage: ChatUsage | undefined;

  // Accumulate streamed tool_calls by index
  const toolMap = new Map<
    number,
    { id: string; name: string; arguments: string }
  >();
  let toolCallsStarted = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const raw of lines) {
      const line = raw.trim();
      if (!line || !line.startsWith("data:")) {
        continue;
      }
      const data = line.slice(5).trim();
      if (data === "[DONE]") {
        continue;
      }

      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{
            delta?: StreamDelta;
            finish_reason?: string | null;
          }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
            completion_tokens_details?: { reasoning_tokens?: number };
          };
        };

        // Final usage chunk (often choices empty / null)
        if (parsed.usage) {
          usage = {
            promptTokens: parsed.usage.prompt_tokens ?? 0,
            completionTokens: parsed.usage.completion_tokens ?? 0,
            totalTokens: parsed.usage.total_tokens ?? 0,
            reasoningTokens:
              parsed.usage.completion_tokens_details?.reasoning_tokens,
            cachedTokens: parsed.usage.prompt_tokens_details?.cached_tokens,
          };
        }

        const choice = parsed.choices?.[0];
        if (!choice) {
          continue;
        }
        if (choice.finish_reason) {
          finishReason = choice.finish_reason;
        }
        const delta = choice.delta;
        if (!delta) {
          continue;
        }

        const reasoning =
          delta.reasoning_content ?? delta.reasoning ?? undefined;
        if (reasoning && options.onReasoning) {
          options.onReasoning(reasoning);
        }

        const content = delta.content;
        if (content) {
          full += content;
          options.onDelta(content);
        }

        if (delta.tool_calls) {
          if (!toolCallsStarted && delta.tool_calls.length > 0) {
            toolCallsStarted = true;
            options.onToolCallsStarted?.();
          }
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            let acc = toolMap.get(idx);
            if (!acc) {
              acc = {
                id: tc.id || `call_${idx}`,
                name: "",
                arguments: "",
              };
              toolMap.set(idx, acc);
            }
            if (tc.id) {
              acc.id = tc.id;
            }
            // Name: xAI/OpenAI often re-send the full name each chunk — never
            // blindly append (that produced write_filewrite_file).
            if (tc.function?.name) {
              acc.name = mergeStreamedName(acc.name, tc.function.name);
            }
            if (tc.function?.arguments) {
              acc.arguments += tc.function.arguments;
            }
          }
        }
      } catch {
        // Ignore malformed SSE chunks
      }
    }
  }

  const toolCalls: ToolCall[] = [...toolMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, t]) => ({
      id: t.id,
      type: "function" as const,
      function: {
        name: t.name,
        arguments: t.arguments || "{}",
      },
    }))
    .filter((t) => t.function.name);

  return { content: full, toolCalls, finishReason, usage };
}

/**
 * Merge streamed function name fragments.
 * Handles: full-name repeats, true token streaming ("write" + "_file"),
 * and longer supersets of a partial name.
 */
function mergeStreamedName(prev: string, chunk: string): string {
  if (!chunk) {
    return prev;
  }
  if (!prev) {
    return chunk;
  }
  if (chunk === prev) {
    return prev;
  }
  // Chunk is a longer completion of what we already have
  if (chunk.startsWith(prev)) {
    return chunk;
  }
  // Already have a longer form; ignore shorter re-send
  if (prev.startsWith(chunk)) {
    return prev;
  }
  // Exact duplicate concatenated by the model path (prev ends with chunk)
  if (prev.endsWith(chunk)) {
    return prev;
  }
  // True incremental token stream
  return prev + chunk;
}

function formatHttpError(status: number, body: string): string {
  let detail = body.slice(0, 400);
  try {
    const json = JSON.parse(body) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof json.error === "string") {
      detail = json.error;
    } else if (json.error?.message) {
      detail = json.error.message;
    } else if (json.message) {
      detail = json.message;
    }
  } catch {
    // keep raw body snippet
  }

  if (status === 401 || status === 403) {
    return `Auth failed (${status}): ${detail || "invalid or expired token"}`;
  }
  return `API error ${status}: ${detail || "unknown error"}`;
}
