/**
 * Subagent types & runtime state (Claude Code / Grok Build–style).
 */

export type SubagentTypeName =
  | "general-purpose"
  | "explore"
  | "plan"
  | "review"
  | string;

export type CapabilityMode =
  | "read-only"
  | "read-write"
  | "execute"
  | "all";

export type IsolationMode = "none" | "worktree";

export type SubagentStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentTypeDef {
  name: string;
  description: string;
  /** Default capability when spawn omits capability_mode */
  defaultCapability: CapabilityMode;
  /** System prompt overlay for this agent type */
  systemPrompt: string;
  /** Built-in vs user/project/plugin file */
  source: "builtin" | "user" | "project" | "plugin";
  /** Optional model override */
  model?: string;
  /** Max tool steps for this type */
  maxSteps?: number;
  /** Allow spawning nested subagents (default false) */
  allowNestedSpawn?: boolean;
}

export interface PersonaDef {
  name: string;
  description: string;
  instructions: string;
  source: "user" | "project" | "bundled";
  model?: string;
  reasoningEffort?: string;
}

export interface SpawnSubagentArgs {
  prompt: string;
  description?: string;
  subagent_type?: string;
  background?: boolean;
  capability_mode?: CapabilityMode;
  isolation?: IsolationMode;
  resume_from?: string;
  /** Persona name to layer on top */
  persona?: string;
  model?: string;
}

/** One task in a parallel batch spawn. */
export interface SpawnBatchItem {
  prompt: string;
  description?: string;
  subagent_type?: string;
  capability_mode?: CapabilityMode;
  isolation?: IsolationMode;
  persona?: string;
  model?: string;
}

export interface SubagentRecord {
  id: string;
  parentSessionId?: string;
  type: string;
  description: string;
  prompt: string;
  status: SubagentStatus;
  capability: CapabilityMode;
  isolation: IsolationMode;
  persona?: string;
  model?: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** Final summary returned to parent */
  resultSummary?: string;
  /** Full transcript text for resume / debug (truncated) */
  resultText?: string;
  error?: string;
  worktreePath?: string;
  /** Depth: 0 = top-level parent agent, 1 = first subagent */
  depth: number;
  /** Messages for resume_from */
  messages?: Array<{ role: string; content: string }>;
  /** Live streamed text while running (for mid-run get_subagent_output) */
  liveText?: string;
  /** Last tool event line while running */
  lastTool?: string;
  /** Tool/model steps completed so far */
  steps?: number;
}

export interface SubagentRunResult {
  id: string;
  status: SubagentStatus;
  summary: string;
  text: string;
  error?: string;
  worktreePath?: string;
  steps: number;
}
