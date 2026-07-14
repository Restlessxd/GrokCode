import { spawn } from "child_process";
import * as path from "path";
import * as vscode from "vscode";
import { truncate } from "./pathSafety";
import type { ToolExecResult } from "./types";

function fail(message: string): ToolExecResult {
  return { ok: false, content: `Error: ${message}`, summary: message };
}

function ok(content: string, summary: string): ToolExecResult {
  return {
    ok: true,
    content: truncate(content),
    summary,
    preview: { kind: "text", content: truncate(content, 12_000) },
  };
}

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

/**
 * Run git in workspace root. Returns stdout+stderr and exit code.
 */
export function runGit(
  args: string[],
  opts?: { cwd?: string; timeoutMs?: number }
): Promise<{ code: number; stdout: string; stderr: string }> {
  const cwd = opts?.cwd || workspaceRoot();
  if (!cwd) {
    return Promise.resolve({
      code: 1,
      stdout: "",
      stderr: "No workspace folder open",
    });
  }
  const timeoutMs = opts?.timeoutMs ?? 30_000;

  return new Promise((resolve) => {
    const child = spawn("git", args, {
      cwd,
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_OPTIONAL_LOCKS: "0",
      },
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
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(124);
    }, timeoutMs);
    child.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      finish(1);
      stderr = err.message;
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      finish(code ?? 1);
    });
  });
}

export async function gitStatusTool(): Promise<ToolExecResult> {
  const root = workspaceRoot();
  if (!root) {
    return fail("No workspace folder open");
  }
  const branch = await runGit([
    "rev-parse",
    "--abbrev-ref",
    "HEAD",
  ]);
  const status = await runGit([
    "status",
    "--porcelain=v1",
    "-b",
    "--untracked-files=normal",
  ]);
  if (status.code !== 0 && !status.stdout) {
    return fail(
      status.stderr.trim() ||
        "git status failed (not a git repo? install git?)"
    );
  }
  const head =
    branch.code === 0 ? branch.stdout.trim() : "(unknown branch)";
  const body = [
    `repo: ${path.basename(root)}`,
    `branch: ${head}`,
    "",
    status.stdout.trim() || "(clean working tree)",
    status.stderr.trim() ? `\nstderr:\n${status.stderr.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const lines = status.stdout
    .split("\n")
    .filter((l) => l && !l.startsWith("##")).length;
  return ok(body, lines ? `git status · ${lines} change(s)` : "git status · clean");
}

export async function gitDiffTool(args: {
  path?: string;
  staged?: boolean;
  maxChars?: number;
}): Promise<ToolExecResult> {
  const root = workspaceRoot();
  if (!root) {
    return fail("No workspace folder open");
  }
  const gitArgs = ["diff", "--no-color", "--find-renames"];
  if (args.staged) {
    gitArgs.push("--cached");
  }
  if (args.path?.trim()) {
    gitArgs.push("--", args.path.trim());
  }
  const res = await runGit(gitArgs, { timeoutMs: 45_000 });
  if (res.code !== 0 && !res.stdout) {
    return fail(res.stderr.trim() || "git diff failed");
  }
  let text = res.stdout || "(no diff)";
  const max = Math.min(200_000, Math.max(4_000, args.maxChars ?? 80_000));
  if (text.length > max) {
    text = text.slice(0, max) + `\n… truncated (${text.length} chars total)`;
  }
  const summary = args.staged
    ? args.path
      ? `git diff --staged ${args.path}`
      : "git diff --staged"
    : args.path
      ? `git diff ${args.path}`
      : "git diff";
  return ok(text, summary);
}

export async function gitLogTool(args: {
  max?: number;
  path?: string;
}): Promise<ToolExecResult> {
  const n = Math.min(50, Math.max(1, args.max ?? 15));
  const gitArgs = [
    "log",
    `-n${n}`,
    "--date=short",
    "--pretty=format:%h %ad %an · %s",
  ];
  if (args.path?.trim()) {
    gitArgs.push("--", args.path.trim());
  }
  const res = await runGit(gitArgs);
  if (res.code !== 0 && !res.stdout) {
    return fail(res.stderr.trim() || "git log failed");
  }
  const body = res.stdout.trim() || "(no commits)";
  return ok(body, `git log · ${n}`);
}

export async function gitCommitTool(
  args: { message?: string },
  confirm: () => Promise<boolean>
): Promise<ToolExecResult> {
  const message = (args.message || "").trim();
  if (!message) {
    return fail("message is required for git_commit");
  }
  // Never allow multiline shell injection via -m; pass as single -m arg
  if (message.length > 4000) {
    return fail("commit message too long");
  }

  const status = await runGit(["status", "--porcelain=v1"]);
  if (status.code !== 0) {
    return fail(status.stderr.trim() || "git status failed");
  }
  if (!status.stdout.trim()) {
    return fail("Nothing to commit (working tree clean). Stage files first.");
  }

  const staged = await runGit(["diff", "--cached", "--name-only"]);
  const hasStaged = Boolean(staged.stdout.trim());
  if (!hasStaged) {
    return fail(
      "No staged files. Use run_terminal to `git add …` first, or stage in the SCM view."
    );
  }

  const allowed = await confirm();
  if (!allowed) {
    return fail("User denied git_commit");
  }

  const res = await runGit(["commit", "-m", message]);
  if (res.code !== 0) {
    return fail(
      (res.stderr || res.stdout || "git commit failed").trim()
    );
  }
  const out = (res.stdout + "\n" + res.stderr).trim();
  return ok(out || `Committed: ${message}`, `git commit · ${message.slice(0, 48)}`);
}
