import * as path from "path";
import * as vscode from "vscode";

/**
 * Resolve a user/model path into an absolute path that must live under a workspace folder.
 */
export function resolveWorkspacePath(input: string): {
  abs: string;
  rel: string;
  folder: vscode.WorkspaceFolder;
} {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new Error("No workspace folder open");
  }

  const raw = (input || ".").trim() || ".";
  // Prefer first folder; if absolute, pick containing folder
  if (path.isAbsolute(raw)) {
    const normalized = path.normalize(raw);
    for (const folder of folders) {
      const root = folder.uri.fsPath;
      if (isInside(root, normalized)) {
        return {
          abs: normalized,
          rel: path.relative(root, normalized) || ".",
          folder,
        };
      }
    }
    throw new Error(`Path is outside the workspace: ${raw}`);
  }

  // Relative: try each folder
  const folder = folders[0];
  if (!folder) {
    throw new Error(`Path is outside the workspace: ${raw}`);
  }
  const abs = path.normalize(path.join(folder.uri.fsPath, raw));
  if (!isInside(folder.uri.fsPath, abs)) {
    throw new Error(`Path escapes workspace: ${raw}`);
  }
  return {
    abs,
    rel: path.relative(folder.uri.fsPath, abs) || ".",
    folder,
  };
}

function isInside(root: string, target: string): boolean {
  const r = path.resolve(root);
  const t = path.resolve(target);
  if (process.platform === "win32") {
    const rl = r.toLowerCase();
    const tl = t.toLowerCase();
    return tl === rl || tl.startsWith(rl + path.sep);
  }
  return t === r || t.startsWith(r + path.sep);
}

export function truncate(text: string, max = 80_000): string {
  if (text.length <= max) {
    return text;
  }
  return (
    text.slice(0, max) +
    `\n\n…[truncated ${text.length - max} chars]`
  );
}
