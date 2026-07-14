/**
 * Optional git worktree isolation for subagents.
 * Falls back to shared workspace if git worktree fails.
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { runGit } from "../tools/gitTools";

export interface WorktreeResult {
  ok: boolean;
  path?: string;
  error?: string;
  /** Call to remove worktree when done (best-effort) */
  dispose?: () => Promise<void>;
}

export async function createSubagentWorktree(
  workspaceRoot: string,
  subagentId: string
): Promise<WorktreeResult> {
  const safeId = subagentId.replace(/[^\w.-]+/g, "_").slice(0, 40);
  const base = path.join(
    os.tmpdir(),
    "grokcode-worktrees",
    path.basename(workspaceRoot),
    safeId
  );

  try {
    fs.mkdirSync(path.dirname(base), { recursive: true });
    if (fs.existsSync(base)) {
      // clean stale
      try {
        await runGit(["worktree", "remove", "--force", base], {
          cwd: workspaceRoot,
          timeoutMs: 20_000,
        });
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(base, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }

    const branch = `grokcode/sa-${safeId}`;
    // Create worktree on new branch from HEAD
    const r = await runGit(
      ["worktree", "add", "-b", branch, base, "HEAD"],
      { cwd: workspaceRoot, timeoutMs: 60_000 }
    );
    if (r.code !== 0 || !fs.existsSync(base)) {
      // try without -b if branch exists
      const r2 = await runGit(["worktree", "add", base, "HEAD"], {
        cwd: workspaceRoot,
        timeoutMs: 60_000,
      });
      if (r2.code !== 0 || !fs.existsSync(base)) {
        return {
          ok: false,
          error:
            (r.stderr || r.stdout || r2.stderr || "worktree add failed").slice(
              0,
              400
            ),
        };
      }
    }

    return {
      ok: true,
      path: base,
      dispose: async () => {
        try {
          await runGit(["worktree", "remove", "--force", base], {
            cwd: workspaceRoot,
            timeoutMs: 30_000,
          });
        } catch {
          /* ignore */
        }
        try {
          await runGit(["branch", "-D", branch], {
            cwd: workspaceRoot,
            timeoutMs: 10_000,
          });
        } catch {
          /* ignore */
        }
      },
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
