import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { resolveWorkspacePath } from "../tools/pathSafety";

export interface ApplyCodeRequest {
  content: string;
  /** Workspace-relative or absolute path */
  path?: string;
  mode: "apply" | "insert" | "create";
}

export interface ApplyCodeResult {
  ok: boolean;
  message: string;
  path?: string;
}

export interface OpenPathRequest {
  path: string;
  line?: number;
  column?: number;
}

/**
 * Insert code at the active editor cursor (or replace selection).
 */
export async function insertAtCursor(content: string): Promise<ApplyCodeResult> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return { ok: false, message: "No active editor" };
  }
  const ok = await editor.edit((b) => {
    if (!editor.selection.isEmpty) {
      b.replace(editor.selection, content);
    } else {
      b.insert(editor.selection.active, content);
    }
  });
  if (!ok) {
    return { ok: false, message: "Edit failed" };
  }
  return {
    ok: true,
    message: "Inserted at cursor",
    path: vscode.workspace.asRelativePath(editor.document.uri),
  };
}

/**
 * Write content to a workspace file (create or overwrite).
 */
export async function writeWorkspaceFile(
  filePath: string,
  content: string
): Promise<ApplyCodeResult> {
  try {
    const { abs, rel } = resolveWorkspacePath(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    const uri = vscode.Uri.file(abs);
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });
    return { ok: true, message: `Wrote ${rel}`, path: rel };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * Apply code to a path. If path missing, prompt for save location.
 */
export async function applyCode(
  req: ApplyCodeRequest
): Promise<ApplyCodeResult> {
  const content = req.content ?? "";
  if (req.mode === "insert") {
    return insertAtCursor(content);
  }

  let target = (req.path || "").trim();
  if (!target) {
    const uri = await vscode.window.showSaveDialog({
      saveLabel: "Create file",
      title: "Save code as…",
    });
    if (!uri) {
      return { ok: false, message: "Cancelled" };
    }
    // Ensure under workspace if possible
    try {
      const rel = vscode.workspace.asRelativePath(uri, false);
      if (rel && rel !== uri.fsPath) {
        target = rel;
      } else {
        // absolute outside? still write via fs after resolve check
        target = uri.fsPath;
      }
    } catch {
      target = uri.fsPath;
    }
  }

  return writeWorkspaceFile(target, content);
}

/**
 * Read existing file content for diff preview (empty if new).
 */
export function readForDiff(filePath: string): {
  exists: boolean;
  content: string;
  rel: string;
  abs?: string;
} {
  try {
    const { abs, rel } = resolveWorkspacePath(filePath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return { exists: false, content: "", rel, abs };
    }
    return {
      exists: true,
      content: fs.readFileSync(abs, "utf8"),
      rel,
      abs,
    };
  } catch {
    return { exists: false, content: "", rel: filePath };
  }
}

/**
 * Open a workspace path at optional 1-based line/column.
 */
export async function openWorkspacePath(
  req: OpenPathRequest
): Promise<ApplyCodeResult> {
  try {
    const raw = (req.path || "").trim();
    if (!raw) {
      return { ok: false, message: "Empty path" };
    }
    const { abs, rel } = resolveWorkspacePath(raw);
    if (!fs.existsSync(abs)) {
      return { ok: false, message: `Not found: ${rel}` };
    }
    const uri = vscode.Uri.file(abs);
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc, {
      preview: true,
      preserveFocus: false,
    });
    if (req.line && req.line > 0) {
      const line = Math.min(req.line, doc.lineCount) - 1;
      const col = Math.max(0, (req.column ?? 1) - 1);
      const pos = new vscode.Position(
        line,
        Math.min(col, doc.lineAt(line).text.length)
      );
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(
        new vscode.Range(pos, pos),
        vscode.TextEditorRevealType.InCenterIfOutsideViewport
      );
    }
    return { ok: true, message: `Opened ${rel}`, path: rel };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * Very small unified-diff style preview for the webview.
 */
export function simpleUnifiedDiff(
  oldText: string,
  newText: string,
  maxLines = 80
): string {
  const a = oldText.replace(/\r\n/g, "\n").split("\n");
  const b = newText.replace(/\r\n/g, "\n").split("\n");
  // LCS is heavy; use line-map heuristic for short files
  const out: string[] = [];
  const maxA = a.length;
  const maxB = b.length;
  let i = 0;
  let j = 0;
  while ((i < maxA || j < maxB) && out.length < maxLines) {
    if (i < maxA && j < maxB && a[i] === b[j]) {
      out.push("  " + a[i]);
      i += 1;
      j += 1;
      continue;
    }
    // look ahead for resync
    let found = false;
    for (let d = 1; d <= 8 && !found; d++) {
      if (i + d < maxA && j < maxB && a[i + d] === b[j]) {
        for (let k = 0; k < d && out.length < maxLines; k++) {
          out.push("- " + a[i + k]);
        }
        i += d;
        found = true;
        break;
      }
      if (j + d < maxB && i < maxA && a[i] === b[j + d]) {
        for (let k = 0; k < d && out.length < maxLines; k++) {
          out.push("+ " + b[j + k]);
        }
        j += d;
        found = true;
        break;
      }
    }
    if (found) {
      continue;
    }
    if (i < maxA && j < maxB) {
      out.push("- " + a[i]);
      out.push("+ " + b[j]);
      i += 1;
      j += 1;
    } else if (i < maxA) {
      out.push("- " + a[i]);
      i += 1;
    } else {
      out.push("+ " + b[j]);
      j += 1;
    }
  }
  if (i < maxA || j < maxB) {
    out.push("…");
  }
  return out.join("\n");
}
