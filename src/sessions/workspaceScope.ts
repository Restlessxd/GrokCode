import * as crypto from "crypto";
import * as vscode from "vscode";

/**
 * Stable id for the current VS Code workspace (folder or multi-root set).
 * Used to scope chat session history per project.
 */
export function workspaceScopeId(): string {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) {
    return "no-workspace";
  }
  const parts = [...folders]
    .map((f) => f.uri.toString())
    .sort((a, b) => a.localeCompare(b));
  return crypto
    .createHash("sha256")
    .update(parts.join("\0"))
    .digest("hex")
    .slice(0, 16);
}