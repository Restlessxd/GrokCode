import * as fs from "fs";
import { ensureGrokcodeHome, mcpConfigPath } from "../config/paths";

/**
 * MCP server configuration (GrokCode).
 * Compatible in spirit with Grok Build / Claude Code MCP configs.
 */
export interface McpServerConfig {
  /** When false, server is not started. Default true. */
  enabled?: boolean;
  /** stdio: command to spawn */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  /** http / sse: base URL */
  url?: string;
  headers?: Record<string, string>;
  /** Startup timeout seconds (default 30) */
  startupTimeoutSec?: number;
  /** Per-tool call timeout seconds (default 60) */
  toolTimeoutSec?: number;
}

export interface McpConfigFile {
  /** Master switch */
  enabled?: boolean;
  /** Cap MCP tool result size (bytes) returned to the model */
  maxOutputBytes?: number;
  servers: Record<string, McpServerConfig>;
}

const DEFAULT_MAX_OUTPUT = 20_000;

export function defaultMcpConfig(): McpConfigFile {
  return {
    enabled: true,
    maxOutputBytes: DEFAULT_MAX_OUTPUT,
    servers: {
      // Example (disabled): filesystem via official MCP server
      // filesystem: {
      //   enabled: false,
      //   command: "npx",
      //   args: ["-y", "@modelcontextprotocol/server-filesystem", "D:/path"],
      // },
    },
  };
}

export function loadMcpConfig(): McpConfigFile {
  try {
    const p = mcpConfigPath();
    if (!fs.existsSync(p)) {
      return ensureMcpConfigFile();
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<McpConfigFile>;
    return mergePluginMcpServers(normalize(raw));
  } catch {
    return mergePluginMcpServers(defaultMcpConfig());
  }
}

/**
 * Merge trusted+enabled plugin `.mcp.json` servers into the base config.
 * User-defined servers win on name collision.
 */
function mergePluginMcpServers(base: McpConfigFile): McpConfigFile {
  try {
    const vscode = require("vscode") as typeof import("vscode");
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const { pluginMcpBundles } = require("../plugins/pluginLoader") as {
      pluginMcpBundles: (ws?: string) => Array<{
        mcpPath: string;
        plugin: { name: string };
      }>;
    };
    const servers = { ...base.servers };
    for (const b of pluginMcpBundles(root)) {
      try {
        const raw = JSON.parse(
          fs.readFileSync(b.mcpPath, "utf8")
        ) as Record<string, unknown>;
        const map =
          (raw.mcpServers as Record<string, unknown> | undefined) ||
          (raw.servers as Record<string, unknown> | undefined) ||
          {};
        for (const [name, cfg] of Object.entries(map)) {
          if (!cfg || typeof cfg !== "object") {
            continue;
          }
          const safe = sanitizeServerName(name);
          if (!safe || servers[safe]) {
            // User config wins
            continue;
          }
          const c = cfg as Record<string, unknown>;
          // Claude style: type http + url
          const url =
            typeof c.url === "string"
              ? c.url
              : typeof c.serverUrl === "string"
                ? c.serverUrl
                : undefined;
          servers[safe] = {
            enabled: c.enabled !== false,
            command: typeof c.command === "string" ? c.command : undefined,
            args: Array.isArray(c.args)
              ? c.args.map((a) => String(a))
              : undefined,
            env:
              c.env && typeof c.env === "object"
                ? Object.fromEntries(
                    Object.entries(c.env as Record<string, unknown>).map(
                      ([k, v]) => [k, String(v)]
                    )
                  )
                : undefined,
            cwd: typeof c.cwd === "string" ? c.cwd : undefined,
            url,
            headers:
              c.headers && typeof c.headers === "object"
                ? Object.fromEntries(
                    Object.entries(c.headers as Record<string, unknown>).map(
                      ([k, v]) => [k, String(v)]
                    )
                  )
                : undefined,
          };
        }
      } catch {
        /* skip bad plugin mcp */
      }
    }
    return { ...base, servers };
  } catch {
    return base;
  }
}

export function ensureMcpConfigFile(): McpConfigFile {
  ensureGrokcodeHome();
  const p = mcpConfigPath();
  if (!fs.existsSync(p)) {
    const cfg = defaultMcpConfig();
    const example = {
      ...cfg,
      _comment:
        "Add MCP servers under servers. stdio: { command, args?, env? }. http: { url, headers? }. Tool names become mcp__name__tool.",
    };
    fs.writeFileSync(p, JSON.stringify(example, null, 2), "utf8");
    return cfg;
  }
  return loadMcpConfig();
}

export function saveMcpConfig(cfg: McpConfigFile): McpConfigFile {
  ensureGrokcodeHome();
  const next = normalize(cfg);
  fs.writeFileSync(mcpConfigPath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

function normalize(raw: Partial<McpConfigFile>): McpConfigFile {
  const servers: Record<string, McpServerConfig> = {};
  if (raw.servers && typeof raw.servers === "object") {
    for (const [name, s] of Object.entries(raw.servers)) {
      if (!name || !s || typeof s !== "object") {
        continue;
      }
      const safe = sanitizeServerName(name);
      if (!safe) {
        continue;
      }
      servers[safe] = {
        enabled: s.enabled !== false,
        command: typeof s.command === "string" ? s.command : undefined,
        args: Array.isArray(s.args)
          ? s.args.map((a) => String(a))
          : undefined,
        env:
          s.env && typeof s.env === "object"
            ? Object.fromEntries(
                Object.entries(s.env).map(([k, v]) => [k, String(v)])
              )
            : undefined,
        cwd: typeof s.cwd === "string" ? s.cwd : undefined,
        url: typeof s.url === "string" ? s.url : undefined,
        headers:
          s.headers && typeof s.headers === "object"
            ? Object.fromEntries(
                Object.entries(s.headers).map(([k, v]) => [k, String(v)])
              )
            : undefined,
        startupTimeoutSec:
          typeof s.startupTimeoutSec === "number"
            ? s.startupTimeoutSec
            : undefined,
        toolTimeoutSec:
          typeof s.toolTimeoutSec === "number" ? s.toolTimeoutSec : undefined,
      };
    }
  }
  return {
    enabled: raw.enabled !== false,
    maxOutputBytes:
      typeof raw.maxOutputBytes === "number" && raw.maxOutputBytes > 0
        ? Math.floor(raw.maxOutputBytes)
        : DEFAULT_MAX_OUTPUT,
    servers,
  };
}

export function sanitizeServerName(name: string): string {
  return String(name || "")
    .trim()
    .replace(/[^\w-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}
