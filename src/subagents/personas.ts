/**
 * Personas — behavioral overlays for subagents.
 *
 * Locations:
 *   ~/.grok/personas/<name>.md
 *   <workspace>/.grok/personas/<name>.md
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { PersonaDef } from "./types";

function parsePersonaFile(
  filePath: string,
  source: PersonaDef["source"],
  fallbackName: string
): PersonaDef | undefined {
  try {
    if (!fs.existsSync(filePath)) {
      return undefined;
    }
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    let meta: Record<string, string> = {};
    let body = raw;
    if (raw.startsWith("---")) {
      const end = raw.indexOf("\n---", 3);
      if (end >= 0) {
        const yaml = raw.slice(3, end);
        body = raw.slice(end + 4).replace(/^\r?\n/, "");
        for (const line of yaml.split(/\r?\n/)) {
          const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
          if (m) {
            meta[(m[1] ?? "").toLowerCase()] = (m[2] ?? "")
              .replace(/^["']|["']$/g, "")
              .trim();
          }
        }
      }
    }
    const name = (meta.name || fallbackName)
      .toLowerCase()
      .replace(/[_\s]+/g, "-")
      .replace(/[^a-z0-9-]/g, "");
    const instructions = body.trim();
    if (!name || !instructions) {
      return undefined;
    }
    return {
      name,
      description:
        meta.description ||
        (instructions.split(/\n/)[0] ?? "").replace(/^#+\s*/, "").slice(0, 120),
      instructions,
      source,
      model: meta.model,
      reasoningEffort: meta.effort || meta.reasoning_effort,
    };
  } catch {
    return undefined;
  }
}

function scan(dir: string, source: PersonaDef["source"], map: Map<string, PersonaDef>) {
  if (!fs.existsSync(dir)) {
    return;
  }
  let ents: fs.Dirent[];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    if (!e.isFile()) {
      continue;
    }
    if (!/\.(md|toml)$/i.test(e.name)) {
      continue;
    }
    // Skip pure toml key=value without body — still try
    const base = e.name.replace(/\.(md|toml)$/i, "");
    const def = parsePersonaFile(path.join(dir, e.name), source, base);
    if (def) {
      map.set(def.name, def);
    }
  }
}

export function discoverPersonas(workspaceRoot?: string): PersonaDef[] {
  const map = new Map<string, PersonaDef>();
  // bundled-ish defaults as in-memory
  map.set("concise", {
    name: "concise",
    description: "Short answers, no filler",
    instructions:
      "Be concise. Prefer bullet points. No preamble or closing fluff.",
    source: "bundled",
  });
  map.set("researcher", {
    name: "researcher",
    description: "Thorough investigator; cite paths",
    instructions:
      "You are a thorough researcher. Always cite specific file paths and line ranges. List uncertainties explicitly.",
    source: "bundled",
  });
  map.set("reviewer", {
    name: "reviewer",
    description: "Code review focus: bugs, risks, tests",
    instructions:
      "You are a strict code reviewer. Focus on bugs, security, edge cases, and missing tests. Severity-order findings.",
    source: "bundled",
  });

  scan(path.join(os.homedir(), ".grok", "personas"), "user", map);
  scan(path.join(os.homedir(), ".grok", "grokcode", "personas"), "user", map);
  if (workspaceRoot) {
    scan(path.join(workspaceRoot, ".grok", "personas"), "project", map);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getPersona(
  name: string,
  workspaceRoot?: string
): PersonaDef | undefined {
  const n = (name || "").toLowerCase().trim();
  if (!n) {
    return undefined;
  }
  return discoverPersonas(workspaceRoot).find((p) => p.name === n);
}
