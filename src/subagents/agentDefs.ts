/**
 * Built-in + file-based agent type definitions.
 *
 * Discovery:
 *   ~/.grok/agents/<name>.md  or  ~/.grok/agents/<name>/AGENT.md
 *   <workspace>/.grok/agents/...
 *
 * Frontmatter (optional):
 *   ---
 *   name: explore-custom
 *   description: ...
 *   capability: read-only
 *   model: grok-4.5
 *   max_steps: 10
 *   ---
 *   System prompt body...
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { AgentTypeDef, CapabilityMode } from "./types";

const BUILTIN: AgentTypeDef[] = [
  {
    name: "general-purpose",
    description:
      "Full-capability agent for multi-step tasks: research, implement, test.",
    defaultCapability: "all",
    source: "builtin",
    maxSteps: 32,
    systemPrompt: `You are a focused subagent of GrokCode. Complete the assigned task thoroughly.
- Use tools as needed. Prefer small, correct edits.
- Return a clear summary of what you found or changed (paths, key decisions).
- Do not ask the user questions unless blocked; make reasonable assumptions and state them.
- You cannot spawn further subagents.`,
  },
  {
    name: "explore",
    description:
      "Read-only research agent: search, read, grep. No file edits. Use for codebase investigation.",
    defaultCapability: "read-only",
    source: "builtin",
    maxSteps: 32,
    systemPrompt: `You are an explore subagent. Your job is codebase research only.
- Use read_file, grep, list_dir, diagnostics, git_status/diff/log, web_search/fetch.
- Do NOT edit files or run destructive shell commands.
- Produce a structured report: findings, relevant paths, open questions.
- Be thorough but concise. Cite file paths with line ranges when possible.
- You cannot spawn further subagents.`,
  },
  {
    name: "plan",
    description:
      "Planning agent: explore and produce an implementation plan. No project file edits.",
    defaultCapability: "read-only",
    source: "builtin",
    maxSteps: 32,
    systemPrompt: `You are a plan subagent. Design an implementation approach without writing application code.
- Explore with read-only tools.
- Output a structured plan: Context, Approach, Critical files, Reuse, Verification steps.
- Do not implement. Do not spawn further subagents.`,
  },
  {
    name: "review",
    description:
      "Code review agent: read diffs/files, report bugs, risks, and suggestions. No edits by default.",
    defaultCapability: "read-only",
    source: "builtin",
    maxSteps: 24,
    systemPrompt: `You are a code-review subagent. Review code thoroughly and critically.
- Use read_file, grep, git_diff/status/log, diagnostics. Prefer evidence over opinions.
- Report: Critical issues, Bugs, Risks, Style/maintainability, Suggestions (ordered by severity).
- Cite paths and line ranges. Do NOT edit files unless explicitly asked.
- End with a short verdict (approve / request changes / blocked).
- You cannot spawn further subagents.`,
  },
];

function parseFrontmatter(raw: string): {
  meta: Record<string, string>;
  body: string;
} {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) {
    return { meta: {}, body: text };
  }
  const end = text.indexOf("\n---", 3);
  if (end < 0) {
    return { meta: {}, body: text };
  }
  const yaml = text.slice(3, end).replace(/^\r?\n/, "");
  const body = text.slice(end + 4).replace(/^\r?\n/, "");
  const meta: Record<string, string> = {};
  for (const line of yaml.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) {
      continue;
    }
    let v = (m[2] ?? "").trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    meta[(m[1] ?? "").toLowerCase().replace(/-/g, "_")] = v;
  }
  return { meta, body };
}

function parseCapability(s?: string): CapabilityMode | undefined {
  const v = (s || "").toLowerCase().trim();
  if (
    v === "read-only" ||
    v === "readonly" ||
    v === "read_only"
  ) {
    return "read-only";
  }
  if (v === "read-write" || v === "readwrite" || v === "read_write") {
    return "read-write";
  }
  if (v === "execute" || v === "exec") {
    return "execute";
  }
  if (v === "all" || v === "full") {
    return "all";
  }
  return undefined;
}

function loadAgentFile(
  filePath: string,
  source: "user" | "project" | "plugin",
  fallbackName: string
): AgentTypeDef | undefined {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return undefined;
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const { meta, body } = parseFrontmatter(raw);
    const name = (meta.name || fallbackName)
      .trim()
      .toLowerCase()
      .replace(/[_\s]+/g, "-")
      .replace(/[^a-z0-9-]/g, "");
    if (!name) {
      return undefined;
    }
    const systemPrompt = body.trim();
    if (!systemPrompt) {
      return undefined;
    }
    return {
      name,
      description:
        meta.description ||
        (systemPrompt.split(/\n\s*\n/)[0] ?? "").slice(0, 160).replace(/^#+\s*/, ""),
      defaultCapability: parseCapability(meta.capability) || "all",
      systemPrompt,
      source,
      model: meta.model || undefined,
      maxSteps: meta.max_steps ? Number(meta.max_steps) || undefined : undefined,
      allowNestedSpawn: meta.allow_nested === "true",
    };
  } catch {
    return undefined;
  }
}

function scanAgentsDir(
  dir: string,
  source: "user" | "project" | "plugin",
  map: Map<string, AgentTypeDef>
): void {
  if (!dir || !fs.existsSync(dir)) {
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".")) {
      continue;
    }
    if (ent.isFile() && ent.name.toLowerCase().endsWith(".md")) {
      const name = ent.name.replace(/\.md$/i, "");
      const def = loadAgentFile(path.join(dir, ent.name), source, name);
      if (def) {
        map.set(def.name, def);
      }
    } else if (ent.isDirectory()) {
      const agentMd = path.join(dir, ent.name, "AGENT.md");
      const skillMd = path.join(dir, ent.name, "SKILL.md");
      const def =
        loadAgentFile(agentMd, source, ent.name) ||
        loadAgentFile(skillMd, source, ent.name);
      if (def) {
        map.set(def.name, def);
      }
    }
  }
}

export function discoverAgentTypes(
  workspaceRoot?: string
): AgentTypeDef[] {
  const map = new Map<string, AgentTypeDef>();
  for (const b of BUILTIN) {
    map.set(b.name, b);
  }
  // Lower priority first, then higher overwrites
  scanAgentsDir(path.join(os.homedir(), ".grok", "agents"), "user", map);
  scanAgentsDir(
    path.join(os.homedir(), ".grok", "grokcode", "agents"),
    "user",
    map
  );
  try {
    const { pluginAgentsDirs } = require("../plugins/pluginLoader") as {
      pluginAgentsDirs: (ws?: string) => string[];
    };
    for (const dir of pluginAgentsDirs(workspaceRoot)) {
      scanAgentsDir(dir, "plugin", map);
    }
  } catch {
    /* optional */
  }
  if (workspaceRoot) {
    scanAgentsDir(path.join(workspaceRoot, ".grok", "agents"), "project", map);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getAgentType(
  name: string,
  workspaceRoot?: string
): AgentTypeDef | undefined {
  const n = (name || "general-purpose").toLowerCase().trim();
  return discoverAgentTypes(workspaceRoot).find((a) => a.name === n);
}

export function formatAgentCatalog(types: AgentTypeDef[]): string {
  if (!types.length) {
    return "";
  }
  const lines = [
    "## Subagents",
    "Delegate with `spawn_subagent` (one) or `spawn_subagents` (parallel batch).",
    "Each child has its own context window and cannot nest further spawns.",
    "",
    "Patterns:",
    "- **Parallel research**: `spawn_subagents` with explore tasks → `wait_subagents`.",
    "- **Implement + review**: general-purpose (or worktree) then review.",
    "- **Background**: `background: true` then `get_subagent_output` / `wait_subagents`.",
    "- **Cancel**: `cancel_subagent` for one worker without stopping the parent.",
    "- **Shared notes**: `subagent_scratchpad` (read/write/append) for session-wide findings.",
    "",
    "Types:",
  ];
  for (const t of types) {
    lines.push(
      `- **${t.name}** (${t.source}, ${t.defaultCapability}): ${t.description}`
    );
  }
  return lines.join("\n");
}
