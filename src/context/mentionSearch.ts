import * as path from "path";
import * as vscode from "vscode";

export type MentionKind = "file" | "folder" | "special";

export interface MentionSuggestion {
  id: string;
  kind: MentionKind;
  /** Display label (basename or special name). */
  label: string;
  /** Secondary line (relative path / description). */
  description: string;
  /** Text inserted after `@` (no leading @). */
  insert: string;
  /** Absolute fs path for file/folder. */
  path?: string;
  special?: "git" | "problems";
}

const SPECIALS: MentionSuggestion[] = [
  {
    id: "special:git",
    kind: "special",
    label: "git",
    description: "Workspace git status",
    insert: "git",
    special: "git",
  },
  {
    id: "special:problems",
    kind: "special",
    label: "problems",
    description: "VS Code diagnostics (errors & warnings)",
    insert: "problems",
    special: "problems",
  },
];

const IGNORE =
  "**/{node_modules,.git,out,dist,build,.next,coverage,.turbo,vendor}/**";

/**
 * Autocomplete for `@mentions`: specials + workspace files/folders.
 */
export async function searchMentions(
  query: string,
  limit = 14
): Promise<MentionSuggestion[]> {
  const q = (query || "").trim().replace(/^@/, "").toLowerCase();
  const out: MentionSuggestion[] = [];

  for (const s of SPECIALS) {
    if (
      !q ||
      s.label.includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.insert.includes(q)
    ) {
      out.push(s);
    }
  }

  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) {
    return out.slice(0, limit);
  }

  // Glob: match basename or path fragment
  const pattern = q
    ? `**/*${escapeGlob(q)}*`
    : "**/*.{ts,tsx,js,jsx,mjs,cjs,json,md,py,rs,go,java,cs,css,scss,html,vue,svelte,yml,yaml,toml,sql,sh,ps1,txt}";

  let uris: vscode.Uri[] = [];
  try {
    uris = await vscode.workspace.findFiles(pattern, IGNORE, 80);
  } catch {
    uris = [];
  }

  // If query empty, prefer open editors first
  if (!q) {
    const open: vscode.Uri[] = [];
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === "file" && !doc.isUntitled) {
        open.push(doc.uri);
      }
    }
    uris = [...open, ...uris];
  }

  const seen = new Set<string>();
  const folderSeen = new Set<string>();
  const fileItems: MentionSuggestion[] = [];
  const folderItems: MentionSuggestion[] = [];

  for (const uri of uris) {
    if (uri.scheme !== "file") {
      continue;
    }
    const abs = uri.fsPath;
    const key = abs.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const rel = vscode.workspace.asRelativePath(uri, false);
    if (!rel || rel.startsWith("..")) {
      continue;
    }
    if (q && !rel.toLowerCase().includes(q) && !path.basename(rel).toLowerCase().includes(q)) {
      continue;
    }

    fileItems.push({
      id: `file:${rel}`,
      kind: "file",
      label: path.basename(rel),
      description: rel,
      insert: quoteIfNeeded(rel),
      path: abs,
    });

    // Parent folders as suggestions
    let dir = path.dirname(rel);
    while (dir && dir !== "." && dir !== path.dirname(dir)) {
      const dKey = dir.toLowerCase();
      if (!folderSeen.has(dKey)) {
        folderSeen.add(dKey);
        if (!q || dir.toLowerCase().includes(q) || path.basename(dir).toLowerCase().includes(q)) {
          const root = folders[0]?.uri.fsPath;
          if (!root) {
            break;
          }
          const absDir = path.join(root, dir);
          folderItems.push({
            id: `folder:${dir}`,
            kind: "folder",
            label: path.basename(dir) + "/",
            description: dir + "/",
            insert: quoteIfNeeded(dir.replace(/\\/g, "/")),
            path: absDir,
          });
        }
      }
      dir = path.dirname(dir);
    }

    if (fileItems.length + folderItems.length >= limit * 3) {
      break;
    }
  }

  // Rank: exact basename match → startsWith → includes
  const rank = (item: MentionSuggestion): number => {
    if (!q) {
      return 0;
    }
    const base = item.label.toLowerCase().replace(/\/$/, "");
    const desc = item.description.toLowerCase();
    if (base === q) {
      return 0;
    }
    if (base.startsWith(q)) {
      return 1;
    }
    if (desc.startsWith(q) || desc.includes("/" + q)) {
      return 2;
    }
    return 3;
  };

  fileItems.sort((a, b) => rank(a) - rank(b) || a.description.localeCompare(b.description));
  folderItems.sort((a, b) => rank(a) - rank(b) || a.description.localeCompare(b.description));

  for (const f of folderItems) {
    if (out.length >= limit) {
      break;
    }
    out.push(f);
  }
  for (const f of fileItems) {
    if (out.length >= limit) {
      break;
    }
    // Avoid duplicate if folder list already filled
    if (out.some((x) => x.id === f.id)) {
      continue;
    }
    out.push(f);
  }

  return out.slice(0, limit);
}

/**
 * Parse `@mentions` from user text (files, folders, specials).
 * Supports `@path`, `@path/with-dashes`, and `@"path with spaces"`.
 */
export function parseMentionsFromText(text: string): Array<{
  raw: string;
  insert: string;
  special?: "git" | "problems";
}> {
  const found: Array<{
    raw: string;
    insert: string;
    special?: "git" | "problems";
  }> = [];
  const seen = new Set<string>();

  // @"quoted path" or @unquoted/path.ext
  const re =
    /(?:^|[\s([{])@(?:"([^"]+)"|'([^']+)'|([^\s@\]),;:!?]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const insert = (m[1] || m[2] || m[3] || "").trim();
    if (!insert) {
      continue;
    }
    const key = insert.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    if (key === "git") {
      found.push({ raw: m[0], insert: "git", special: "git" });
    } else if (key === "problems" || key === "diagnostics") {
      found.push({ raw: m[0], insert: "problems", special: "problems" });
    } else {
      found.push({ raw: m[0], insert });
    }
  }
  return found;
}

function escapeGlob(s: string): string {
  return s.replace(/[{}[\]*?]/g, "\\$&");
}

function quoteIfNeeded(rel: string): string {
  const normalized = rel.replace(/\\/g, "/");
  if (/\s/.test(normalized)) {
    return `"${normalized}"`;
  }
  return normalized;
}
