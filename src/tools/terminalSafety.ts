/**
 * Terminal command safety filter (run_terminal).
 *
 * Built-in patterns always apply when terminalBlockDefaults is true (default).
 * Users can add more regex strings via permissions.json → terminalBlockPatterns.
 *
 * Matching is case-insensitive against the full command string.
 */

export interface TerminalBlockMatch {
  /** Pattern source that matched */
  pattern: string;
  /** Built-in vs user-supplied */
  source: "default" | "user";
}

/**
 * Default blocklist: commands that wipe disks, format volumes, destroy the OS
 * root tree, or hard-power-off the machine. Intentional project deletes
 * (e.g. `rm -rf node_modules`) are allowed.
 */
export const DEFAULT_TERMINAL_BLOCK_PATTERNS: readonly string[] = [
  // ── Unix / macOS / Git Bash: recursive delete of system roots ──
  // rm -rf /  ·  rm -rf /*  ·  rm --no-preserve-root -rf /
  String.raw`\brm\s+(?:-[a-zA-Z]*\s+)*(?:--no-preserve-root\s+)*-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+(/|\*/?|/\*|/\.\.?)\s*$`,
  String.raw`\brm\s+(?:-[a-zA-Z]*\s+)*(?:--no-preserve-root\s+)*-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+(/|\*/?|/\*|/\.\.?)\s*$`,
  String.raw`\brm\s+(?:-[a-zA-Z]*\s+)*--no-preserve-root\b`,
  // rm -rf ~  /  $HOME  / critical absolute trees
  String.raw`\brm\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*[rf][a-zA-Z]*[rf][a-zA-Z]*\s+(~|\$HOME|\$\{HOME\})(/|\s|$)`,
  String.raw`\brm\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*[rf][a-zA-Z]*[rf][a-zA-Z]*\s+/(?:bin|boot|dev|etc|lib|lib64|proc|root|sbin|sys|usr|var|home|Users|System|Windows)(?:/|\s|$)`,
  // find / … -delete or -exec rm (whole-tree wipe)
  String.raw`\bfind\s+/\s+[\s\S]*-(delete|exec\s+rm)\b`,
  // wipe / shred whole disks or partitions
  String.raw`\b(mkfs(\.[a-z0-9]+)?|mke2fs|mkswap|wipefs)\b`,
  String.raw`\bshred\s+.*\b/dev/`,
  String.raw`\bdd\s+.*\bof\s*=\s*/dev/`,
  String.raw`>\s*/dev/(?:sd[a-z]\d*|nvme\d+n\d+(?:p\d+)?|hd[a-z]\d*|xvd[a-z]\d*|disk\d+)`,
  // fork bomb
  String.raw`:\(\)\s*\{\s*:\|:&\s*\}\s*;`,
  // power / init (machine-level)
  String.raw`\b(shutdown|reboot|halt|poweroff)\b`,
  String.raw`\binit\s+[06]\b`,
  // chmod/chown entire system root
  String.raw`\bchmod\s+(?:-R\s+)?(?:777|000)\s+/\s*$`,
  String.raw`\bchown\s+-R\s+\S+\s+/\s*$`,

  // ── Windows CMD ──
  // Drive root token: C:  C:\  C:\\  (optional trailing slashes)
  // del … C:\  or del … C:\Windows
  String.raw`\bformat\s+[a-zA-Z]:`,
  String.raw`\bdel\s+(?:/[a-zA-Z]+\s+)*[a-zA-Z]:\\*\s*$`,
  String.raw`\bdel\s+(?:/[a-zA-Z]+\s+)+[a-zA-Z]:\\+(?:Windows(?:\\+System32)?|Users|Program\s*Files)(?:\\|\s|$)`,
  // rd/rmdir of drive root only (not project folders like rd /s node_modules)
  String.raw`\b(rd|rmdir)\s+(?:/[a-zA-Z]+\s+)*[a-zA-Z]:\\*\s*$`,
  String.raw`\b(rd|rmdir)\s+(?:/[a-zA-Z]+\s+)+[a-zA-Z]:\\+(?:Windows|Users|Program\s*Files)(?:\\|\s|$)`,
  // disk / boot / registry / shadow copies
  String.raw`\bdiskpart\b`,
  String.raw`\bbcdedit\b`,
  String.raw`\bbootrec\b`,
  String.raw`\bcipher\s+/w`,
  String.raw`\bvssadmin\s+delete\b`,
  String.raw`\breg\s+delete\s+HK(LM|CU|CR|U|CC)\\`,
  String.raw`\btakeown\s+/f\s+[a-zA-Z]:\\*\s*$`,
  String.raw`\bicacls\s+[a-zA-Z]:\\*\s`,

  // ── PowerShell ──
  // Note: do not use \b before '-' flags — hyphen is non-word so \b fails after spaces.
  // Remove-Item -Recurse -Force C:\  (drive root)
  String.raw`\bRemove-Item\b[\s\S]*\s-(?:Recurse|r)\b[\s\S]*\s-(?:Force|fo)\b[\s\S]*['"]?[a-zA-Z]:\\*['"]?\s*$`,
  String.raw`\bRemove-Item\b[\s\S]*\s-(?:Force|fo)\b[\s\S]*\s-(?:Recurse|r)\b[\s\S]*['"]?[a-zA-Z]:\\*['"]?\s*$`,
  String.raw`\bRemove-Item\b[\s\S]*['"]?[a-zA-Z]:\\+(?:Windows|Users|Program\s*Files)(?:\\+['"]?|\s|['"]?\s*$)`,
  String.raw`\b(Clear-Disk|Initialize-Disk|Reset-Computer|Stop-Computer|Restart-Computer|Remove-Partition)\b`,
  // ri alias: force-recurse delete of drive root
  String.raw`\bri\b[\s\S]*-(?:r|Recurse)\b[\s\S]*-(?:fo|Force)\b[\s\S]*['"]?[a-zA-Z]:\\*['"]?\s*$`,
];

export interface TerminalSafetyOptions {
  /** Include built-in system-destruction patterns (default true). */
  useDefaults?: boolean;
  /** Extra user regex patterns (string form, JS RegExp syntax). */
  extraPatterns?: string[];
}

function compilePattern(
  source: string,
  origin: "default" | "user"
): { re: RegExp; pattern: string; source: "default" | "user" } | undefined {
  const trimmed = source.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    return {
      re: new RegExp(trimmed, "i"),
      pattern: trimmed,
      source: origin,
    };
  } catch {
    console.warn(
      `[GrokCode] Invalid terminal block regex (${origin}): ${trimmed}`
    );
    return undefined;
  }
}

/**
 * Return the first matching block pattern, or undefined if the command is allowed.
 */
export function findBlockedTerminalCommand(
  command: string,
  options: TerminalSafetyOptions = {}
): TerminalBlockMatch | undefined {
  const cmd = command.trim();
  if (!cmd) {
    return undefined;
  }

  const compiled: Array<{
    re: RegExp;
    pattern: string;
    source: "default" | "user";
  }> = [];

  if (options.useDefaults !== false) {
    for (const p of DEFAULT_TERMINAL_BLOCK_PATTERNS) {
      const c = compilePattern(p, "default");
      if (c) {
        compiled.push(c);
      }
    }
  }

  for (const p of options.extraPatterns || []) {
    const c = compilePattern(p, "user");
    if (c) {
      compiled.push(c);
    }
  }

  for (const c of compiled) {
    if (c.re.test(cmd)) {
      return { pattern: c.pattern, source: c.source };
    }
  }
  return undefined;
}

/** Snapshot for settings UI / diagnostics. */
export function listTerminalBlockPatterns(options: TerminalSafetyOptions = {}): {
  defaults: string[];
  user: string[];
  enabled: boolean;
} {
  return {
    enabled: true,
    defaults:
      options.useDefaults === false
        ? []
        : [...DEFAULT_TERMINAL_BLOCK_PATTERNS],
    user: (options.extraPatterns || [])
      .map((p) => p.trim())
      .filter(Boolean),
  };
}
