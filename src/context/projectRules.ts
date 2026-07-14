/**
 * Project instructions / memory (Claude Code–style).
 *
 * Loaded every turn into the dynamic system slice (mtime-cached):
 *
 * Global (per project folder name):
 *   ~/.grok/projects/<workspaceFolderName>/GROK.md
 *
 * Local (workspace root), first match groups accumulate:
 *   .grok/GROK.md, GROK.md
 *   AGENTS.md, CLAUDE.md, CLAUDE.local.md, AGENT.md
 *   .grok/AGENTS.md, .claude/CLAUDE.md, .claude/CLAUDE.local.md
 *   .grokcode/rules.md, .cursorrules
 *   .grok/rules/*.md, .claude/rules/*.md (optional rule packs)
 */

import * as fs from "fs";
import * as path from "path";
import {
  globalProjectGrokMd,
  projectMemoryDir,
  sanitizeProjectName,
} from "../skills/skillLoader";

export interface ProjectRuleFile {
  /** Display label in the system prompt */
  label: string;
  absPath: string;
  /** global | local */
  scope: "global" | "local";
  text: string;
}

const MAX_FILE_CHARS = 14_000;
const MAX_TOTAL_CHARS = 28_000;

/** Single-file candidates relative to workspace root (order = load order). */
const LOCAL_FILE_CANDIDATES = [
  ".grok/GROK.md",
  "GROK.md",
  "AGENTS.md",
  "Agents.md",
  "CLAUDE.md",
  "Claude.md",
  "CLAUDE.local.md",
  "AGENT.md",
  ".grok/AGENTS.md",
  ".claude/CLAUDE.md",
  ".claude/CLAUDE.local.md",
  ".grokcode/rules.md",
  ".cursorrules",
];

const RULES_DIRS = [".grok/rules", ".claude/rules", ".agents/rules"];

const cache = new Map<string, { mtime: number; text: string }>();

function readCached(abs: string, maxChars: number): string | undefined {
  try {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return undefined;
    }
    const st = fs.statSync(abs);
    const hit = cache.get(abs);
    if (hit && hit.mtime === st.mtimeMs) {
      return hit.text;
    }
    let text = fs.readFileSync(abs, "utf8").replace(/^\uFEFF/, "");
    if (text.length > maxChars) {
      text = text.slice(0, maxChars) + "\n…[truncated]";
    }
    cache.set(abs, { mtime: st.mtimeMs, text });
    return text;
  } catch {
    return undefined;
  }
}

function sameFile(a: string, b: string): boolean {
  try {
    return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  } catch {
    return a === b;
  }
}

/**
 * Load all project instruction files for a workspace folder.
 */
export function loadProjectRuleFiles(
  workspaceRoot: string
): ProjectRuleFile[] {
  if (!workspaceRoot) {
    return [];
  }
  const folderName = sanitizeProjectName(path.basename(workspaceRoot));
  const out: ProjectRuleFile[] = [];
  const seen = new Set<string>();

  const push = (
    label: string,
    absPath: string,
    scope: "global" | "local",
    maxChars: number
  ) => {
    const key = path.resolve(absPath).toLowerCase();
    if (seen.has(key)) {
      return;
    }
    // Dedup case-insensitive paths already added
    for (const s of seen) {
      if (sameFile(s, absPath)) {
        return;
      }
    }
    const text = readCached(absPath, maxChars);
    if (!text?.trim()) {
      return;
    }
    seen.add(key);
    out.push({ label, absPath, scope, text: text.trim() });
  };

  // 1) Global project memory (always first — base instructions)
  push(
    `global ~/.grok/projects/${folderName}/GROK.md`,
    globalProjectGrokMd(folderName),
    "global",
    MAX_FILE_CHARS
  );

  // 2) Local named files
  for (const rel of LOCAL_FILE_CANDIDATES) {
    push(rel, path.join(workspaceRoot, rel), "local", MAX_FILE_CHARS);
  }

  // 3) Rules directories (sorted by name for stability)
  for (const relDir of RULES_DIRS) {
    const dir = path.join(workspaceRoot, relDir);
    if (!fs.existsSync(dir)) {
      continue;
    }
    let names: string[] = [];
    try {
      names = fs
        .readdirSync(dir)
        .filter((n) => n.toLowerCase().endsWith(".md"))
        .sort((a, b) => a.localeCompare(b));
    } catch {
      continue;
    }
    for (const n of names) {
      push(
        `${relDir}/${n}`,
        path.join(dir, n),
        "local",
        Math.min(MAX_FILE_CHARS, 8_000)
      );
    }
  }

  return out;
}

/**
 * Format rules section for the system prompt. Respects total budget.
 */
export function formatProjectRulesSection(
  workspaceRoot: string | undefined,
  budget = MAX_TOTAL_CHARS
): string {
  if (!workspaceRoot || budget < 200) {
    return "";
  }
  const files = loadProjectRuleFiles(workspaceRoot);
  if (!files.length) {
    return "";
  }

  const chunks: string[] = [];
  let used = 0;
  for (const f of files) {
    const header = `### ${f.label}`;
    let body = f.text;
    const blockBase = `${header}\n${body}`;
    if (used + blockBase.length + 2 > budget) {
      const room = budget - used - header.length - 20;
      if (room > 120) {
        body = body.slice(0, room) + "\n…[truncated]";
        chunks.push(`${header}\n${body}`);
      }
      break;
    }
    chunks.push(blockBase);
    used += blockBase.length + 2;
  }

  if (!chunks.length) {
    return "";
  }

  return [
    "## Project instructions",
    "Follow these project / user instructions (Claude Code–style memory).",
    "Later sections override earlier ones when they conflict.",
    "",
    ...chunks,
  ].join("\n");
}

export function ensureGlobalProjectDir(workspaceRoot: string): string {
  const folderName = sanitizeProjectName(path.basename(workspaceRoot));
  const dir = projectMemoryDir(folderName);
  fs.mkdirSync(dir, { recursive: true });
  // touch placeholder GROK.md if missing so users find the path
  const md = globalProjectGrokMd(folderName);
  if (!fs.existsSync(md)) {
    fs.writeFileSync(
      md,
      `# ${folderName}\n\nProject-level instructions for GrokCode (global).\n\n` +
        `This file lives at \`~/.grok/projects/${folderName}/GROK.md\` and is ` +
        `merged into context on every chat turn, together with the workspace ` +
        `\`.grok/GROK.md\` (if present).\n`,
      "utf8"
    );
  }
  return dir;
}
