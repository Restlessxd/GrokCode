/**
 * Claude Code–style permission modes for GrokCode.
 *
 * manual       — ask before writes, shell, and non-allowlisted MCP
 * plan         — Plan mode (explore + plan only; no project edits)
 * acceptEdits  — auto-apply file edits; still prompt shell/MCP unless allowlisted
 * bypass       — no interactive confirms (use only in trusted sandboxes)
 */

export type PermissionMode =
  | "manual"
  | "plan"
  | "acceptEdits"
  | "bypass";

export const PERMISSION_MODES: readonly PermissionMode[] = [
  "manual",
  "plan",
  "acceptEdits",
  "bypass",
] as const;

export interface PermissionModeInfo {
  id: PermissionMode;
  label: string;
  short: string;
  description: string;
}

export const PERMISSION_MODE_INFO: PermissionModeInfo[] = [
  {
    id: "manual",
    label: "Manual",
    short: "Manual",
    description: "Ask before file edits, shell, and non-allowlisted MCP tools",
  },
  {
    id: "plan",
    label: "Plan",
    short: "Plan",
    description: "Explore and plan only — no project file edits until approved",
  },
  {
    id: "acceptEdits",
    label: "Accept edits",
    short: "Auto-edit",
    description: "Apply file edits automatically; still ask for shell / MCP",
  },
  {
    id: "bypass",
    label: "Bypass permissions",
    short: "Bypass",
    description: "No interactive confirms (dangerous — trusted sandboxes only)",
  },
];

export function isPermissionMode(v: unknown): v is PermissionMode {
  return (
    v === "manual" ||
    v === "plan" ||
    v === "acceptEdits" ||
    v === "bypass"
  );
}

export function normalizePermissionMode(v: unknown): PermissionMode {
  if (isPermissionMode(v)) {
    return v;
  }
  // legacy aliases
  if (v === "default" || v === "ask") {
    return "manual";
  }
  if (v === "auto" || v === "accept") {
    return "acceptEdits";
  }
  if (v === "yolo" || v === "bypassPermissions") {
    return "bypass";
  }
  return "manual";
}

export interface ModeDerivedFlags {
  planMode: boolean;
  confirmWrite: boolean;
  confirmTerminal: boolean;
  confirmMcp: boolean;
}

/**
 * Derive confirm flags from mode. Allowlists are applied later per-call.
 */
export function flagsForPermissionMode(mode: PermissionMode): ModeDerivedFlags {
  switch (mode) {
    case "plan":
      return {
        planMode: true,
        confirmWrite: true,
        confirmTerminal: true,
        confirmMcp: true,
      };
    case "acceptEdits":
      return {
        planMode: false,
        confirmWrite: false,
        confirmTerminal: true,
        confirmMcp: true,
      };
    case "bypass":
      return {
        planMode: false,
        confirmWrite: false,
        confirmTerminal: false,
        confirmMcp: false,
      };
    case "manual":
    default:
      return {
        planMode: false,
        confirmWrite: true,
        confirmTerminal: true,
        confirmMcp: true,
      };
  }
}

/** Match tool name against allowlist entries (exact, prefix*, or /regex/). */
export function isAllowlisted(
  value: string,
  patterns: readonly string[]
): boolean {
  const v = String(value || "");
  if (!v || !patterns.length) {
    return false;
  }
  for (const raw of patterns) {
    const p = String(raw || "").trim();
    if (!p) {
      continue;
    }
    if (p.startsWith("/") && p.lastIndexOf("/") > 0) {
      try {
        const last = p.lastIndexOf("/");
        const body = p.slice(1, last);
        const flags = p.slice(last + 1) || "i";
        if (new RegExp(body, flags).test(v)) {
          return true;
        }
      } catch {
        /* skip bad regex */
      }
      continue;
    }
    if (p.endsWith("*") && !p.startsWith("*")) {
      const pref = p.slice(0, -1);
      if (v.toLowerCase().startsWith(pref.toLowerCase())) {
        return true;
      }
      continue;
    }
    if (p.includes("*")) {
      // simple glob: * → .*
      try {
        const re = new RegExp(
          "^" +
            p
              .replace(/[.+^${}()|[\]\\]/g, "\\$&")
              .replace(/\*/g, ".*") +
            "$",
          "i"
        );
        if (re.test(v)) {
          return true;
        }
      } catch {
        /* skip */
      }
      continue;
    }
    if (v.toLowerCase() === p.toLowerCase()) {
      return true;
    }
  }
  return false;
}

/**
 * Shell allowlist: same as isAllowlisted, plus plain strings match as
 * case-insensitive substrings (so "npm test" allows "npm test --ci").
 */
export function isShellAllowlisted(
  command: string,
  patterns: readonly string[]
): boolean {
  if (isAllowlisted(command, patterns)) {
    return true;
  }
  const cmd = String(command || "");
  if (!cmd || !patterns.length) {
    return false;
  }
  const lower = cmd.toLowerCase();
  for (const raw of patterns) {
    const p = String(raw || "").trim();
    if (!p || p.startsWith("/") || p.includes("*")) {
      continue;
    }
    if (lower.includes(p.toLowerCase())) {
      return true;
    }
  }
  return false;
}
