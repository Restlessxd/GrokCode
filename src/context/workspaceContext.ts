import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { parseMentionsFromText } from "./mentionSearch";
import { formatProjectRulesSection } from "./projectRules";
import {
  formatSkillActivation,
  formatSkillsCatalog,
  getSkillsCached,
  type SkillInfo,
} from "../skills/skillLoader";

export interface ContextChip {
  id: string;
  label: string;
  /** Absolute path when chip is a file or folder */
  filePath?: string;
  /** Explicit selection snippet (small; may be inlined once) */
  content?: string;
  kind: "file" | "folder" | "selection" | "document" | "active" | "special";
  /** For kind === "special": git | problems */
  special?: "git" | "problems";
  /** When false, chip is shown struck-through and omitted from the prompt */
  enabled: boolean;
}

/** Max chars inlined for a file picked from outside the workspace. */
const MAX_DOCUMENT_INLINE = 48_000;

export interface BuiltContext {
  /** Full user payload (legacy). Prefer system + plain user text. */
  text: string;
  chips: ContextChip[];
}

/**
 * Claude Code–style context payload:
 * - no full-file dumps every turn
 * - paths / env / project rules only
 * - small explicit selections may be inlined (capped)
 */
export interface WorkspaceSnapshot {
  /** Lightweight index for system prompt (paths, env, rules). */
  contextBlock: string;
  chips: ContextChip[];
}

export interface ChipView {
  id: string;
  label: string;
  kind: string;
  enabled: boolean;
  removable: boolean;
}

/** Max chars for a single inlined selection (user explicitly highlighted). */
const MAX_SELECTION_INLINE = 4_000;
/** Budget for all inlined selections + project rules bodies. */
const DEFAULT_LIGHT_BUDGET = 16_000;

/**
 * Static system prefix (A1 slim + C1 cache-friendly).
 * Keep stable across turns so providers can prompt-cache the prefix.
 * Tool schemas are sent separately — do not list every tool here.
 */
const STATIC_SYSTEM_PROMPT = `You are GrokCode, an expert coding agent in VS Code.

Rules:
- Do not assume file contents — use tools (read_file/grep/list_dir/diagnostics/git_*) for current state.
- Paths in context are pointers only, not file bodies. @mentions pin paths; images may be attached to the user message.
- Prefer str_replace for small edits; write_file for new files or full rewrites.
- read_file lines are "N|content" — never include the "N|" prefix in edits.
- Stay inside the workspace. Prefer git_* over shell git. run_terminal only for build/test.
- For up-to-date external docs/errors/APIs use web_search, then web_fetch on good URLs.
- Project instructions (GROK.md / AGENTS.md / CLAUDE.md) and Available skills sections below take priority over defaults when they conflict.
- When a skill matches the task (or user runs /skill-name), follow that skill's instructions.
- Be concise. After edits, say what changed and why. Workspace-relative paths.`;

const ACTIVE_CHIP_ID = "__active__";

export class WorkspaceContext {
  private explicit: ContextChip[] = [];
  private chipSeq = 0;
  /** Whether the auto-attached active editor is included in path index */
  private activeEnabled = true;

  getSystemPrompt(): string {
    return STATIC_SYSTEM_PROMPT;
  }

  /** Stable static prefix (C1) — does not change per turn. */
  getStaticSystemPrompt(): string {
    return STATIC_SYSTEM_PROMPT;
  }

  /**
   * Dynamic system slice only (env, paths, rules, skills, selections, checkpoints).
   * Rebuilt each turn; kept separate from static for cache-friendly prefix.
   */
  composeDynamicSystem(
    contextBlock?: string,
    extras?: {
      checkpointNote?: string;
      /** Full skill body for this turn (slash or auto-invoke). */
      activeSkill?: string;
    }
  ): string {
    const parts: string[] = [];
    const note = extras?.checkpointNote?.trim();
    if (note) {
      parts.push(`## Recent agent edits (checkpoint)\n${note}`);
    }
    const skill = extras?.activeSkill?.trim();
    if (skill) {
      parts.push(skill);
    }
    const ctx = contextBlock?.trim();
    if (ctx) {
      parts.push(ctx);
    }
    return parts.join("\n\n");
  }

  /**
   * Full system string: static + dynamic (static first for prompt-cache).
   */
  composeSystemPrompt(
    contextBlock?: string,
    extras?: {
      checkpointNote?: string;
      activeSkill?: string;
    }
  ): string {
    const dyn = this.composeDynamicSystem(contextBlock, extras);
    if (!dyn) {
      return STATIC_SYSTEM_PROMPT;
    }
    return `${STATIC_SYSTEM_PROMPT}\n\n---\n\n${dyn}`;
  }

  /** Workspace root folder path, if any. */
  workspaceRoot(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  }

  /** Discover skills for the current workspace (cached ~5s). */
  getSkills(): SkillInfo[] {
    return getSkillsCached(this.workspaceRoot());
  }

  /**
   * Skills catalog block for system prompt (names + descriptions).
   */
  buildSkillsCatalogSection(): string {
    return formatSkillsCatalog(this.getSkills());
  }

  formatActiveSkill(skill: SkillInfo, args?: string): string {
    return formatSkillActivation(skill, args);
  }

  /**
   * API-ready system messages: optional two-part system for clearer tiering.
   * xAI accepts a single system message — we still join with stable static prefix.
   */
  composeSystemMessages(
    contextBlock?: string,
    extras?: { checkpointNote?: string }
  ): Array<{ role: "system"; content: string }> {
    return [
      {
        role: "system",
        content: this.composeSystemPrompt(contextBlock, extras),
      },
    ];
  }

  /**
   * Build Claude Code–style context: env + path index + project rules + small selections.
   * Does NOT embed full pinned/active files.
   */
  async buildWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
    const config = vscode.workspace.getConfiguration("grokcode");
    const budget = Math.min(
      48_000,
      Math.max(
        4_000,
        config.get<number>("maxContextChars", DEFAULT_LIGHT_BUDGET)
      )
    );
    const doNotLink = config.get<boolean>("doNotLinkFiles", false);
    const includeActive =
      !doNotLink && config.get<boolean>("includeActiveFile", true);

    const sections: string[] = [];
    let used = 0;
    const take = (block: string): boolean => {
      const t = block.trim();
      if (!t) {
        return true;
      }
      if (used + t.length + 2 > budget) {
        return false;
      }
      sections.push(t);
      used += t.length + 2;
      return true;
    };

    // 1) Environment (always small)
    take(await this.buildEnvironmentSection());

    if (doNotLink) {
      return {
        contextBlock: sections.join("\n\n"),
        chips: [],
      };
    }

    // 2) Path index — pointers only
    const pathIndex = this.buildPathIndexSection(includeActive);
    take(pathIndex.block);

    // 2b) Special @mentions: git / problems snapshots
    if (this.hasSpecialEnabled("git")) {
      const gitBlock = await this.buildGitStatusSection();
      if (gitBlock) {
        take(gitBlock);
      }
    }
    if (this.hasSpecialEnabled("problems")) {
      const problemsBlock = this.buildProblemsSection();
      if (problemsBlock) {
        take(problemsBlock);
      }
    }

    // 3) Project instructions — local .grok/GROK.md + global ~/.grok/projects/<name>/GROK.md
    //    plus AGENTS.md / CLAUDE.md / rules dirs (Claude Code–style memory)
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const rules = formatProjectRulesSection(
      folder,
      Math.max(0, Math.min(28_000, budget - used))
    );
    if (rules) {
      take(rules);
    }

    // 3b) Skills catalog (name + description; full body on /skill or auto-match)
    const skillsBlock = this.buildSkillsCatalogSection();
    if (skillsBlock) {
      take(skillsBlock);
    }

    // 4) Explicit selections only (user-highlighted snippets) — capped
    const sel = this.buildSelectionsSection(Math.max(0, budget - used));
    if (sel) {
      take(sel);
    }

    const chips: ContextChip[] = this.explicit.filter((c) => c.enabled);
    if (includeActive && this.activeEnabled && pathIndex.activeChip) {
      chips.push(pathIndex.activeChip);
    }

    return {
      contextBlock: sections.join("\n\n"),
      chips,
    };
  }

  /** @deprecated Prefer buildWorkspaceSnapshot + composeSystemPrompt */
  async buildUserMessage(userText: string): Promise<BuiltContext> {
    return { text: userText, chips: this.explicit.filter((c) => c.enabled) };
  }

  listChips(): ContextChip[] {
    return [...this.explicit];
  }

  /** Chips for the UI, including the live active-file chip when present */
  listViewChips(): ChipView[] {
    const config = vscode.workspace.getConfiguration("grokcode");
    if (config.get<boolean>("doNotLinkFiles", false)) {
      return [];
    }

    const views: ChipView[] = this.explicit.map((c) => ({
      id: c.id,
      label: c.label,
      kind: c.kind,
      enabled: c.enabled,
      removable: true,
    }));

    const active = this.getActiveMeta();
    if (active) {
      const already = this.explicit.some(
        (c) => c.filePath === active.filePath && c.kind === "file" && c.enabled
      );
      if (!already) {
        views.unshift({
          id: ACTIVE_CHIP_ID,
          label: active.label,
          kind: "active",
          enabled: this.activeEnabled,
          removable: false,
        });
      }
    }

    return views;
  }

  clear(): void {
    this.explicit = [];
    this.activeEnabled = true;
  }

  removeChip(id: string): void {
    if (id === ACTIVE_CHIP_ID) {
      return;
    }
    this.explicit = this.explicit.filter((c) => c.id !== id);
  }

  toggleChip(id: string): void {
    if (id === ACTIVE_CHIP_ID) {
      this.activeEnabled = !this.activeEnabled;
      return;
    }
    const chip = this.explicit.find((c) => c.id === id);
    if (chip) {
      chip.enabled = !chip.enabled;
    }
  }

  addFile(uri: vscode.Uri): ContextChip | undefined {
    const existing = this.explicit.find(
      (c) => c.kind === "file" && c.filePath === uri.fsPath
    );
    if (existing) {
      existing.enabled = true;
      return existing;
    }

    const chip: ContextChip = {
      id: `chip-${++this.chipSeq}`,
      label: vscode.workspace.asRelativePath(uri),
      filePath: uri.fsPath,
      kind: "file",
      enabled: true,
    };
    this.explicit.push(chip);
    return chip;
  }

  /**
   * Attach a text document (typically outside the workspace) with inlined body.
   * Agent cannot read_file outside workspace — content must ship in context.
   */
  addDocument(
    label: string,
    content: string,
    filePath?: string
  ): ContextChip {
    const existing = filePath
      ? this.explicit.find(
          (c) =>
            (c.kind === "document" || c.kind === "file") &&
            c.filePath === filePath
        )
      : undefined;
    if (existing && existing.kind === "document") {
      existing.enabled = true;
      existing.content = content;
      existing.label = label;
      return existing;
    }

    let body = (content || "").replace(/\r\n/g, "\n");
    if (body.length > MAX_DOCUMENT_INLINE) {
      body =
        body.slice(0, MAX_DOCUMENT_INLINE) +
        `\n…[truncated ${body.length - MAX_DOCUMENT_INLINE} chars]`;
    }

    const chip: ContextChip = {
      id: `chip-${++this.chipSeq}`,
      label,
      filePath,
      content: body,
      kind: "document",
      enabled: true,
    };
    this.explicit.push(chip);
    return chip;
  }

  /** True if absolute path sits under any workspace folder. */
  isInsideWorkspace(fsPath: string): boolean {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders?.length || !fsPath) {
      return false;
    }
    const target = path.resolve(fsPath);
    for (const folder of folders) {
      const root = path.resolve(folder.uri.fsPath);
      if (process.platform === "win32") {
        const rl = root.toLowerCase();
        const tl = target.toLowerCase();
        if (tl === rl || tl.startsWith(rl + path.sep)) {
          return true;
        }
      } else if (target === root || target.startsWith(root + path.sep)) {
        return true;
      }
    }
    return false;
  }

  addFolder(uri: vscode.Uri): ContextChip | undefined {
    const abs = uri.fsPath;
    const existing = this.explicit.find(
      (c) => c.kind === "folder" && c.filePath === abs
    );
    if (existing) {
      existing.enabled = true;
      return existing;
    }
    let rel = vscode.workspace.asRelativePath(uri);
    if (!rel.endsWith("/") && !rel.endsWith("\\")) {
      rel = rel + "/";
    }
    const chip: ContextChip = {
      id: `chip-${++this.chipSeq}`,
      label: rel.replace(/\\/g, "/"),
      filePath: abs,
      kind: "folder",
      enabled: true,
    };
    this.explicit.push(chip);
    return chip;
  }

  addSpecial(special: "git" | "problems"): ContextChip {
    const existing = this.explicit.find(
      (c) => c.kind === "special" && c.special === special
    );
    if (existing) {
      existing.enabled = true;
      return existing;
    }
    const labels: Record<"git" | "problems", string> = {
      git: "@git",
      problems: "@problems",
    };
    const chip: ContextChip = {
      id: `chip-${++this.chipSeq}`,
      label: labels[special],
      kind: "special",
      special,
      enabled: true,
    };
    this.explicit.push(chip);
    return chip;
  }

  /**
   * Pin files/folders/specials referenced via @mentions in the user message.
   */
  applyTextMentions(text: string): void {
    const mentions = parseMentionsFromText(text);
    for (const m of mentions) {
      if (m.special) {
        this.addSpecial(m.special);
        continue;
      }
      this.pinPathMention(m.insert);
    }
  }

  /** Resolve a relative or absolute path mention into a file/folder chip. */
  pinPathMention(insert: string): ContextChip | undefined {
    const cleaned = insert.replace(/^["']|["']$/g, "").trim();
    if (!cleaned) {
      return undefined;
    }
    const folders = vscode.workspace.workspaceFolders;
    if (!folders?.length) {
      return undefined;
    }

    let abs: string;
    if (path.isAbsolute(cleaned)) {
      abs = path.normalize(cleaned);
    } else {
      const root = folders[0]?.uri.fsPath;
      if (!root) {
        return undefined;
      }
      abs = path.normalize(path.join(root, cleaned));
    }

    try {
      if (!fs.existsSync(abs)) {
        // Still pin as file pointer so the agent can try read_file
        return this.addFile(vscode.Uri.file(abs));
      }
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        return this.addFolder(vscode.Uri.file(abs));
      }
      return this.addFile(vscode.Uri.file(abs));
    } catch {
      return this.addFile(vscode.Uri.file(abs));
    }
  }

  addSelection(
    uri: vscode.Uri,
    selection: vscode.Selection,
    text: string
  ): ContextChip {
    const rel = vscode.workspace.asRelativePath(uri);
    const start = selection.start.line + 1;
    const end = selection.end.line + 1;
    const range = start === end ? `L${start}` : `L${start}-${end}`;

    const chip: ContextChip = {
      id: `chip-${++this.chipSeq}`,
      label: `${rel} ${range}`,
      filePath: uri.fsPath,
      content: text,
      kind: "selection",
      enabled: true,
    };
    this.explicit.push(chip);
    return chip;
  }

  private hasSpecialEnabled(special: "git" | "problems"): boolean {
    return this.explicit.some(
      (c) => c.enabled && c.kind === "special" && c.special === special
    );
  }

  describeActiveHint(): string | undefined {
    return undefined;
  }

  private async buildEnvironmentSection(): Promise<string> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const root = folder ? folder.uri.fsPath : "(no workspace)";
    const relRoot = folder
      ? vscode.workspace.asRelativePath(folder.uri, false) || "."
      : ".";
    const lines = [
      "## Environment",
      `- OS: ${process.platform} ${process.arch}`,
      `- Workspace: ${root}`,
      `- Workspace name: ${folder?.name || relRoot}`,
      `- Shell hint: ${process.platform === "win32" ? "windows (prefer Git Bash via run_terminal when available)" : "unix"}`,
    ];

    // Open editors — paths only (Claude-style)
    const openPaths: string[] = [];
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme !== "file" || doc.isUntitled) {
        continue;
      }
      openPaths.push(vscode.workspace.asRelativePath(doc.uri));
      if (openPaths.length >= 12) {
        break;
      }
    }
    if (openPaths.length) {
      lines.push(`- Open editors: ${openPaths.join(", ")}`);
    }

    const branch = await this.tryGitBranch(root);
    if (branch) {
      lines.push(`- Git branch: ${branch}`);
    }

    return lines.join("\n");
  }

  private tryGitBranch(cwd: string): Promise<string | undefined> {
    if (!cwd || cwd.startsWith("(")) {
      return Promise.resolve(undefined);
    }
    return new Promise((resolve) => {
      const child = spawn(
        "git",
        ["rev-parse", "--abbrev-ref", "HEAD"],
        {
          cwd,
          shell: false,
          windowsHide: true,
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        }
      );
      let out = "";
      const t = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        resolve(undefined);
      }, 1500);
      child.stdout?.on("data", (d: Buffer) => {
        out += d.toString("utf8");
      });
      child.on("error", () => {
        clearTimeout(t);
        resolve(undefined);
      });
      child.on("close", (code) => {
        clearTimeout(t);
        if (code === 0 && out.trim()) {
          resolve(out.trim());
        } else {
          resolve(undefined);
        }
      });
    });
  }

  private buildPathIndexSection(includeActive: boolean): {
    block: string;
    activeChip?: ContextChip;
  } {
    const lines: string[] = [
      "## Path index (pointers — use read_file for contents)",
    ];
    let activeChip: ContextChip | undefined;

    const pinned = this.explicit.filter(
      (c) => c.enabled && c.kind === "file" && c.filePath
    );
    if (pinned.length) {
      lines.push("### User-pinned files (@mentions / chips)");
      for (const c of pinned) {
        const rel =
          c.label ||
          (c.filePath
            ? vscode.workspace.asRelativePath(c.filePath)
            : "(unknown)");
        lines.push(`- ${rel}`);
      }
    }

    const docs = this.explicit.filter(
      (c) => c.enabled && c.kind === "document"
    );
    if (docs.length) {
      lines.push("### Attached documents (full text inlined below)");
      for (const c of docs) {
        lines.push(`- ${c.label}${c.filePath ? ` (${c.filePath})` : ""}`);
      }
    }

    const folders = this.explicit.filter(
      (c) => c.enabled && c.kind === "folder" && c.filePath
    );
    if (folders.length) {
      lines.push("### User-pinned folders (@mentions)");
      for (const c of folders) {
        lines.push(`- ${c.label}`);
      }
    }

    const specials = this.explicit.filter(
      (c) => c.enabled && c.kind === "special"
    );
    if (specials.length) {
      lines.push("### Special context");
      for (const c of specials) {
        lines.push(`- ${c.label}`);
      }
    }

    const sels = this.explicit.filter(
      (c) => c.enabled && c.kind === "selection" && c.filePath
    );
    if (sels.length) {
      lines.push("### User selections (snippets may follow below)");
      for (const c of sels) {
        lines.push(`- ${c.label}`);
      }
    }

    if (includeActive && this.activeEnabled) {
      const editor = vscode.window.activeTextEditor;
      if (editor && !editor.document.isUntitled) {
        const fsPath = editor.document.uri.fsPath;
        const already = pinned.some((c) => c.filePath === fsPath);
        if (!already) {
          const rel = vscode.workspace.asRelativePath(editor.document.uri);
          const sel = editor.selection;
          let pointer = rel;
          if (!sel.isEmpty) {
            const start = sel.start.line + 1;
            const end = sel.end.line + 1;
            const range =
              start === end ? `L${start}` : `L${start}-${end}`;
            pointer = `${rel}:${range} (active selection)`;
          } else {
            const line = editor.selection.active.line + 1;
            pointer = `${rel}:L${line} (active cursor)`;
          }
          lines.push("### Active editor");
          lines.push(`- ${pointer}`);
          activeChip = {
            id: ACTIVE_CHIP_ID,
            label: this.getActiveMeta()?.label || path.basename(rel),
            filePath: fsPath,
            kind: "active",
            enabled: true,
          };
        }
      }
    }

    if (lines.length <= 1) {
      lines.push("(no pinned paths — discover via list_dir / grep / read_file)");
    }

    return { block: lines.join("\n"), activeChip };
  }

  private async buildGitStatusSection(): Promise<string | undefined> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) {
      return undefined;
    }
    const status = await this.runGit(folder, ["status", "--porcelain", "-b"]);
    if (!status) {
      return "## @git\n(git status unavailable)";
    }
    let body = status.trim();
    if (body.length > 6_000) {
      body = body.slice(0, 6_000) + "\n…[truncated]";
    }
    return `## @git (status)\n\`\`\`\n${body}\n\`\`\``;
  }

  private buildProblemsSection(): string | undefined {
    const diags = vscode.languages.getDiagnostics();
    const lines: string[] = ["## @problems (workspace diagnostics)"];
    let count = 0;
    const max = 60;
    for (const [uri, list] of diags) {
      if (!list.length) {
        continue;
      }
      const rel = vscode.workspace.asRelativePath(uri);
      for (const d of list) {
        if (d.severity > vscode.DiagnosticSeverity.Warning) {
          continue;
        }
        const sev =
          d.severity === vscode.DiagnosticSeverity.Error
            ? "error"
            : "warning";
        const line = d.range.start.line + 1;
        const msg = (d.message || "").replace(/\s+/g, " ").slice(0, 200);
        lines.push(`- [${sev}] ${rel}:${line} — ${msg}`);
        count += 1;
        if (count >= max) {
          lines.push(`…(+ more diagnostics)`);
          return lines.join("\n");
        }
      }
    }
    if (count === 0) {
      lines.push("(no errors or warnings)");
    }
    return lines.join("\n");
  }

  private runGit(cwd: string, args: string[]): Promise<string | undefined> {
    return new Promise((resolve) => {
      const child = spawn("git", args, {
        cwd,
        shell: false,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      });
      let out = "";
      const t = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        resolve(undefined);
      }, 2500);
      child.stdout?.on("data", (d: Buffer) => {
        out += d.toString("utf8");
      });
      child.on("error", () => {
        clearTimeout(t);
        resolve(undefined);
      });
      child.on("close", (code) => {
        clearTimeout(t);
        if (code === 0 || out.trim()) {
          resolve(out);
        } else {
          resolve(undefined);
        }
      });
    });
  }

  private buildSelectionsSection(budget: number): string | undefined {
    if (budget < 100) {
      return undefined;
    }
    const sels = this.explicit.filter(
      (c) =>
        c.enabled &&
        (c.kind === "selection" || c.kind === "document") &&
        c.content
    );
    if (!sels.length) {
      return undefined;
    }
    const parts: string[] = [
      "## User-attached content",
      "Explicit selections and documents the user attached (may include files outside the workspace).",
    ];
    let used = parts.join("\n").length;
    for (const c of sels) {
      let body = (c.content || "").replace(/\r\n/g, "\n").trim();
      const cap =
        c.kind === "document" ? MAX_DOCUMENT_INLINE : MAX_SELECTION_INLINE;
      if (body.length > cap) {
        body = body.slice(0, cap) + "\n…[truncated]";
      }
      const lang = langFromPath(c.filePath || c.label);
      const heading =
        c.kind === "document"
          ? `### Document: ${c.label}`
          : `### ${c.label}`;
      const block = `${heading}\n\`\`\`${lang}\n${body}\n\`\`\``;
      if (used + block.length + 2 > budget) {
        // Still try a truncated fit for documents
        const room = budget - used - 80;
        if (room > 200) {
          parts.push(
            `${heading}\n\`\`\`${lang}\n${body.slice(0, room)}\n…[truncated]\n\`\`\``
          );
        }
        break;
      }
      parts.push(block);
      used += block.length + 2;
    }
    return parts.length > 2 ? parts.join("\n\n") : undefined;
  }

  private getActiveMeta():
    | { label: string; filePath: string }
    | undefined {
    const config = vscode.workspace.getConfiguration("grokcode");
    if (!config.get<boolean>("includeActiveFile", true)) {
      return undefined;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.isUntitled) {
      return undefined;
    }
    const rel = vscode.workspace.asRelativePath(editor.document.uri);
    const sel = editor.selection;
    if (!sel.isEmpty) {
      const start = sel.start.line + 1;
      const end = sel.end.line + 1;
      const range = start === end ? `L${start}` : `L${start}-${end}`;
      return {
        label: `${path.basename(rel)} ${range}`,
        filePath: editor.document.uri.fsPath,
      };
    }
    return {
      label: `${path.basename(rel)} (active)`,
      filePath: editor.document.uri.fsPath,
    };
  }
}

function langFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, "");
  const map: Record<string, string> = {
    ts: "ts",
    tsx: "tsx",
    js: "js",
    jsx: "jsx",
    mjs: "js",
    cjs: "js",
    json: "json",
    md: "md",
    css: "css",
    scss: "scss",
    html: "html",
    py: "py",
    rs: "rs",
    go: "go",
    java: "java",
    kt: "kt",
    cs: "cs",
    cpp: "cpp",
    c: "c",
    h: "c",
    hpp: "cpp",
    rb: "rb",
    php: "php",
    sh: "bash",
    bash: "bash",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
    sql: "sql",
    xml: "xml",
    vue: "vue",
    svelte: "svelte",
  };
  return map[ext] || ext || "";
}
