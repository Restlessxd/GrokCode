/**
 * Slash-command catalog (Grok Build / Claude Code style).
 * Matched only when the entire composer text is `/cmd …` (no leading junk).
 */

export interface SlashCommandDef {
  /** Primary name without leading slash */
  name: string;
  /** Alternate names */
  aliases?: string[];
  /** Short UI description */
  description: string;
  /** Args hint shown in autocomplete, e.g. "[focus]" */
  argsHint?: string;
  /** Example line for /help */
  example?: string;
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  {
    name: "help",
    aliases: ["?"],
    description: "List slash commands",
    example: "/help",
  },
  {
    name: "skills",
    aliases: ["skill"],
    description: "List available skills (or /skills name)",
    argsHint: "[name]",
    example: "/skills review",
  },
  {
    name: "plugins",
    aliases: ["plugin"],
    description: "Open plugins manager (Grok Build–compatible)",
    argsHint: "[list|reload]",
    example: "/plugins",
  },
  {
    name: "marketplace",
    aliases: ["market"],
    description: "Browse plugin marketplace catalog",
    example: "/marketplace",
  },
  {
    name: "init",
    description: "Scaffold .grok/GROK.md project instructions",
    example: "/init",
  },
  {
    name: "plan",
    description: "Enter Plan mode (or /plan off to leave)",
    argsHint: "[off|description]",
    example: "/plan redesign auth",
  },
  {
    name: "act",
    description: "Leave Plan mode (normal tools)",
    example: "/act",
  },
  {
    name: "diff",
    description: "Load git diff context (optional base ref)",
    argsHint: "[base] [question]",
    example: "/diff main review auth changes",
  },
  {
    name: "pr",
    description: "Load PR/branch review context vs main",
    argsHint: "[base] [question]",
    example: "/pr main find bugs",
  },
  {
    name: "hooks",
    description: "Show or open hooks config",
    argsHint: "[open]",
    example: "/hooks open",
  },
  {
    name: "agents",
    aliases: ["subagents", "personas"],
    description: "List agent types, personas, session subagents",
    example: "/agents",
  },
  {
    name: "compact",
    description: "Compact API history (LLM summary)",
    argsHint: "[focus]",
    example: "/compact auth bugs",
  },
  {
    name: "clear",
    aliases: ["new", "reset"],
    description: "Start a new chat",
    example: "/clear",
  },
  {
    name: "rewind",
    aliases: ["rw", "undo-chat"],
    description: "Rewind conversation (and optional file undos)",
    argsHint: "[n|all]",
    example: "/rewind 2",
  },
  {
    name: "undo",
    aliases: ["undo-edits"],
    description: "Undo last agent file edits",
    example: "/undo",
  },
  {
    name: "model",
    description: "Show or set the chat model",
    argsHint: "[id]",
    example: "/model grok-4.5",
  },
  {
    name: "effort",
    aliases: ["reasoning"],
    description: "Set reasoning effort",
    argsHint: "[low|medium|high]",
    example: "/effort high",
  },
  {
    name: "mcp",
    description: "MCP status or reload servers",
    argsHint: "[reload]",
    example: "/mcp reload",
  },
  {
    name: "permissions",
    aliases: ["perms"],
    description: "Open permissions settings",
    example: "/permissions",
  },
  {
    name: "usage",
    aliases: ["cost", "tokens"],
    description: "Show context / token estimate",
    example: "/usage",
  },
  {
    name: "login",
    aliases: ["signin"],
    description: "Sign in with Grok (browser)",
    example: "/login",
  },
  {
    name: "logout",
    aliases: ["signout"],
    description: "Sign out",
    example: "/logout",
  },
];

export interface ParsedSlash {
  /** Canonical command name */
  name: string;
  /** Raw args after command */
  args: string;
  /** Original matched token (without /) */
  matchedAs: string;
}

const ALIAS_MAP: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const c of SLASH_COMMANDS) {
    m.set(c.name.toLowerCase(), c.name);
    for (const a of c.aliases || []) {
      m.set(a.toLowerCase(), c.name);
    }
  }
  return m;
})();

/**
 * Parse a full composer line as a slash command.
 * Returns null if not a pure slash line or command is unknown
 * (so paths like `/tmp/foo` still go to the model).
 */
export function parseSlashCommand(text: string): ParsedSlash | null {
  const trimmed = text.trim();
  // Entire message must be /cmd … (allow multiline args after first token)
  const m = /^\/([a-zA-Z?][\w-]*)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!m) {
    return null;
  }
  const token = (m[1] ?? "").toLowerCase();
  const canonical = ALIAS_MAP.get(token);
  if (!canonical) {
    return null;
  }
  return {
    name: canonical,
    args: (m[2] || "").trim(),
    matchedAs: token,
  };
}

export interface SlashSuggestItem {
  name: string;
  insert: string;
  description: string;
  argsHint?: string;
}

/** Filter catalog for autocomplete (`query` is text after `/`, may include partial args). */
export function suggestSlashCommands(query: string): SlashSuggestItem[] {
  const q = (query || "").trim().toLowerCase();
  // Only suggest while typing the command name (no space yet)
  const namePart = q.split(/\s+/)[0] || "";
  const list = SLASH_COMMANDS.filter((c) => {
    if (!namePart) {
      return true;
    }
    if (c.name.startsWith(namePart)) {
      return true;
    }
    return (c.aliases || []).some((a) => a.toLowerCase().startsWith(namePart));
  });
  return list.map((c) => ({
    name: c.name,
    insert: c.argsHint ? `${c.name} ` : c.name,
    description: c.description,
    argsHint: c.argsHint,
  }));
}

export function formatSlashHelp(): string {
  const lines = ["Slash commands:", ""];
  for (const c of SLASH_COMMANDS) {
    const alias =
      c.aliases && c.aliases.length
        ? ` (${c.aliases.map((a) => "/" + a).join(", ")})`
        : "";
    const args = c.argsHint ? " " + c.argsHint : "";
    lines.push(`/${c.name}${args}${alias}`);
    lines.push(`  ${c.description}`);
    if (c.example) {
      lines.push(`  e.g. ${c.example}`);
    }
  }
  lines.push("");
  lines.push("Rewind: hover a user message → Rewind, or /rewind [n|all]");
  return lines.join("\n");
}

/** Truncate API history to the first `keepUserTurns` user messages (+ their follow-ups). */
export function truncateApiMessagesToUserTurns(
  messages: Array<{ role: string; content?: unknown }>,
  keepUserTurns: number
): typeof messages {
  if (keepUserTurns <= 0) {
    return [];
  }
  let users = 0;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "user") {
      users += 1;
      if (users > keepUserTurns) {
        return messages.slice(0, i);
      }
    }
  }
  return messages.slice();
}

/** Count user turns in a UI turns array. */
export function countUserTurns(
  turns: Array<{ role: string }>
): number {
  return turns.reduce((n, t) => (t.role === "user" ? n + 1 : n), 0);
}
