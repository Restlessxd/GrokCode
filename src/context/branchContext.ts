/**
 * Branch / PR / diff context for /pr and /diff slash commands.
 */

import * as vscode from "vscode";
import { runGit } from "../tools/gitTools";

const MAX_DIFF_CHARS = 48_000;
const MAX_DIAG_LINES = 40;

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

async function detectDefaultBase(cwd: string): Promise<string> {
  for (const cand of ["main", "master", "develop", "trunk"]) {
    const r = await runGit(["rev-parse", "--verify", cand], { cwd });
    if (r.code === 0) {
      return cand;
    }
    const r2 = await runGit(["rev-parse", "--verify", `origin/${cand}`], {
      cwd,
    });
    if (r2.code === 0) {
      return `origin/${cand}`;
    }
  }
  // fallback: merge-base with HEAD~ if none
  return "HEAD~20";
}

function clip(s: string, max: number): string {
  if (s.length <= max) {
    return s;
  }
  return s.slice(0, max) + `\n…[truncated ${s.length - max} chars]`;
}

function diagnosticsSection(): string {
  const diags = vscode.languages.getDiagnostics();
  const lines: string[] = ["### Diagnostics (errors/warnings)"];
  let n = 0;
  for (const [uri, list] of diags) {
    for (const d of list) {
      if (d.severity > vscode.DiagnosticSeverity.Warning) {
        continue;
      }
      const sev =
        d.severity === vscode.DiagnosticSeverity.Error ? "error" : "warning";
      const rel = vscode.workspace.asRelativePath(uri);
      const line = d.range.start.line + 1;
      lines.push(
        `- [${sev}] ${rel}:${line} — ${(d.message || "").replace(/\s+/g, " ").slice(0, 180)}`
      );
      n += 1;
      if (n >= MAX_DIAG_LINES) {
        lines.push("…(+ more)");
        return lines.join("\n");
      }
    }
  }
  if (n === 0) {
    lines.push("(no errors or warnings)");
  }
  return lines.join("\n");
}

/**
 * Uncommitted + optional base...HEAD diff.
 * @param baseRef e.g. main, origin/main, HEAD~3 — empty = working tree only
 */
export async function buildDiffContext(baseRef?: string): Promise<{
  ok: boolean;
  text: string;
  summary: string;
}> {
  const cwd = workspaceRoot();
  if (!cwd) {
    return { ok: false, text: "", summary: "No workspace folder" };
  }

  const parts: string[] = ["## Git diff context"];
  const branch = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
  const branchName = branch.stdout.trim() || "?";
  parts.push(`- Branch: \`${branchName}\``);

  const status = await runGit(["status", "--porcelain=v1", "-b"], { cwd });
  parts.push("", "### Status", "```", clip(status.stdout.trim() || "(clean)", 4_000), "```");

  // Working tree diff (unstaged + staged)
  const unstaged = await runGit(["diff", "--no-color"], { cwd });
  const staged = await runGit(["diff", "--cached", "--no-color"], { cwd });
  let body = "";
  if (staged.stdout.trim()) {
    body += "### Staged\n```diff\n" + staged.stdout.trim() + "\n```\n\n";
  }
  if (unstaged.stdout.trim()) {
    body += "### Unstaged\n```diff\n" + unstaged.stdout.trim() + "\n```\n\n";
  }

  let base = (baseRef || "").trim();
  if (base) {
    // verify ref
    const ver = await runGit(["rev-parse", "--verify", base], { cwd });
    if (ver.code !== 0) {
      parts.push(`\n(Ref \`${base}\` not found — showing working tree only.)`);
      base = "";
    }
  }

  if (base) {
    const range = `${base}...HEAD`;
    const against = await runGit(
      ["diff", "--no-color", range, "--stat"],
      { cwd }
    );
    const full = await runGit(["diff", "--no-color", range], { cwd });
    parts.push(`\n### Diff vs \`${base}\` (\`${range}\`)`);
    if (against.stdout.trim()) {
      parts.push("```", clip(against.stdout.trim(), 3_000), "```");
    }
    if (full.stdout.trim()) {
      body += `### Full diff ${range}\n\`\`\`diff\n${full.stdout.trim()}\n\`\`\`\n`;
    }
  }

  if (!body.trim()) {
    body = "(no textual diff — clean tree or binary-only changes)\n";
  }

  parts.push("", clip(body, MAX_DIFF_CHARS));
  parts.push("", diagnosticsSection());

  const text = parts.join("\n");
  const summary = base
    ? `diff vs ${base} · ${branchName}`
    : `working tree · ${branchName}`;
  return { ok: true, text, summary };
}

/**
 * PR-style review pack: branch, log, diff vs main, diagnostics.
 */
export async function buildPrContext(baseRef?: string): Promise<{
  ok: boolean;
  text: string;
  summary: string;
  base: string;
  branch: string;
}> {
  const cwd = workspaceRoot();
  if (!cwd) {
    return {
      ok: false,
      text: "",
      summary: "No workspace",
      base: "",
      branch: "",
    };
  }

  const branchR = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], { cwd });
  const branch = branchR.stdout.trim() || "HEAD";
  const base = (baseRef || "").trim() || (await detectDefaultBase(cwd));

  const parts: string[] = [
    "## PR / branch review context",
    `- Current branch: \`${branch}\``,
    `- Base: \`${base}\``,
    "",
  ];

  const log = await runGit(
    ["log", "--oneline", "--no-decorate", "-20", `${base}..HEAD`],
    { cwd }
  );
  parts.push(
    "### Commits",
    "```",
    clip(log.stdout.trim() || "(no commits ahead of base)", 4_000),
    "```",
    ""
  );

  const stat = await runGit(
    ["diff", "--stat", "--no-color", `${base}...HEAD`],
    { cwd }
  );
  parts.push(
    "### Diffstat",
    "```",
    clip(stat.stdout.trim() || "(empty)", 4_000),
    "```",
    ""
  );

  const diff = await runGit(
    ["diff", "--no-color", `${base}...HEAD`],
    { cwd }
  );
  parts.push(
    "### Diff",
    "```diff",
    clip(diff.stdout.trim() || "(empty diff)", MAX_DIFF_CHARS),
    "```",
    ""
  );

  // Also include dirty working tree briefly
  const dirty = await runGit(["status", "--porcelain=v1"], { cwd });
  if (dirty.stdout.trim()) {
    parts.push(
      "### Uncommitted local changes",
      "```",
      clip(dirty.stdout.trim(), 3_000),
      "```",
      ""
    );
  }

  parts.push(diagnosticsSection());

  return {
    ok: true,
    text: parts.join("\n"),
    summary: `PR ${branch} vs ${base}`,
    base,
    branch,
  };
}
