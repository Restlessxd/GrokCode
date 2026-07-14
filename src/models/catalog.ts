export interface ModelInfo {
  id: string;
  name: string;
  description: string;
  /** Display string, e.g. "256K" */
  context: string;
  /** Context window size in tokens (for Claude Code–style auto-compact). */
  contextTokens: number;
}

/** Curated Grok models for the Switch Model picker (Claude Code–style rows). */
export const MODEL_CATALOG: ModelInfo[] = [
  {
    id: "grok-4.5",
    name: "Grok 4.5",
    description: "Flagship — coding, reasoning, tools",
    context: "500K",
    contextTokens: 500_000,
  },
  {
    id: "grok-4-1-fast",
    name: "Grok 4.1 Fast",
    description: "Low latency for agentic loops",
    context: "128K",
    contextTokens: 128_000,
  },
  {
    id: "grok-4",
    name: "Grok 4",
    description: "Strong all-rounder",
    context: "128K",
    contextTokens: 128_000,
  },
  {
    id: "grok-3",
    name: "Grok 3",
    description: "Solid general model",
    context: "128K",
    contextTokens: 128_000,
  },
  {
    id: "grok-3-mini",
    name: "Grok 3 Mini",
    description: "Lightweight & economical",
    context: "128K",
    contextTokens: 128_000,
  },
  {
    id: "grok-code-fast-1",
    name: "Grok Code Fast",
    description: "Optimized for coding speed",
    context: "256K",
    contextTokens: 256_000,
  },
];

/** Parse display strings like "500K", "128k", "1M" → tokens. */
export function parseContextLabel(label: string): number | undefined {
  const m = /^(\d+(?:\.\d+)?)\s*([kKmM])?$/.exec(String(label || "").trim());
  if (!m) {
    return undefined;
  }
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) {
    return undefined;
  }
  const unit = (m[2] || "").toLowerCase();
  if (unit === "m") {
    return Math.floor(n * 1_000_000);
  }
  if (unit === "k") {
    return Math.floor(n * 1_000);
  }
  return Math.floor(n);
}

export function getModelInfo(id: string): ModelInfo {
  const found = MODEL_CATALOG.find((m) => m.id === id);
  if (found) {
    return found;
  }
  return {
    id,
    name: id,
    description: "Custom model",
    context: "—",
    contextTokens: 128_000,
  };
}

/** Context window tokens for a model id (catalog or fallback 128K). */
export function getModelContextTokens(id: string): number {
  const info = getModelInfo(id);
  if (info.contextTokens > 0) {
    return info.contextTokens;
  }
  return parseContextLabel(info.context) ?? 128_000;
}

/**
 * Grok Build–style compact token label: 0, 850, 2.1K, 12K, 1.2M.
 */
export function formatTokenCount(n: number): string {
  const v = Math.max(0, Math.round(Number(n) || 0));
  if (v < 1_000) {
    return String(v);
  }
  if (v < 10_000) {
    const k = v / 1_000;
    const s = k.toFixed(1).replace(/\.0$/, "");
    return `${s}K`;
  }
  if (v < 1_000_000) {
    return `${Math.round(v / 1_000)}K`;
  }
  const m = v / 1_000_000;
  const s = m >= 10 ? String(Math.round(m)) : m.toFixed(1).replace(/\.0$/, "");
  return `${s}M`;
}

export function listModelsForConfig(currentId: string): ModelInfo[] {
  if (MODEL_CATALOG.some((m) => m.id === currentId)) {
    return MODEL_CATALOG;
  }
  return [getModelInfo(currentId), ...MODEL_CATALOG];
}
