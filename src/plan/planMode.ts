/**
 * Plan Mode (Claude Code / Grok style):
 * - Explore + design before any code changes
 * - Only the session plan file may be written
 * - exit_plan_mode presents the plan for user approval
 */

import * as fs from "fs";
import * as path from "path";
import { ensureGrokcodeHome, sessionDir } from "../config/paths";

export type PlanModeState = "off" | "active";

export function sessionPlanPath(sessionId: string): string {
  return path.join(sessionDir(sessionId), "plan.md");
}

export function ensureSessionPlanDir(sessionId: string): string {
  ensureGrokcodeHome();
  const dir = sessionDir(sessionId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readPlanFile(sessionId: string): string {
  const p = sessionPlanPath(sessionId);
  try {
    if (!fs.existsSync(p)) {
      return "";
    }
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}

export function writePlanFile(sessionId: string, content: string): string {
  ensureSessionPlanDir(sessionId);
  const p = sessionPlanPath(sessionId);
  fs.writeFileSync(p, content ?? "", "utf8");
  return p;
}

export function clearPlanFile(sessionId: string): void {
  const p = sessionPlanPath(sessionId);
  try {
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  } catch {
    // ignore
  }
}

/** System instructions injected while Plan mode is active. */
export function planModeSystemBlock(planPath: string): string {
  return [
    "## Plan mode (ACTIVE)",
    "You are in **Plan mode**. Do NOT implement code changes yet.",
    "",
    "Goals:",
    "1. Explore the codebase with read-only tools (read_file, grep, list_dir, diagnostics, git_status/diff/log, web_*).",
    "2. Design a clear implementation plan.",
    "3. Write/update the plan via `update_plan` (only writable path in this mode).",
    "4. When ready, call `exit_plan_mode` so the user can Approve / Request changes / Quit.",
    "",
    "Rules:",
    "- **No** write_file / str_replace / run_terminal / git_commit on project files.",
    "- The only allowed write is `update_plan` → session plan file.",
    `- Plan file path (for your reference): \`${planPath}\``,
    "- Plan structure: Context · Recommended approach · Critical files · Reuse · Verification.",
    "- Prefer one recommended approach over listing every alternative.",
    "- If the task is trivial, still produce a short plan and call exit_plan_mode.",
    "",
    "After the user **Approves**, Plan mode turns off and you implement the plan.",
    "If they **Request changes**, stay in Plan mode and revise via update_plan.",
  ].join("\n");
}

export interface PlanReviewResult {
  action: "approve" | "revise" | "quit";
  feedback?: string;
}
