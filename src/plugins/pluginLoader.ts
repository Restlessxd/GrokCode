/**
 * Discover and load Grok Build–compatible plugins.
 *
 * Locations (priority high → low on name collision):
 *   1. <workspace>/.grok/plugins/<name>/
 *   2. <workspace>/.claude/plugins/<name>/
 *   3. ~/.grok/plugins/<name>/  (+ installed-plugins)
 *   4. ~/.claude/plugins/<name>/
 *   5. [plugins].paths / state.paths custom dirs
 */

import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { grokUserHome } from "../config/paths";
import { loadPluginState, matchesPluginRef } from "./pluginState";
import type {
  DiscoveredPlugin,
  PluginComponentCounts,
  PluginManifest,
  PluginScope,
  PluginStateFile,
} from "./types";

function shortHash(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 8);
}

function readJsonFile(file: string): unknown {
  try {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return undefined;
    }
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function loadManifest(root: string): {
  manifest?: PluginManifest;
  manifestPath?: string;
} {
  const candidates = [
    path.join(root, "plugin.json"),
    path.join(root, ".grok-plugin", "plugin.json"),
    path.join(root, ".claude-plugin", "plugin.json"),
  ];
  for (const p of candidates) {
    const raw = readJsonFile(p);
    if (raw && typeof raw === "object") {
      return { manifest: raw as PluginManifest, manifestPath: p };
    }
  }
  return {};
}

function listMdStemNames(dir: string): string[] {
  try {
    if (!fs.existsSync(dir)) {
      return [];
    }
    const names: string[] = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isFile() && ent.name.toLowerCase().endsWith(".md")) {
        names.push(ent.name.replace(/\.md$/i, ""));
      } else if (ent.isDirectory() && !ent.name.startsWith(".")) {
        const skill = path.join(dir, ent.name, "SKILL.md");
        const agent = path.join(dir, ent.name, "AGENT.md");
        if (fs.existsSync(skill) || fs.existsSync(agent)) {
          names.push(ent.name);
        } else if (
          fs.existsSync(path.join(dir, ent.name, `${ent.name}.md`))
        ) {
          names.push(ent.name);
        }
      }
    }
    return names;
  } catch {
    return [];
  }
}

function countHooks(hooksPath: string): number {
  const raw = readJsonFile(hooksPath);
  if (!raw || typeof raw !== "object") {
    return 0;
  }
  const o = raw as Record<string, unknown>;
  // Support GrokCode shape + Claude nested hooks
  let n = 0;
  for (const key of ["pre_tool", "post_edit", "on_stop", "PreToolUse", "PostToolUse", "Stop"]) {
    const v = o[key];
    if (Array.isArray(v)) {
      n += v.length;
    } else if (v && typeof v === "object") {
      // Claude: { matcher: "...", hooks: [...] }
      const hooks = (v as { hooks?: unknown }).hooks;
      if (Array.isArray(hooks)) {
        n += hooks.length;
      }
    }
  }
  // Claude format: { hooks: { PreToolUse: [...] } }
  const nested = o.hooks;
  if (nested && typeof nested === "object") {
    for (const v of Object.values(nested as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        n += v.length;
      }
    }
  }
  return n;
}

function listMcpServerNames(mcpPath: string): string[] {
  const raw = readJsonFile(mcpPath);
  if (!raw || typeof raw !== "object") {
    return [];
  }
  const o = raw as Record<string, unknown>;
  const servers =
    (o.mcpServers as Record<string, unknown> | undefined) ||
    (o.servers as Record<string, unknown> | undefined);
  if (!servers || typeof servers !== "object") {
    return [];
  }
  return Object.keys(servers);
}

function listLspServerNames(lspPath: string): string[] {
  const raw = readJsonFile(lspPath);
  if (!raw || typeof raw !== "object") {
    return [];
  }
  const o = raw as Record<string, unknown>;
  const servers =
    (o.lspServers as Record<string, unknown> | undefined) ||
    (o.servers as Record<string, unknown> | undefined) ||
    o;
  if (!servers || typeof servers !== "object") {
    return [];
  }
  // If top-level looks like servers map
  if (o.lspServers || o.servers) {
    return Object.keys(servers);
  }
  return Object.keys(o).filter((k) => k !== "version" && k !== "name");
}

export function resolvePluginPaths(
  root: string,
  manifest?: PluginManifest
): {
  skillsDir: string;
  agentsDir: string;
  commandsDir: string;
  hooksFile: string;
  mcpFile: string;
  lspFile: string;
} {
  const rel = (override: string | undefined, fallback: string) =>
    path.join(root, override || fallback);
  return {
    skillsDir: rel(manifest?.skills, "skills"),
    agentsDir: rel(manifest?.agents, "agents"),
    commandsDir: rel(manifest?.commands, "commands"),
    hooksFile: rel(manifest?.hooks, path.join("hooks", "hooks.json")),
    mcpFile: rel(manifest?.mcpServers, ".mcp.json"),
    lspFile: rel(manifest?.lspServers, ".lsp.json"),
  };
}

function inventory(
  root: string,
  manifest?: PluginManifest
): PluginComponentCounts {
  const p = resolvePluginPaths(root, manifest);
  // skills may be skills/<name>/SKILL.md
  const skills = listMdStemNames(p.skillsDir);
  // also scan flat SKILL.md under skills if nested empty
  const agents = listMdStemNames(p.agentsDir);
  const commands = listMdStemNames(p.commandsDir);
  return {
    skills,
    agents,
    commands,
    hooks: countHooks(p.hooksFile),
    mcpServers: listMcpServerNames(p.mcpFile),
    lspServers: listLspServerNames(p.lspFile),
  };
}

function authorName(m?: PluginManifest): string | undefined {
  if (!m?.author) {
    return undefined;
  }
  if (typeof m.author === "string") {
    return m.author;
  }
  return m.author.name;
}

function looksLikePluginRoot(dir: string): boolean {
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return false;
  }
  const markers = [
    "plugin.json",
    path.join(".grok-plugin", "plugin.json"),
    path.join(".claude-plugin", "plugin.json"),
    "skills",
    "agents",
    "commands",
    path.join("hooks", "hooks.json"),
    ".mcp.json",
    ".lsp.json",
  ];
  return markers.some((m) => fs.existsSync(path.join(dir, m)));
}

function discoverInContainer(
  container: string,
  scope: PluginScope,
  state: PluginStateFile,
  out: Map<string, DiscoveredPlugin>
): void {
  if (!container || !fs.existsSync(container)) {
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(container, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith(".")) {
      continue;
    }
    const root = path.join(container, ent.name);
    if (!looksLikePluginRoot(root)) {
      continue;
    }
    addPlugin(root, scope, state, out, ent.name);
  }
}

function addPlugin(
  root: string,
  scope: PluginScope,
  state: PluginStateFile,
  out: Map<string, DiscoveredPlugin>,
  fallbackName?: string
): void {
  const abs = path.resolve(root);
  if (!looksLikePluginRoot(abs)) {
    return;
  }
  const { manifest, manifestPath } = loadManifest(abs);
  const name = String(manifest?.name || fallbackName || path.basename(abs))
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9.-]/g, "")
    .slice(0, 64);
  if (!name) {
    return;
  }
  const id = `${scope}/${shortHash(abs)}/${name}`;
  // Higher priority scopes replace lower
  const existing = out.get(name);
  const scopeRank: Record<PluginScope, number> = {
    project: 100,
    "project-claude": 90,
    installed: 70,
    user: 60,
    custom: 50,
    session: 110,
  };
  if (existing && scopeRank[existing.scope] >= scopeRank[scope]) {
    return;
  }

  const components = inventory(abs, manifest);
  // Default: enabled unless disabled; project plugins need enabled list OR not in disabled
  // Grok Build: plugins disabled by default unless in enabled — for UX we enable user/installed by default
  const defaultOn =
    scope === "user" ||
    scope === "installed" ||
    scope === "custom" ||
    scope === "session";
  let enabled = defaultOn;
  if (matchesPluginRef(state.disabled, { id, name })) {
    enabled = false;
  }
  if (matchesPluginRef(state.enabled, { id, name })) {
    enabled = true;
  }
  // Trust: user/installed/custom/session auto; project requires explicit trust
  let trusted =
    scope === "user" ||
    scope === "installed" ||
    scope === "custom" ||
    scope === "session";
  if (matchesPluginRef(state.trusted, { id, name })) {
    trusted = true;
  }
  // Project plugins not trusted unless listed
  if (scope === "project" || scope === "project-claude") {
    trusted = matchesPluginRef(state.trusted, { id, name });
  }

  out.set(name, {
    id,
    name,
    version: String(manifest?.version || "0.0.0"),
    description: String(manifest?.description || "").trim(),
    scope,
    root: abs,
    enabled,
    trusted,
    components,
    homepage: manifest?.homepage,
    author: authorName(manifest),
    manifestPath,
  });
}

/**
 * Discover all plugins for a workspace (enabled + disabled).
 */
export function discoverPlugins(workspaceRoot?: string): DiscoveredPlugin[] {
  const state = loadPluginState();
  const map = new Map<string, DiscoveredPlugin>();
  const home = grokUserHome();

  // Lower priority first
  for (const p of state.paths) {
    const expanded = p.replace(/^~(?=$|[\\/])/, os.homedir());
    const abs = path.resolve(expanded);
    if (looksLikePluginRoot(abs)) {
      addPlugin(abs, "custom", state, map);
    } else {
      discoverInContainer(abs, "custom", state, map);
    }
  }

  discoverInContainer(path.join(os.homedir(), ".claude", "plugins"), "user", state, map);
  discoverInContainer(path.join(home, "plugins"), "user", state, map);
  discoverInContainer(path.join(home, "installed-plugins"), "installed", state, map);

  // Installed records (may point outside standard dirs)
  for (const rec of Object.values(state.installed)) {
    if (rec.installPath && fs.existsSync(rec.installPath)) {
      addPlugin(rec.installPath, "installed", state, map, rec.name);
    }
  }

  if (workspaceRoot) {
    discoverInContainer(
      path.join(workspaceRoot, ".claude", "plugins"),
      "project-claude",
      state,
      map
    );
    discoverInContainer(
      path.join(workspaceRoot, ".grok", "plugins"),
      "project",
      state,
      map
    );
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function getEnabledPlugins(workspaceRoot?: string): DiscoveredPlugin[] {
  return discoverPlugins(workspaceRoot).filter((p) => p.enabled);
}

/** Enabled plugins that may run code (hooks/MCP). */
export function getTrustedEnabledPlugins(
  workspaceRoot?: string
): DiscoveredPlugin[] {
  return discoverPlugins(workspaceRoot).filter((p) => p.enabled && p.trusted);
}

export function findPluginByName(
  name: string,
  workspaceRoot?: string
): DiscoveredPlugin | undefined {
  const n = name.toLowerCase().trim();
  return discoverPlugins(workspaceRoot).find(
    (p) => p.name === n || p.id === n || p.id.endsWith("/" + n)
  );
}

export function pluginSkillsDirs(workspaceRoot?: string): string[] {
  return getEnabledPlugins(workspaceRoot).map((p) => {
    const { manifest } = loadManifest(p.root);
    return resolvePluginPaths(p.root, manifest).skillsDir;
  });
}

export function pluginAgentsDirs(workspaceRoot?: string): string[] {
  return getEnabledPlugins(workspaceRoot).map((p) => {
    const { manifest } = loadManifest(p.root);
    return resolvePluginPaths(p.root, manifest).agentsDir;
  });
}

export interface PluginHooksBundle {
  plugin: DiscoveredPlugin;
  hooksPath: string;
  root: string;
  dataDir: string;
}

export function pluginHooksBundles(
  workspaceRoot?: string
): PluginHooksBundle[] {
  const out: PluginHooksBundle[] = [];
  for (const p of getTrustedEnabledPlugins(workspaceRoot)) {
    const { manifest } = loadManifest(p.root);
    const paths = resolvePluginPaths(p.root, manifest);
    if (fs.existsSync(paths.hooksFile)) {
      out.push({
        plugin: p,
        hooksPath: paths.hooksFile,
        root: p.root,
        dataDir: path.join(grokUserHome(), "plugin-data", p.name),
      });
    }
  }
  return out;
}

export interface PluginMcpBundle {
  plugin: DiscoveredPlugin;
  mcpPath: string;
  root: string;
}

export function pluginMcpBundles(workspaceRoot?: string): PluginMcpBundle[] {
  const out: PluginMcpBundle[] = [];
  for (const p of getTrustedEnabledPlugins(workspaceRoot)) {
    const { manifest } = loadManifest(p.root);
    const paths = resolvePluginPaths(p.root, manifest);
    if (fs.existsSync(paths.mcpFile)) {
      out.push({ plugin: p, mcpPath: paths.mcpFile, root: p.root });
    }
  }
  return out;
}

export function loadManifestForRoot(root: string): PluginManifest | undefined {
  return loadManifest(root).manifest;
}
