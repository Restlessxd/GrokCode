/**
 * Lifecycle hooks (Claude Code–style subset).
 *
 * Config files (later overrides earlier):
 *   ~/.grok/grokcode/hooks.json
 *   <workspace>/.grok/hooks.json
 *
 * Shape:
 * {
 *   "pre_tool":  [ { "match": "run_terminal|write_file|.*", "command": "..." } ],
 *   "post_edit": [ { "command": "..." } ],
 *   "on_stop":   [ { "command": "..." } ]
 * }
 *
 * Commands run via shell in workspace root. Env:
 *   GROK_HOOK, GROK_TOOL, GROK_ARGS_JSON, GROK_PATH, GROK_OK, GROK_SESSION
 * pre_tool: exit code !== 0 blocks the tool (unless "soft": true).
 */

import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { grokcodeHome } from "../config/paths";

export interface HookEntry {
  /** Regex matched against tool name (pre_tool) */
  match?: string;
  command: string;
  /** If true, non-zero exit is logged but does not block */
  soft?: boolean;
  /** Timeout ms (default 15000) */
  timeoutMs?: number;
}

export interface HooksConfig {
  pre_tool?: HookEntry[];
  post_edit?: HookEntry[];
  on_stop?: HookEntry[];
}

export interface HookRunResult {
  blocked: boolean;
  messages: string[];
}

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function readJson(file: string): Partial<HooksConfig> {
  try {
    if (!fs.existsSync(file)) {
      return {};
    }
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as HooksConfig;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function normalizePluginHooksFile(raw: unknown): Partial<HooksConfig> {
  if (!raw || typeof raw !== "object") {
    return {};
  }
  const o = raw as Record<string, unknown>;
  // GrokCode shape
  if (o.pre_tool || o.post_edit || o.on_stop) {
    return {
      pre_tool: Array.isArray(o.pre_tool) ? (o.pre_tool as HookEntry[]) : [],
      post_edit: Array.isArray(o.post_edit) ? (o.post_edit as HookEntry[]) : [],
      on_stop: Array.isArray(o.on_stop) ? (o.on_stop as HookEntry[]) : [],
    };
  }
  // Claude / Grok Build nested: { hooks: { PreToolUse: [ { hooks: [ {command,type} ] } ] } }
  const nested = (o.hooks && typeof o.hooks === "object" ? o.hooks : o) as Record<
    string,
    unknown
  >;
  const flatten = (key: string): HookEntry[] => {
    const arr = nested[key];
    if (!Array.isArray(arr)) {
      return [];
    }
    const out: HookEntry[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const it = item as {
        matcher?: string;
        match?: string;
        hooks?: Array<{ command?: string; type?: string; timeout?: number }>;
        command?: string;
        soft?: boolean;
        timeoutMs?: number;
      };
      if (typeof it.command === "string") {
        out.push({
          match: it.matcher || it.match,
          command: it.command,
          soft: it.soft,
          timeoutMs: it.timeoutMs,
        });
        continue;
      }
      if (Array.isArray(it.hooks)) {
        for (const h of it.hooks) {
          if (h && typeof h.command === "string") {
            out.push({
              match: it.matcher || it.match,
              command: h.command,
              timeoutMs:
                typeof h.timeout === "number" ? h.timeout * 1000 : undefined,
            });
          }
        }
      }
    }
    return out;
  };
  return {
    pre_tool: flatten("PreToolUse").concat(flatten("pre_tool")),
    post_edit: flatten("PostToolUse")
      .concat(flatten("post_edit"))
      .concat(flatten("PostEdit")),
    on_stop: flatten("Stop").concat(flatten("on_stop")),
  };
}

export function loadHooksConfig(): HooksConfig {
  const globalPath = path.join(grokcodeHome(), "hooks.json");
  const root = workspaceRoot();
  const localPath = root ? path.join(root, ".grok", "hooks.json") : "";
  const g = readJson(globalPath);
  const l = localPath ? readJson(localPath) : {};

  // Trusted + enabled plugin hooks (Grok Build)
  const pluginPre: HookEntry[] = [];
  const pluginPost: HookEntry[] = [];
  const pluginStop: HookEntry[] = [];
  try {
    const { pluginHooksBundles } = require("../plugins/pluginLoader") as {
      pluginHooksBundles: (ws?: string) => Array<{
        hooksPath: string;
        root: string;
        dataDir: string;
        plugin: { name: string };
      }>;
    };
    for (const b of pluginHooksBundles(root)) {
      try {
        const raw = JSON.parse(fs.readFileSync(b.hooksPath, "utf8"));
        const n = normalizePluginHooksFile(raw);
        const tag = (entries: HookEntry[] | undefined): HookEntry[] =>
          (entries || []).map((e) => ({
            ...e,
            // Prefix env via wrapper is applied at run time using plugin root
            command: e.command,
            // Stash plugin paths in soft metadata via match pass-through — env set in runHook
          }));
        // Attach plugin roots on each entry via a private field on the object
        for (const e of tag(n.pre_tool)) {
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginRoot =
            b.root;
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginData =
            b.dataDir;
          pluginPre.push(e);
        }
        for (const e of tag(n.post_edit)) {
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginRoot =
            b.root;
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginData =
            b.dataDir;
          pluginPost.push(e);
        }
        for (const e of tag(n.on_stop)) {
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginRoot =
            b.root;
          (e as HookEntry & { _pluginRoot?: string; _pluginData?: string })._pluginData =
            b.dataDir;
          pluginStop.push(e);
        }
      } catch {
        /* skip bad plugin hooks */
      }
    }
  } catch {
    /* plugins optional */
  }

  return {
    pre_tool: [
      ...(g.pre_tool || []),
      ...(l.pre_tool || []),
      ...pluginPre,
    ],
    post_edit: [
      ...(g.post_edit || []),
      ...(l.post_edit || []),
      ...pluginPost,
    ],
    on_stop: [...(g.on_stop || []), ...(l.on_stop || []), ...pluginStop],
  };
}

export function hooksConfigPaths(): { global: string; local?: string } {
  const root = workspaceRoot();
  return {
    global: path.join(grokcodeHome(), "hooks.json"),
    local: root ? path.join(root, ".grok", "hooks.json") : undefined,
  };
}

function runCommand(
  command: string,
  env: Record<string, string>,
  timeoutMs: number
): Promise<{ code: number; stdout: string; stderr: string }> {
  const cwd = workspaceRoot() || process.cwd();
  const isWin = process.platform === "win32";
  const file = isWin ? "cmd.exe" : "/bin/sh";
  const args = isWin ? ["/d", "/s", "/c", command] : ["-c", command];

  return new Promise((resolve) => {
    const child = spawn(file, args, {
      cwd,
      env: { ...process.env, ...env },
      windowsHide: true,
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (code: number) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve({ code, stdout, stderr });
    };
    const t = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish(124);
    }, timeoutMs);
    child.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
      if (stdout.length > 20_000) {
        stdout = stdout.slice(0, 20_000) + "…";
      }
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
      if (stderr.length > 10_000) {
        stderr = stderr.slice(0, 10_000) + "…";
      }
    });
    child.on("error", (e) => {
      clearTimeout(t);
      finish(1);
      stderr = e.message;
    });
    child.on("close", (code) => {
      clearTimeout(t);
      finish(code ?? 1);
    });
  });
}

function matchTool(entry: HookEntry, toolName: string): boolean {
  if (!entry.match || entry.match === "*" || entry.match === ".*") {
    return true;
  }
  try {
    return new RegExp(entry.match, "i").test(toolName);
  } catch {
    return entry.match.toLowerCase() === toolName.toLowerCase();
  }
}

/** Grok Build plugin env vars for hooks */
function pluginEnvFor(entry: HookEntry): Record<string, string> {
  const e = entry as HookEntry & {
    _pluginRoot?: string;
    _pluginData?: string;
  };
  const out: Record<string, string> = {};
  if (e._pluginRoot) {
    out.GROK_PLUGIN_ROOT = e._pluginRoot;
    out.CLAUDE_PLUGIN_ROOT = e._pluginRoot;
  }
  if (e._pluginData) {
    out.GROK_PLUGIN_DATA = e._pluginData;
    out.CLAUDE_PLUGIN_DATA = e._pluginData;
  }
  return out;
}

export async function runPreToolHooks(
  toolName: string,
  args: Record<string, unknown>,
  sessionId?: string
): Promise<HookRunResult> {
  const cfg = loadHooksConfig();
  const hooks = (cfg.pre_tool || []).filter((h) => matchTool(h, toolName));
  if (!hooks.length) {
    return { blocked: false, messages: [] };
  }
  const messages: string[] = [];
  for (const h of hooks) {
    if (!h.command?.trim()) {
      continue;
    }
    const r = await runCommand(
      h.command,
      {
        GROK_HOOK: "pre_tool",
        GROK_TOOL: toolName,
        GROK_ARGS_JSON: JSON.stringify(args).slice(0, 50_000),
        GROK_PATH: String(args.path || args.cwd || ""),
        GROK_SESSION: sessionId || "",
        ...pluginEnvFor(h),
      },
      h.timeoutMs ?? 15_000
    );
    const out = (r.stdout || r.stderr || "").trim();
    if (out) {
      messages.push(out.slice(0, 2_000));
    }
    if (r.code !== 0 && !h.soft) {
      messages.push(
        `pre_tool hook blocked ${toolName} (exit ${r.code})` +
          (out ? `: ${out.slice(0, 400)}` : "")
      );
      return { blocked: true, messages };
    }
  }
  return { blocked: false, messages };
}

export async function runPostEditHooks(
  relPath: string,
  kind: "write" | "edit",
  sessionId?: string
): Promise<string[]> {
  const cfg = loadHooksConfig();
  const hooks = cfg.post_edit || [];
  const messages: string[] = [];
  for (const h of hooks) {
    if (!h.command?.trim()) {
      continue;
    }
    const r = await runCommand(
      h.command,
      {
        GROK_HOOK: "post_edit",
        GROK_TOOL: kind === "write" ? "write_file" : "str_replace",
        GROK_PATH: relPath,
        GROK_SESSION: sessionId || "",
        GROK_OK: "1",
        ...pluginEnvFor(h),
      },
      h.timeoutMs ?? 15_000
    );
    if (r.stdout?.trim()) {
      messages.push(r.stdout.trim().slice(0, 1_000));
    }
    if (r.code !== 0 && r.stderr?.trim()) {
      messages.push(`post_edit: ${r.stderr.trim().slice(0, 500)}`);
    }
  }
  return messages;
}

export async function runOnStopHooks(
  reason: string,
  sessionId?: string
): Promise<string[]> {
  const cfg = loadHooksConfig();
  const hooks = cfg.on_stop || [];
  const messages: string[] = [];
  for (const h of hooks) {
    if (!h.command?.trim()) {
      continue;
    }
    const r = await runCommand(
      h.command,
      {
        GROK_HOOK: "on_stop",
        GROK_TOOL: reason,
        GROK_SESSION: sessionId || "",
        ...pluginEnvFor(h),
      },
      h.timeoutMs ?? 15_000
    );
    if (r.stdout?.trim()) {
      messages.push(r.stdout.trim().slice(0, 1_000));
    }
  }
  return messages;
}

export function ensureHooksFile(): string {
  const p = path.join(grokcodeHome(), "hooks.json");
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (!fs.existsSync(p)) {
    fs.writeFileSync(
      p,
      JSON.stringify(
        {
          pre_tool: [
            // Example (disabled): block rm-like terminal
            // { "match": "run_terminal", "command": "echo check %GROK_ARGS_JSON%" }
          ],
          post_edit: [],
          on_stop: [],
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
  }
  return p;
}
