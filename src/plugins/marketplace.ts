/**
 * Read Grok Build marketplace catalogs from ~/.grok/marketplace-cache
 * and config.toml [[marketplace.sources]].
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { grokUserHome } from "../config/paths";
import { loadPluginState } from "./pluginState";
import type { MarketplaceCatalog, MarketplacePluginEntry } from "./types";

function marketplaceCacheDir(): string {
  return path.join(grokUserHome(), "marketplace-cache");
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

function findMarketplaceJson(root: string): string | undefined {
  const candidates = [
    path.join(root, ".grok-plugin", "marketplace.json"),
    path.join(root, ".claude-plugin", "marketplace.json"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return undefined;
}

function parseEntry(
  raw: Record<string, unknown>,
  marketplaceName: string,
  marketplaceRoot: string
): MarketplacePluginEntry | undefined {
  const name = String(raw.name || "").trim();
  if (!name) {
    return undefined;
  }
  const source = (raw.source || {}) as MarketplacePluginEntry["source"];
  return {
    name,
    description: String(raw.description || "").trim(),
    category: typeof raw.category === "string" ? raw.category : undefined,
    homepage: typeof raw.homepage === "string" ? raw.homepage : undefined,
    keywords: Array.isArray(raw.keywords)
      ? raw.keywords.filter((k): k is string => typeof k === "string")
      : undefined,
    domains: Array.isArray(raw.domains)
      ? raw.domains.filter((k): k is string => typeof k === "string")
      : undefined,
    source,
    marketplaceName,
    marketplaceRoot,
  };
}

/**
 * Discover marketplace catalogs already cloned under marketplace-cache.
 */
export function listMarketplaceCatalogs(): MarketplaceCatalog[] {
  const root = marketplaceCacheDir();
  if (!fs.existsSync(root)) {
    return [];
  }
  const out: MarketplaceCatalog[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith(".")) {
      continue;
    }
    const dir = path.join(root, ent.name);
    const mj = findMarketplaceJson(dir);
    if (!mj) {
      continue;
    }
    const raw = readJson(mj) as {
      name?: string;
      description?: string;
      plugins?: Array<Record<string, unknown>>;
    } | null;
    if (!raw || !Array.isArray(raw.plugins)) {
      continue;
    }
    const name = String(raw.name || ent.name);
    const plugins: MarketplacePluginEntry[] = [];
    for (const p of raw.plugins) {
      const e = parseEntry(p, name, dir);
      if (e) {
        plugins.push(e);
      }
    }
    out.push({
      name,
      description: raw.description,
      root: dir,
      plugins,
    });
  }
  return out;
}

export function listMarketplacePlugins(): MarketplacePluginEntry[] {
  const installed = new Set(
    Object.keys(loadPluginState().installed).map((n) => n.toLowerCase())
  );
  // Also mark discovered names under ~/.grok/plugins
  try {
    const pd = path.join(grokUserHome(), "plugins");
    if (fs.existsSync(pd)) {
      for (const e of fs.readdirSync(pd, { withFileTypes: true })) {
        if (e.isDirectory()) {
          installed.add(e.name.toLowerCase());
        }
      }
    }
  } catch {
    /* ignore */
  }

  const seen = new Set<string>();
  const out: MarketplacePluginEntry[] = [];
  for (const cat of listMarketplaceCatalogs()) {
    for (const p of cat.plugins) {
      const key = p.name.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push({
        ...p,
        installed: installed.has(key),
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Best-effort refresh of the official marketplace via git pull in cache dirs.
 */
export async function refreshMarketplaceCaches(): Promise<{
  ok: boolean;
  message: string;
}> {
  const root = marketplaceCacheDir();
  if (!fs.existsSync(root)) {
    return {
      ok: false,
      message:
        "No marketplace cache yet. Run Grok Build once, or clone https://github.com/xai-org/plugin-marketplace.git into ~/.grok/marketplace-cache/",
    };
  }
  const { spawn } = await import("child_process");
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => path.join(root, e.name));
  let pulled = 0;
  let failed = 0;
  for (const dir of dirs) {
    if (!fs.existsSync(path.join(dir, ".git"))) {
      continue;
    }
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn("git", ["-C", dir, "pull", "--ff-only"], {
        windowsHide: true,
        shell: false,
      });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
    if (ok) {
      pulled += 1;
    } else {
      failed += 1;
    }
  }
  return {
    ok: pulled > 0 || failed === 0,
    message: `Marketplace refresh: ${pulled} updated, ${failed} failed`,
  };
}

export function expandHome(p: string): string {
  return p.replace(/^~(?=$|[\\/])/, os.homedir());
}
