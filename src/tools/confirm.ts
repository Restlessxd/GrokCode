export type ConfirmKind = "write" | "edit" | "terminal" | "mcp" | "tool";

export interface ConfirmRequest {
  kind: ConfirmKind;
  /** Tool name, e.g. write_file */
  tool: string;
  /** Short title, e.g. "Write file" */
  title: string;
  /** Path or command label */
  target: string;
  /** Multi-line detail / preview */
  detail: string;
  /**
   * When true, offer "Always allow" which adds to allowlist
   * (shell pattern, tool name, or MCP name).
   */
  offerAlways?: boolean;
  /** Pattern to store if user picks Always (shell command or tool name) */
  alwaysPattern?: string;
  /** Which allowlist to update: tools | shell | mcp */
  alwaysList?: "tools" | "shell" | "mcp";
}

export type ConfirmFn = (req: ConfirmRequest) => Promise<boolean>;
