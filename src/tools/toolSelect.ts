import { GROKCODE_TOOLS } from "./definitions";
import type { ToolDefinition } from "./types";

/**
 * B1 — dynamic tool packs to cut tool-definition tokens per request.
 * Core always on; edit/git/terminal added by intent heuristics (+ permissions).
 */

export type ToolPack =
  | "core"
  | "edit"
  | "git"
  | "terminal"
  | "web"
  | "plan"
  | "subagent";

const PACK_TOOLS: Record<ToolPack, string[]> = {
  core: [
    "read_file",
    "list_dir",
    "grep",
    "get_diagnostics",
    "ask_user_question",
  ],
  edit: ["write_file", "str_replace"],
  git: ["git_status", "git_diff", "git_log", "git_commit"],
  terminal: ["run_terminal"],
  web: ["web_search", "web_fetch"],
  /** Plan mode only: write session plan + present for approval */
  plan: ["update_plan", "exit_plan_mode"],
  /** Parent agent only — nested subagents strip most of this pack (scratchpad kept) */
  subagent: [
    "spawn_subagent",
    "spawn_subagents",
    "get_subagent_output",
    "wait_subagents",
    "cancel_subagent",
    "list_subagents",
    "subagent_scratchpad",
  ],
};

const BY_NAME = new Map(
  GROKCODE_TOOLS.map((t) => [t.function.name, t] as const)
);

export interface ToolSelectOptions {
  userText: string;
  allowRead?: boolean;
  allowWrite?: boolean;
  allowTerminal?: boolean;
  /** When false, web_search/web_fetch are omitted. Default true. */
  allowWeb?: boolean;
  /** Force full set (e.g. user asked for everything). */
  forceFull?: boolean;
  /**
   * Plan mode: read-only explore + update_plan / exit_plan_mode.
   * Blocks edit, terminal, git_commit.
   */
  planMode?: boolean;
  /**
   * Include spawn_subagent tools (parent chat only; disabled inside subagents).
   * Default true for main agent when not planMode.
   */
  allowSubagents?: boolean;
}

export interface ToolSelectResult {
  tools: ToolDefinition[];
  packs: ToolPack[];
  names: string[];
}

/**
 * Infer which packs to enable from the latest user message.
 * Default coding stance: core + edit (most agent turns need both).
 */
export function inferToolPacks(userText: string): ToolPack[] {
  const t = (userText || "").toLowerCase();
  const packs = new Set<ToolPack>(["core", "edit"]);

  if (
    /\b(git|commit|branch|merge|rebase|diff|pr\b|pull request|stage|stash|checkout|push|pull)\b/i.test(
      t
    )
  ) {
    packs.add("git");
  }

  if (
    /\b(test|build|npm|pnpm|yarn|cargo|pytest|jest|vitest|make\b|compile|lint|typecheck|tsc\b|docker|install|run_terminal|shell|powershell|bash)\b/i.test(
      t
    )
  ) {
    packs.add("terminal");
  }

  if (
    /\b(search|web|internet|google|docs?|documentation|stackoverflow|how to|what is|latest|news|release notes|changelog|http|https|url|website|browse|look up|lookup)\b/i.test(
      t
    )
  ) {
    packs.add("web");
  }

  // Explore-only: still keep edit available (cheap; avoids missing-tool retries)
  if (
    /\b(only read|read-only|don'?t (edit|change|modify)|no edits)\b/i.test(t)
  ) {
    packs.delete("edit");
  }

  return [...packs];
}

export function toolsForPacks(packs: ToolPack[]): ToolDefinition[] {
  const names = new Set<string>();
  for (const p of packs) {
    for (const n of PACK_TOOLS[p]) {
      names.add(n);
    }
  }
  return [...names]
    .map((n) => BY_NAME.get(n))
    .filter((t): t is ToolDefinition => Boolean(t));
}

export function selectTools(opts: ToolSelectOptions): ToolSelectResult {
  const allowSub =
    opts.allowSubagents !== false && opts.planMode !== true;

  // Plan mode: explore + plan tools only (no project mutations)
  if (opts.planMode) {
    let packs: ToolPack[] = ["core", "plan"];
    if (opts.allowRead !== false) {
      packs = ["core", "git", "plan"];
    }
    if (opts.allowWeb !== false) {
      packs = [...packs, "web"];
    }
    // Strip git_commit from plan mode even if git pack is on
    let tools = toolsForPacks(packs).filter(
      (t) => t.function.name !== "git_commit"
    );
    tools = filterByPerms(
      tools,
      opts.allowRead !== false,
      /* allowWrite for update_plan handled as plan tools */ true,
      false,
      opts.allowWeb !== false,
      true,
      false
    );
    // Ensure plan tools present
    const planTools = toolsForPacks(["plan"]);
    const names = new Set(tools.map((t) => t.function.name));
    for (const t of planTools) {
      if (!names.has(t.function.name)) {
        tools = [...tools, t];
      }
    }
    return {
      tools,
      packs: [...new Set(packs)],
      names: tools.map((t) => t.function.name),
    };
  }

  if (opts.forceFull) {
    const all = filterByPerms(
      [...GROKCODE_TOOLS],
      opts.allowRead !== false,
      opts.allowWrite !== false,
      opts.allowTerminal !== false,
      opts.allowWeb !== false,
      false,
      allowSub
    );
    return {
      tools: all,
      packs: allowSub
        ? ["core", "edit", "git", "terminal", "web", "subagent"]
        : ["core", "edit", "git", "terminal", "web"],
      names: all.map((t) => t.function.name),
    };
  }

  let packs = inferToolPacks(opts.userText);

  // Web is always useful for docs/errors — include when enabled (small tool set)
  if (opts.allowWeb !== false && !packs.includes("web")) {
    packs = [...packs, "web"];
  }

  // Subagents available to parent (always offer when enabled — small tool set)
  if (allowSub && !packs.includes("subagent")) {
    packs = [...packs, "subagent"];
  }

  // Permissions filter packs
  if (opts.allowRead === false) {
    packs = packs.filter((p) => p !== "core");
  }
  if (opts.allowWrite === false) {
    packs = packs.filter((p) => p !== "edit");
  }
  if (opts.allowTerminal === false) {
    packs = packs.filter((p) => p !== "terminal");
  }
  if (opts.allowWeb === false) {
    packs = packs.filter((p) => p !== "web");
  }
  // Plan tools only in plan mode
  packs = packs.filter((p) => p !== "plan");
  if (!allowSub) {
    packs = packs.filter((p) => p !== "subagent");
  }

  // Always keep at least core when read allowed
  if (opts.allowRead !== false && !packs.includes("core")) {
    packs = ["core", ...packs];
  }

  // If write-only somehow empty, fall back to core
  if (packs.length === 0 && opts.allowRead !== false) {
    packs = ["core"];
  }

  let tools = toolsForPacks(packs);
  tools = filterByPerms(
    tools,
    opts.allowRead !== false,
    opts.allowWrite !== false,
    opts.allowTerminal !== false,
    opts.allowWeb !== false,
    false,
    allowSub
  );

  return {
    tools,
    packs,
    names: tools.map((t) => t.function.name),
  };
}

/**
 * Expand packs mid-loop if the model requested a disabled tool (B1 recovery).
 */
export function expandPacksForMissingTool(
  current: ToolPack[],
  missingName: string,
  perms: {
    allowWrite?: boolean;
    allowTerminal?: boolean;
    allowWeb?: boolean;
    planMode?: boolean;
  }
): ToolPack[] | null {
  const name = missingName || "";
  // Never expand destructive packs during plan mode
  if (perms.planMode) {
    if (name === "update_plan" || name === "exit_plan_mode") {
      if (!current.includes("plan")) {
        return [...current, "plan"];
      }
    }
    return null;
  }
  const next = new Set(current);
  let changed = false;

  if (
    (name === "write_file" || name === "str_replace") &&
    perms.allowWrite !== false
  ) {
    if (!next.has("edit")) {
      next.add("edit");
      changed = true;
    }
  }
  if (name.startsWith("git_") && !next.has("git")) {
    next.add("git");
    changed = true;
  }
  if (
    name === "run_terminal" &&
    perms.allowTerminal !== false &&
    !next.has("terminal")
  ) {
    next.add("terminal");
    changed = true;
  }
  if (
    (name === "web_search" || name === "web_fetch") &&
    perms.allowWeb !== false &&
    !next.has("web")
  ) {
    next.add("web");
    changed = true;
  }
  if (
    (name === "read_file" ||
      name === "grep" ||
      name === "list_dir" ||
      name === "get_diagnostics") &&
    !next.has("core")
  ) {
    next.add("core");
    changed = true;
  }

  return changed ? [...next] : null;
}

function filterByPerms(
  tools: ToolDefinition[],
  allowRead: boolean,
  allowWrite: boolean,
  allowTerminal: boolean,
  allowWeb = true,
  allowPlanTools = false,
  allowSubagents = false
): ToolDefinition[] {
  return tools.filter((t) => {
    const n = t.function.name;
    // Parent orchestration tools
    if (
      n === "spawn_subagent" ||
      n === "spawn_subagents" ||
      n === "get_subagent_output" ||
      n === "wait_subagents" ||
      n === "cancel_subagent" ||
      n === "list_subagents"
    ) {
      return allowSubagents;
    }
    // Shared notes: parent always when subagents on; children inject tool themselves
    if (n === "subagent_scratchpad") {
      return allowSubagents;
    }
    if (n === "update_plan" || n === "exit_plan_mode") {
      return allowPlanTools;
    }
    if (n === "ask_user_question") {
      return allowRead;
    }
    if (
      n === "read_file" ||
      n === "grep" ||
      n === "list_dir" ||
      n === "get_diagnostics" ||
      n.startsWith("git_")
    ) {
      // git uses read paths; git_commit is write-ish but permission is separate confirm
      if (n === "git_commit") {
        return allowWrite;
      }
      return allowRead;
    }
    if (n === "write_file" || n === "str_replace") {
      return allowWrite;
    }
    if (n === "run_terminal") {
      return allowTerminal;
    }
    if (n === "web_search" || n === "web_fetch") {
      return allowWeb;
    }
    return true;
  });
}
