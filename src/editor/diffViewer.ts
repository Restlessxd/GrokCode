import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { setPendingDiff } from "./pendingDiffs";

const SCHEME = "grokcode-diff";

/**
 * Virtual docs for VS Code's native diff editor (Claude Code IDE approach).
 * Uses the editor's built-in diff — not `git diff`.
 */
class GrokDiffContentProvider implements vscode.TextDocumentContentProvider {
  private readonly contents = new Map<string, string>();
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this._onDidChange.event;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "";
  }

  set(uri: vscode.Uri, content: string): void {
    this.contents.set(uri.toString(), content);
    this._onDidChange.fire(uri);
  }

  delete(uri: vscode.Uri): void {
    this.contents.delete(uri.toString());
  }
}

let provider: GrokDiffContentProvider | undefined;
/** relPath → right (proposed) URI */
const openProposed = new Map<string, vscode.Uri>();
/** relPath → left URI if virtual */
const openOriginals = new Map<string, vscode.Uri>();

export function registerDiffViewer(
  context: vscode.ExtensionContext
): void {
  provider = new GrokDiffContentProvider();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, provider)
  );
}

export interface OpenNativeDiffOptions {
  relPath: string;
  absPath?: string;
  original: string;
  proposed: string;
  languageId?: string;
}

function virtualUri(
  kind: "original" | "proposed",
  stamp: string,
  relPath: string
): vscode.Uri {
  // Encode path segments so Windows paths / spaces work
  const encoded = encodeURIComponent(relPath.replace(/\\/g, "/"));
  return vscode.Uri.parse(`${SCHEME}:${kind}/${stamp}/${encoded}`);
}

/**
 * Open VS Code native side-by-side diff (Original | Proposed).
 * Matches Claude Code IDE integration via `vscode.diff`.
 */
export async function openNativeDiff(
  opts: OpenNativeDiffOptions
): Promise<{ left: vscode.Uri; right: vscode.Uri }> {
  if (!provider) {
    throw new Error(
      "Diff viewer not registered — reload the window (GrokCode activate)."
    );
  }

  // Close any previous diff for this path
  await closeNativeDiff(opts.relPath);

  const stamp = `${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const rel = opts.relPath.replace(/\\/g, "/");

  const right = virtualUri("proposed", stamp, rel);
  provider.set(right, opts.proposed ?? "");

  let left: vscode.Uri;
  const abs = opts.absPath;
  if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    left = vscode.Uri.file(abs);
  } else {
    left = virtualUri("original", stamp, rel);
    provider.set(left, opts.original ?? "");
    openOriginals.set(rel, left);
  }

  openProposed.set(rel, right);

  setPendingDiff({
    relPath: rel,
    absPath: abs,
    original: opts.original ?? "",
    proposed: opts.proposed ?? "",
    languageId: opts.languageId,
    createdAt: Date.now(),
  });

  const title = `${path.basename(rel)} (GrokCode · Proposed)`;

  // Beside the active editor so the chat sidebar stays visible for Allow/Reject
  await vscode.commands.executeCommand(
    "vscode.diff",
    left,
    right,
    title,
    {
      preview: true,
      preserveFocus: true,
      viewColumn: vscode.ViewColumn.Beside,
    }
  );

  return { left, right };
}

export async function closeNativeDiff(relPath: string): Promise<void> {
  const rel = relPath.replace(/\\/g, "/");
  const right = openProposed.get(rel);
  const leftVirt = openOriginals.get(rel);
  openProposed.delete(rel);
  openOriginals.delete(rel);
  // Note: pendingDiff may be cleared by Accept; Reject/close should clear too
  // Callers that Accept write first then close — Accept clears pending.
  // On plain close without accept, leave pending until reject/accept for CodeLens re-open.

  if (!right && !leftVirt) {
    return;
  }

  const toClose: vscode.Tab[] = [];
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input as
        | { modified?: vscode.Uri; original?: vscode.Uri }
        | undefined;
      if (!input) {
        continue;
      }
      const mod = input.modified?.toString();
      const orig = input.original?.toString();
      if (
        (right && (mod === right.toString() || orig === right.toString())) ||
        (leftVirt &&
          (mod === leftVirt.toString() || orig === leftVirt.toString()))
      ) {
        toClose.push(tab);
      }
    }
  }
  if (toClose.length) {
    try {
      await vscode.window.tabGroups.close(toClose);
    } catch {
      // ignore
    }
  }
  if (right) {
    provider?.delete(right);
  }
  if (leftVirt) {
    provider?.delete(leftVirt);
  }
}

export function languageIdFromPath(filePath: string): string | undefined {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".ts": "typescript",
    ".tsx": "typescriptreact",
    ".js": "javascript",
    ".jsx": "javascriptreact",
    ".json": "json",
    ".md": "markdown",
    ".css": "css",
    ".html": "html",
    ".py": "python",
    ".rs": "rust",
    ".go": "go",
    ".java": "java",
    ".cs": "csharp",
    ".cpp": "cpp",
    ".c": "c",
    ".rb": "ruby",
    ".php": "php",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".toml": "toml",
    ".sh": "shellscript",
    ".ps1": "powershell",
  };
  return map[ext];
}
