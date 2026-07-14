/** OpenAI-compatible tool call from the model. */
export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** Claude Code–style inline diff for the chat UI. */
export interface ToolDiffHunk {
  path: string;
  /** Lines with leading ' ', '-', or '+' (unified-style). */
  lines: string[];
  /** 1-based start line in the original file (optional). */
  startLine?: number;
  /** Language id for syntax highlight (typescript, javascript, …). */
  language?: string;
  adds?: number;
  dels?: number;
}

/** Expandable tool output preview (not sent to the model). */
export interface ToolOutputPreview {
  kind: "code" | "text" | "diff";
  path?: string;
  language?: string;
  /** Plain text / code body for code|text previews */
  content?: string;
  /** 1-based start line for code previews */
  startLine?: number;
  /** Diff hunk when kind === "diff" */
  diff?: ToolDiffHunk;
}

export interface ToolExecResult {
  ok: boolean;
  /** Text returned to the model (may be truncated). */
  content: string;
  /** Short UI summary. */
  summary: string;
  /** Visual diff for the webview (not sent to the model). */
  diff?: ToolDiffHunk;
  /** Full expandable tool response UI */
  preview?: ToolOutputPreview;
}

export interface ToolRunEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  summary?: string;
  diff?: ToolDiffHunk;
  preview?: ToolOutputPreview;
}
