/**
 * Accept / Reject proposed diffs + CodeLens on GrokCode virtual proposed docs.
 */

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { closeNativeDiff } from "./diffViewer";
import {
  applyHunkToText,
  clearPendingDiff,
  computeLineHunks,
  getPendingDiff,
  type LineHunk,
  type PendingDiff,
} from "./pendingDiffs";
import { resolveWorkspacePath } from "../tools/pathSafety";

const SCHEME = "grokcode-diff";

function relFromProposedUri(uri: vscode.Uri): string | undefined {
  // grokcode-diff:proposed/<stamp>/<encodedRel>
  if (uri.scheme !== SCHEME) {
    return undefined;
  }
  const p = uri.path || uri.fsPath || "";
  // path like /proposed/stamp/encoded or proposed/stamp/encoded
  const parts = p.replace(/^\//, "").split("/");
  if (parts[0] !== "proposed" || parts.length < 3) {
    // Uri.parse form: scheme:proposed/stamp/enc
    const raw = uri.toString().replace(/^grokcode-diff:/, "");
    const segs = raw.split("/");
    if (segs[0] !== "proposed" || segs.length < 3) {
      return undefined;
    }
    try {
      return decodeURIComponent(segs.slice(2).join("/"));
    } catch {
      return segs.slice(2).join("/");
    }
  }
  try {
    return decodeURIComponent(parts.slice(2).join("/"));
  } catch {
    return parts.slice(2).join("/");
  }
}

function absForPending(d: PendingDiff): string | undefined {
  if (d.absPath) {
    return d.absPath;
  }
  try {
    return resolveWorkspacePath(d.relPath).abs;
  } catch {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) {
      return undefined;
    }
    return path.join(root, d.relPath);
  }
}

export async function acceptPendingDiff(
  relPath: string
): Promise<{ ok: boolean; message: string }> {
  const d = getPendingDiff(relPath);
  if (!d) {
    return { ok: false, message: `No pending diff for ${relPath}` };
  }
  const abs = absForPending(d);
  if (!abs) {
    return { ok: false, message: "Cannot resolve path" };
  }
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, d.proposed, "utf8");
    clearPendingDiff(relPath);
    await closeNativeDiff(relPath);
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(abs));
    await vscode.window.showTextDocument(doc, {
      preview: false,
      preserveFocus: false,
    });
    return { ok: true, message: `Accepted ${d.relPath}` };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function rejectPendingDiff(
  relPath: string
): Promise<{ ok: boolean; message: string }> {
  const d = getPendingDiff(relPath);
  if (!d) {
    return { ok: false, message: `No pending diff for ${relPath}` };
  }
  clearPendingDiff(relPath);
  await closeNativeDiff(relPath);
  return { ok: true, message: `Rejected ${d.relPath}` };
}

export async function acceptHunkAtLine(
  relPath: string,
  proposedLine1Based: number
): Promise<{ ok: boolean; message: string }> {
  const d = getPendingDiff(relPath);
  if (!d) {
    return { ok: false, message: `No pending diff for ${relPath}` };
  }
  const hunks = computeLineHunks(d.original, d.proposed);
  const hunk =
    hunks.find((h) => h.lensLine === proposedLine1Based) ||
    hunks.find(
      (h) =>
        proposedLine1Based >= h.proposedStart + 1 &&
        proposedLine1Based <= h.proposedStart + Math.max(1, h.proposedCount)
    );
  if (!hunk) {
    return { ok: false, message: "No change hunk at this line" };
  }
  const merged = applyHunkToText(d.original, d.proposed, hunk);
  const abs = absForPending(d);
  if (!abs) {
    return { ok: false, message: "Cannot resolve path" };
  }
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, merged, "utf8");
    // Update pending original so remaining hunks apply cleanly
    const next: PendingDiff = {
      ...d,
      original: merged,
    };
    // If fully equal, clear
    if (next.original === next.proposed) {
      clearPendingDiff(relPath);
      await closeNativeDiff(relPath);
      return { ok: true, message: `Accepted last hunk · ${d.relPath}` };
    }
    // Re-open diff with new baseline
    clearPendingDiff(relPath);
    await closeNativeDiff(relPath);
    const { openNativeDiff, languageIdFromPath } = await import("./diffViewer");
    await openNativeDiff({
      relPath: d.relPath,
      absPath: abs,
      original: next.original,
      proposed: next.proposed,
      languageId: d.languageId || languageIdFromPath(d.relPath),
    });
    return {
      ok: true,
      message: `Accepted hunk @${hunk.lensLine} · ${d.relPath}`,
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

class DiffCodeLensProvider implements vscode.CodeLensProvider {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChange.event;

  refresh(): void {
    this._onDidChange.fire();
  }

  provideCodeLenses(
    document: vscode.TextDocument
  ): vscode.CodeLens[] {
    if (document.uri.scheme !== SCHEME) {
      return [];
    }
    const rel = relFromProposedUri(document.uri);
    if (!rel) {
      return [];
    }
    const d = getPendingDiff(rel);
    if (!d) {
      return [];
    }
    const lenses: vscode.CodeLens[] = [];
    const top = new vscode.Range(0, 0, 0, 0);
    lenses.push(
      new vscode.CodeLens(top, {
        title: "$(check) Accept all",
        command: "grokcode.diff.accept",
        arguments: [rel],
        tooltip: "Write proposed content to the file",
      }),
      new vscode.CodeLens(top, {
        title: "$(close) Reject",
        command: "grokcode.diff.reject",
        arguments: [rel],
        tooltip: "Discard proposed changes",
      })
    );

    const hunks = computeLineHunks(d.original, d.proposed);
    for (const h of hunks.slice(0, 40)) {
      const line = Math.max(0, Math.min(document.lineCount - 1, h.lensLine - 1));
      const range = new vscode.Range(line, 0, line, 0);
      lenses.push(
        new vscode.CodeLens(range, {
          title: `$(check) Accept hunk (+${h.proposedCount}/-${h.originalCount})`,
          command: "grokcode.diff.acceptHunk",
          arguments: [rel, h.lensLine],
          tooltip: "Apply only this change region to the file",
        })
      );
    }
    return lenses;
  }
}

export function registerDiffActions(
  context: vscode.ExtensionContext
): void {
  const lenses = new DiffCodeLensProvider();
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(
      { scheme: SCHEME },
      lenses
    ),
    vscode.commands.registerCommand(
      "grokcode.diff.accept",
      async (rel?: string) => {
        const target = rel || relFromActive();
        if (!target) {
          void vscode.window.showWarningMessage("No GrokCode diff active");
          return;
        }
        const r = await acceptPendingDiff(target);
        void vscode.window.showInformationMessage(
          r.ok ? r.message : `Accept failed: ${r.message}`
        );
        lenses.refresh();
      }
    ),
    vscode.commands.registerCommand(
      "grokcode.diff.reject",
      async (rel?: string) => {
        const target = rel || relFromActive();
        if (!target) {
          void vscode.window.showWarningMessage("No GrokCode diff active");
          return;
        }
        const r = await rejectPendingDiff(target);
        void vscode.window.showInformationMessage(r.message);
        lenses.refresh();
      }
    ),
    vscode.commands.registerCommand(
      "grokcode.diff.acceptHunk",
      async (rel?: string, line?: number) => {
        const target = rel || relFromActive();
        if (!target || !line) {
          void vscode.window.showWarningMessage("No hunk selected");
          return;
        }
        const r = await acceptHunkAtLine(target, Number(line));
        void vscode.window.showInformationMessage(
          r.ok ? r.message : `Hunk failed: ${r.message}`
        );
        lenses.refresh();
      }
    )
  );
}

function relFromActive(): string | undefined {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc) {
    return undefined;
  }
  return relFromProposedUri(doc.uri);
}

// silence unused type export if needed
export type { LineHunk };
