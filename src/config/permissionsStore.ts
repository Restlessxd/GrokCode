import * as fs from "fs";
import { ensureGrokcodeHome, permissionsConfigPath } from "./paths";
import {
  normalizePermissionMode,
  type PermissionMode,
} from "./permissionMode";

/**
 * Global GrokCode permissions (~/.grok/grokcode/permissions.json).
 * Applies to the whole extension, not a single workspace.
 */
export interface PermissionsConfig {
  /** Master switch for agent tools */
  toolsEnabled: boolean;
  /** read_file, grep, list_dir */
  allowRead: boolean;
  /** write_file, str_replace */
  allowWrite: boolean;
  /**
   * Legacy per-toggle. When permissionMode is set, mode wins at runtime;
   * this is still stored for backward compatibility / settings UI sync.
   */
  confirmWrite: boolean;
  /** run_terminal */
  allowTerminal: boolean;
  /** Legacy: prompt before terminal (mode + allowlist override at runtime) */
  confirmTerminal: boolean;
  /**
   * When true (default), built-in regexes block system-destruction commands
   * (rm -rf /, format C:, diskpart, etc.). See terminalSafety.ts.
   */
  terminalBlockDefaults: boolean;
  /**
   * Extra JS-regex strings matched against the full run_terminal command.
   * Case-insensitive. Invalid patterns are skipped with a warning.
   */
  terminalBlockPatterns: string[];
  /** Max agent tool rounds per user message */
  maxSteps: number;
  /**
   * Claude Code–style session permission mode.
   * manual | plan | acceptEdits | bypass
   */
  permissionMode: PermissionMode;
  /**
   * Tool names that skip confirm in manual/acceptEdits (exact, prefix*, /regex/).
   * Examples: read_file, git_*, mcp__github__*
   */
  allowedTools: string[];
  /**
   * Shell command patterns that skip terminal confirm (substring or /regex/).
   * Examples: "npm test", /^git (status|diff)/
   */
  allowedShell: string[];
  /**
   * MCP tool name patterns that skip MCP confirm.
   * Examples: mcp__context7__*, mcp__github__*
   */
  allowedMcp: string[];
  updatedAt?: string;
}

const DEFAULTS: PermissionsConfig = {
  toolsEnabled: true,
  allowRead: true,
  allowWrite: true,
  confirmWrite: true,
  allowTerminal: true,
  confirmTerminal: false,
  terminalBlockDefaults: true,
  terminalBlockPatterns: [],
  maxSteps: 192,
  permissionMode: "manual",
  allowedTools: [
    "read_file",
    "list_dir",
    "grep",
    "get_diagnostics",
    "git_status",
    "git_diff",
    "git_log",
  ],
  allowedShell: [],
  allowedMcp: [],
};

export function defaultPermissions(): PermissionsConfig {
  return {
    ...DEFAULTS,
    allowedTools: [...DEFAULTS.allowedTools],
    allowedShell: [...DEFAULTS.allowedShell],
    allowedMcp: [...DEFAULTS.allowedMcp],
    terminalBlockPatterns: [...DEFAULTS.terminalBlockPatterns],
  };
}

export function loadPermissions(): PermissionsConfig {
  try {
    const p = permissionsConfigPath();
    if (!fs.existsSync(p)) {
      return defaultPermissions();
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<PermissionsConfig>;
    return normalize(raw);
  } catch {
    return defaultPermissions();
  }
}

export function savePermissions(
  partial: Partial<PermissionsConfig>
): PermissionsConfig {
  ensureGrokcodeHome();
  const next = normalize({ ...loadPermissions(), ...partial });
  next.updatedAt = new Date().toISOString();
  fs.writeFileSync(
    permissionsConfigPath(),
    JSON.stringify(next, null, 2),
    "utf8"
  );
  return next;
}

export function ensurePermissionsFile(): PermissionsConfig {
  ensureGrokcodeHome();
  const p = permissionsConfigPath();
  if (!fs.existsSync(p)) {
    return savePermissions(defaultPermissions());
  }
  return loadPermissions();
}

function strList(v: unknown, max = 200): string[] {
  if (!Array.isArray(v)) {
    return [];
  }
  return v
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, max);
}

function normalize(raw: Partial<PermissionsConfig>): PermissionsConfig {
  const maxSteps = Number(raw.maxSteps);
  const patterns = strList(raw.terminalBlockPatterns);
  const mode = normalizePermissionMode(raw.permissionMode);
  // Keep legacy confirmWrite in sync with mode when mode is primary
  let confirmWrite = raw.confirmWrite !== false;
  let confirmTerminal = raw.confirmTerminal === true;
  if (raw.permissionMode !== undefined) {
    if (mode === "acceptEdits" || mode === "bypass") {
      confirmWrite = false;
    }
    if (mode === "manual" || mode === "plan") {
      confirmWrite = true;
    }
    if (mode === "bypass") {
      confirmTerminal = false;
    } else if (mode === "manual" || mode === "plan" || mode === "acceptEdits") {
      confirmTerminal = true;
    }
  }
  return {
    toolsEnabled: raw.toolsEnabled !== false,
    allowRead: raw.allowRead !== false,
    allowWrite: raw.allowWrite !== false,
    confirmWrite,
    allowTerminal: raw.allowTerminal !== false,
    confirmTerminal,
    terminalBlockDefaults: raw.terminalBlockDefaults !== false,
    terminalBlockPatterns: patterns,
    maxSteps:
      Number.isFinite(maxSteps) && maxSteps >= 1
        ? Math.min(192, Math.floor(maxSteps))
        : DEFAULTS.maxSteps,
    permissionMode: mode,
    // Distinguish omitted key (→ defaults) from explicit empty allowlist
    allowedTools:
      raw.allowedTools === undefined
        ? [...DEFAULTS.allowedTools]
        : strList(raw.allowedTools),
    allowedShell:
      raw.allowedShell === undefined ? [] : strList(raw.allowedShell),
    allowedMcp: raw.allowedMcp === undefined ? [] : strList(raw.allowedMcp),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}
