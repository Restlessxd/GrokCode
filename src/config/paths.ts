import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/** User Grok home: ~/.grok */
export function grokUserHome(): string {
  return path.join(os.homedir(), ".grok");
}

/** Global GrokCode config dir: ~/.grok/grokcode */
export function grokcodeHome(): string {
  return path.join(grokUserHome(), "grokcode");
}

/** Per-project global memory: ~/.grok/projects/<folderName>/ */
export function grokProjectMemoryDir(workspaceFolderName: string): string {
  const safe = path
    .basename(String(workspaceFolderName || "workspace").trim())
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .slice(0, 120) || "workspace";
  return path.join(grokUserHome(), "projects", safe);
}

export function proxyConfigPath(): string {
  return path.join(grokcodeHome(), "proxy.json");
}

export function authConfigPath(): string {
  return path.join(grokcodeHome(), "auth.json");
}

export function permissionsConfigPath(): string {
  return path.join(grokcodeHome(), "permissions.json");
}

/** MCP servers config: ~/.grok/grokcode/mcp.json */
export function mcpConfigPath(): string {
  return path.join(grokcodeHome(), "mcp.json");
}

function safeSessionId(sessionId: string): string {
  return String(sessionId || "unknown").replace(/[^\w.-]+/g, "_");
}

/** Per-session root: ~/.grok/grokcode/sessions/<id>/ */
export function sessionDir(sessionId: string): string {
  return path.join(grokcodeHome(), "sessions", safeSessionId(sessionId));
}

/** Per-session compaction archive: ~/.grok/grokcode/sessions/<id>/compaction/ */
export function sessionCompactionDir(sessionId: string): string {
  return path.join(sessionDir(sessionId), "compaction");
}

/** Vision attachments: ~/.grok/grokcode/sessions/<id>/media/ */
export function sessionMediaDir(sessionId: string): string {
  return path.join(sessionDir(sessionId), "media");
}

export function ensureGrokcodeHome(): string {
  const dir = grokcodeHome();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function ensureSessionMediaDir(sessionId: string): string {
  const dir = sessionMediaDir(sessionId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
