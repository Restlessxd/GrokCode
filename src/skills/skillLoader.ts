/**
 * Claude Code / Grok–style skills discovery and loading.
 *
 * Locations (higher priority wins on name collision):
 *   1. <workspace>/.grok/skills/<name>/SKILL.md
 *   2. <workspace>/.claude/skills/<name>/SKILL.md
 *   3. <workspace>/.agents/skills/<name>/SKILL.md
 *   4. ~/.grok/skills/<name>/SKILL.md
 *   5. ~/.grok/bundled/skills/<name>/SKILL.md
 *   6. ~/.claude/skills/<name>/SKILL.md
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { estimateTokensLocal } from "../api/localTokenizer";

export type SkillSource =
  | "project"
  | "project-claude"
  | "project-agents"
  | "plugin"
  | "user"
  | "bundled"
  | "user-claude";

export interface SkillInfo {
  name: string;
  description: string;
  whenToUse?: string;
  /** Absolute path to SKILL.md */
  skillPath: string;
  /** Skill directory */
  dir: string;
  source: SkillSource;
  userInvocable: boolean;
  disableModelInvocation: boolean;
  argsHint?: string;
  /** Markdown body without frontmatter */
  body: string;
}

export interface SkillCatalogEntry {
  name: string;
  description: string;
  source: SkillSource;
  argsHint?: string;
  userInvocable: boolean;
  disableModelInvocation: boolean;
}

const MAX_BODY_CHARS = 40_000;
const MAX_DESC_CHARS = 400;
const MAX_SKILLS_IN_PROMPT = 48;

const SOURCE_PRIORITY: Record<SkillSource, number> = {
  project: 100,
  "project-claude": 90,
  "project-agents": 85,
  plugin: 55,
  user: 50,
  bundled: 40,
  "user-claude": 30,
};

export function grokUserHome(): string {
  return path.join(os.homedir(), ".grok");
}

/** ~/.grok/projects/<workspaceFolderName>/ */
export function projectMemoryDir(workspaceFolderName: string): string {
  const safe = sanitizeProjectName(workspaceFolderName);
  return path.join(grokUserHome(), "projects", safe);
}

/** Global per-project instructions: ~/.grok/projects/<name>/GROK.md */
export function globalProjectGrokMd(workspaceFolderName: string): string {
  return path.join(projectMemoryDir(workspaceFolderName), "GROK.md");
}

export function sanitizeProjectName(name: string): string {
  const base = path.basename(String(name || "workspace").trim()) || "workspace";
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 120) || "workspace";
}

interface Frontmatter {
  name?: string;
  description?: string;
  whenToUse?: string;
  userInvocable?: boolean;
  disableModelInvocation?: boolean;
  argumentHint?: string;
  [key: string]: unknown;
}

function parseFrontmatter(raw: string): { meta: Frontmatter; body: string } {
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
  return { meta: parseSimpleYaml(yaml), body };
}

/** Minimal YAML subset for skill frontmatter (no external deps). */
function parseSimpleYaml(yaml: string): Frontmatter {
  const meta: Frontmatter = {};
  const lines = yaml.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) {
      i += 1;
      continue;
    }
    const key = m[1] ?? "";
    let val = (m[2] ?? "").trim();
    // Multi-line `>` or `|` blocks
    if (val === ">" || val === "|" || val === ">-" || val === "|-") {
      const parts: string[] = [];
      i += 1;
      while (i < lines.length) {
        const next = lines[i] ?? "";
        if (/^\S/.test(next) && /:/.test(next)) {
          break;
        }
        parts.push(next.replace(/^\s{2}/, ""));
        i += 1;
      }
      val = parts.join("\n").trim();
      meta[normalizeKey(key)] = val;
      continue;
    }
    // Strip quotes
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    meta[normalizeKey(key)] = coerceYamlValue(val);
    i += 1;
  }
  return meta;
}

function normalizeKey(key: string): string {
  // kebab-case → camelCase for known fields
  const map: Record<string, string> = {
    name: "name",
    description: "description",
    "when-to-use": "whenToUse",
    when_to_use: "whenToUse",
    "user-invocable": "userInvocable",
    user_invocable: "userInvocable",
    "disable-model-invocation": "disableModelInvocation",
    disable_model_invocation: "disableModelInvocation",
    "argument-hint": "argumentHint",
    argument_hint: "argumentHint",
  };
  return map[key] || key;
}

function coerceYamlValue(val: string): unknown {
  if (val === "true") {
    return true;
  }
  if (val === "false") {
    return false;
  }
  return val;
}

function normalizeSkillName(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

function firstParagraph(body: string): string {
  const t = body.trim();
  if (!t) {
    return "";
  }
  const para = t.split(/\n\s*\n/)[0] || t;
  return para.replace(/^#+\s*.*\n?/, "").trim().slice(0, MAX_DESC_CHARS);
}

function scanSkillsRoot(
  root: string,
  source: SkillSource,
  out: Map<string, SkillInfo>
): void {
  if (!root || !fs.existsSync(root)) {
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) {
      continue;
    }
    if (ent.name.startsWith(".") || ent.name === "node_modules") {
      continue;
    }
    const dir = path.join(root, ent.name);
    const skillPath = path.join(dir, "SKILL.md");
    if (!fs.existsSync(skillPath)) {
      continue;
    }
    try {
      const raw = fs.readFileSync(skillPath, "utf8");
      const { meta, body } = parseFrontmatter(raw);
      const name =
        normalizeSkillName(String(meta.name || ent.name)) ||
        normalizeSkillName(ent.name);
      if (!name) {
        continue;
      }
      const existing = out.get(name);
      if (
        existing &&
        SOURCE_PRIORITY[existing.source] >= SOURCE_PRIORITY[source]
      ) {
        continue; // higher priority already present
      }
      let description = String(meta.description || "").trim();
      if (!description) {
        description = firstParagraph(body) || `Skill ${name}`;
      }
      if (description.length > MAX_DESC_CHARS) {
        description = description.slice(0, MAX_DESC_CHARS - 1) + "…";
      }
      let bodyText = body.trim();
      if (bodyText.length > MAX_BODY_CHARS) {
        bodyText =
          bodyText.slice(0, MAX_BODY_CHARS) + "\n\n…[skill body truncated]";
      }
      out.set(name, {
        name,
        description,
        whenToUse:
          typeof meta.whenToUse === "string"
            ? meta.whenToUse.trim().slice(0, MAX_DESC_CHARS)
            : undefined,
        skillPath,
        dir,
        source,
        userInvocable: meta.userInvocable !== false,
        disableModelInvocation: meta.disableModelInvocation === true,
        argsHint:
          typeof meta.argumentHint === "string"
            ? meta.argumentHint
            : undefined,
        body: bodyText,
      });
    } catch {
      // skip unreadable skill
    }
  }
}

/**
 * Discover skills for a workspace. Higher-priority locations override lower.
 */
export function discoverSkills(workspaceRoot?: string): SkillInfo[] {
  const map = new Map<string, SkillInfo>();
  const home = grokUserHome();

  // Lower priority first, then higher overwrites
  scanSkillsRoot(path.join(home, "claude", "skills"), "user-claude", map);
  // also ~/.claude/skills
  scanSkillsRoot(path.join(os.homedir(), ".claude", "skills"), "user-claude", map);
  scanSkillsRoot(path.join(home, "bundled", "skills"), "bundled", map);
  scanSkillsRoot(path.join(home, "skills"), "user", map);

  // Grok Build plugins (enabled only)
  try {
    // Lazy require to avoid circular imports at module load
    const { pluginSkillsDirs } = require("../plugins/pluginLoader") as {
      pluginSkillsDirs: (ws?: string) => string[];
    };
    for (const dir of pluginSkillsDirs(workspaceRoot)) {
      scanSkillsRoot(dir, "plugin", map);
    }
  } catch {
    /* plugins module optional at bootstrap */
  }

  if (workspaceRoot) {
    scanSkillsRoot(
      path.join(workspaceRoot, ".agents", "skills"),
      "project-agents",
      map
    );
    scanSkillsRoot(
      path.join(workspaceRoot, ".claude", "skills"),
      "project-claude",
      map
    );
    scanSkillsRoot(
      path.join(workspaceRoot, ".grok", "skills"),
      "project",
      map
    );
  }

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function findSkill(
  skills: SkillInfo[],
  name: string
): SkillInfo | undefined {
  const n = normalizeSkillName(name);
  if (!n) {
    return undefined;
  }
  return skills.find((s) => s.name === n);
}

/** Parse `/skillname args` when skillname is not a built-in command. */
export function parseSkillSlash(
  text: string,
  skills: SkillInfo[]
): { skill: SkillInfo; args: string } | null {
  const trimmed = text.trim();
  const m = /^\/([a-zA-Z][\w-]*)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!m) {
    return null;
  }
  const token = m[1] ?? "";
  // Qualified forms: user:name, project:name, local:name
  const q = /^(user|project|local|repo|bundled):([a-zA-Z][\w-]*)$/i.exec(
    token
  );
  let skill: SkillInfo | undefined;
  if (q) {
    const want = normalizeSkillName(q[2] ?? "");
    const src = (q[1] ?? "").toLowerCase();
    skill = skills.find((s) => {
      if (s.name !== want) {
        return false;
      }
      if (src === "user") {
        return s.source === "user" || s.source === "user-claude";
      }
      if (src === "project" || src === "local" || src === "repo") {
        return (
          s.source === "project" ||
          s.source === "project-claude" ||
          s.source === "project-agents"
        );
      }
      if (src === "bundled") {
        return s.source === "bundled";
      }
      return true;
    });
  } else {
    skill = findSkill(skills, token);
  }
  if (!skill || !skill.userInvocable) {
    return null;
  }
  return { skill, args: (m[2] || "").trim() };
}

/**
 * Lightweight auto-match: skill description / when-to-use vs user text.
 * Returns best match above threshold, or undefined.
 */
export function matchSkillForPrompt(
  userText: string,
  skills: SkillInfo[]
): SkillInfo | undefined {
  const text = userText.trim().toLowerCase();
  if (text.length < 8) {
    return undefined;
  }
  let best: { skill: SkillInfo; score: number } | undefined;
  for (const skill of skills) {
    if (skill.disableModelInvocation) {
      continue;
    }
    const hay = `${skill.description} ${skill.whenToUse || ""}`.toLowerCase();
    // Direct /name already handled elsewhere
    if (text.includes(`/${skill.name}`)) {
      return skill;
    }
    // Phrase "use the X skill" / "use skill X"
    if (
      new RegExp(
        `\\b(use|run|invoke|apply)\\s+(the\\s+)?${escapeRe(skill.name)}\\b`,
        "i"
      ).test(userText)
    ) {
      return skill;
    }
    const tokens = tokenize(hay);
    if (tokens.length < 2) {
      continue;
    }
    let hits = 0;
    for (const t of tokens) {
      if (t.length < 4) {
        continue;
      }
      if (text.includes(t)) {
        hits += 1;
      }
    }
    const score = hits / Math.max(4, Math.min(tokens.length, 12));
    // Prefer skills whose description explicitly says "use when"
    const whenBoost =
      skill.whenToUse && textIncludesAny(text, tokenize(skill.whenToUse))
        ? 0.25
        : 0;
    const total = score + whenBoost;
    if (total >= 0.45 && (!best || total > best.score)) {
      best = { skill, score: total };
    }
  }
  return best?.skill;
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9/+-]+/)
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

function textIncludesAny(text: string, tokens: string[]): boolean {
  let n = 0;
  for (const t of tokens) {
    if (t.length >= 4 && text.includes(t)) {
      n += 1;
    }
  }
  return n >= 2;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "when",
  "that",
  "this",
  "from",
  "your",
  "use",
  "using",
  "user",
  "wants",
  "want",
  "asks",
  "ask",
  "about",
  "into",
  "also",
  "will",
  "should",
  "must",
  "have",
  "has",
  "are",
  "any",
  "all",
  "not",
  "you",
  "can",
  "how",
  "what",
  "skill",
]);

/** Compact catalog for system prompt (model auto-discovery). */
export function formatSkillsCatalog(skills: SkillInfo[]): string {
  if (!skills.length) {
    return "";
  }
  const list = skills.slice(0, MAX_SKILLS_IN_PROMPT);
  const lines = [
    "## Available skills",
    "Reusable procedures (Claude Code / Grok style). When a skill matches the task:",
    "- Prefer the skill's steps over improvising.",
    "- User can invoke explicitly with `/skill-name [args]`.",
    "- Skills may include `scripts/` and `references/` under their directory — use read_file / run_terminal as needed.",
    "",
  ];
  for (const s of list) {
    const inv = s.disableModelInvocation
      ? " [slash-only]"
      : s.userInvocable
        ? ""
        : " [model-only]";
    const src = s.source.startsWith("project")
      ? "project"
      : s.source === "bundled"
        ? "bundled"
        : "user";
    lines.push(
      `- **/${s.name}** (${src}${inv}): ${s.description.replace(/\s+/g, " ").trim()}`
    );
    if (s.whenToUse) {
      lines.push(`  When: ${s.whenToUse.replace(/\s+/g, " ").trim()}`);
    }
    lines.push(`  Path: ${s.skillPath}`);
  }
  if (skills.length > list.length) {
    lines.push(`…(+${skills.length - list.length} more skills not listed)`);
  }
  return lines.join("\n");
}

/** Full skill body injection for the active turn. */
export function formatSkillActivation(
  skill: SkillInfo,
  args?: string
): string {
  const parts = [
    `## Active skill: /${skill.name}`,
    `Source: ${skill.source} · ${skill.skillPath}`,
    "",
    "Follow these skill instructions carefully for this turn.",
  ];
  if (args?.trim()) {
    parts.push("", "### User arguments", args.trim());
  }
  parts.push("", "### Skill instructions", skill.body);
  // Hint about sibling assets
  try {
    const kids = fs.readdirSync(skill.dir);
    const extras = kids.filter(
      (k) =>
        k !== "SKILL.md" &&
        !k.startsWith(".") &&
        (k === "scripts" ||
          k === "references" ||
          k === "templates" ||
          k.endsWith(".md") ||
          k.endsWith(".py") ||
          k.endsWith(".js") ||
          k.endsWith(".ts"))
    );
    if (extras.length) {
      parts.push(
        "",
        "### Skill package files",
        extras.map((e) => `- ${path.join(skill.dir, e)}`).join("\n")
      );
    }
  } catch {
    // ignore
  }
  return parts.join("\n");
}

export function skillsToSlashEntries(
  skills: SkillInfo[]
): SkillCatalogEntry[] {
  return skills
    .filter((s) => s.userInvocable)
    .map((s) => ({
      name: s.name,
      description: s.description.slice(0, 120),
      source: s.source,
      argsHint: s.argsHint || "[args]",
      userInvocable: s.userInvocable,
      disableModelInvocation: s.disableModelInvocation,
    }));
}

/** Cache with mtime invalidation for discoverSkills. */
let skillsCache:
  | {
      key: string;
      at: number;
      skills: SkillInfo[];
    }
  | undefined;

export function getSkillsCached(workspaceRoot?: string): SkillInfo[] {
  const key = workspaceRoot || "";
  const now = Date.now();
  if (
    skillsCache &&
    skillsCache.key === key &&
    now - skillsCache.at < 5_000
  ) {
    return skillsCache.skills;
  }
  const skills = discoverSkills(workspaceRoot);
  skillsCache = { key, at: now, skills };
  return skills;
}

export function invalidateSkillsCache(): void {
  skillsCache = undefined;
}

/** Per-skill token estimates for Settings UI. */
export interface SkillTokenRow {
  name: string;
  description: string;
  source: SkillSource;
  skillPath: string;
  userInvocable: boolean;
  disableModelInvocation: boolean;
  /** Tokens if this skill appears only in the system catalog line. */
  catalogTokens: number;
  /** Tokens for full body injection when skill is activated. */
  bodyTokens: number;
  /** catalog + body (activation total for this skill). */
  totalTokens: number;
  argsHint?: string;
  whenToUse?: string;
}

export interface SkillsTokenReport {
  skills: SkillTokenRow[];
  count: number;
  /** Sum of catalog line tokens (always in system prompt). */
  catalogTokens: number;
  /** Sum of body tokens (only when a skill is activated). */
  bodyTokens: number;
  /** Catalog text block tokens (formatted section, closer to real system cost). */
  catalogBlockTokens: number;
  /** Largest body (worst single activation). */
  maxBodyTokens: number;
}

/**
 * Build token report for Settings: list skills + local token estimates.
 * Catalog block ≈ what always goes into the system prompt.
 */
export function buildSkillsTokenReport(
  workspaceRoot?: string
): SkillsTokenReport {
  const skills = getSkillsCached(workspaceRoot);
  const rows: SkillTokenRow[] = skills.map((s) => {
    const catalogLine =
      `/${s.name}: ${s.description}` +
      (s.whenToUse ? ` When: ${s.whenToUse}` : "");
    const catalogTokens = estimateTokensLocal(catalogLine).count;
    const bodyTokens = estimateTokensLocal(
      formatSkillActivation(s, "")
    ).count;
    return {
      name: s.name,
      description: s.description,
      source: s.source,
      skillPath: s.skillPath,
      userInvocable: s.userInvocable,
      disableModelInvocation: s.disableModelInvocation,
      catalogTokens,
      bodyTokens,
      totalTokens: catalogTokens + bodyTokens,
      argsHint: s.argsHint,
      whenToUse: s.whenToUse,
    };
  });

  const catalogTokens = rows.reduce((n, r) => n + r.catalogTokens, 0);
  const bodyTokens = rows.reduce((n, r) => n + r.bodyTokens, 0);
  const catalogBlock = formatSkillsCatalog(skills);
  const catalogBlockTokens = catalogBlock
    ? estimateTokensLocal(catalogBlock).count
    : 0;
  const maxBodyTokens = rows.reduce(
    (m, r) => Math.max(m, r.bodyTokens),
    0
  );

  return {
    skills: rows,
    count: rows.length,
    catalogTokens,
    bodyTokens,
    catalogBlockTokens,
    maxBodyTokens,
  };
}
