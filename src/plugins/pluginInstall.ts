/**
 * Install / uninstall plugins (local path or git URL).
 * Installs into ~/.grok/plugins/<name>/ by default.
 */

import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { grokUserHome } from "../config/paths";
import { loadPluginState, savePluginState } from "./pluginState";
import type { InstalledPluginRecord } from "./types";

export function userPluginsDir(): string {
  return path.join(grokUserHome(), "plugins");
}

export function pluginDataDir(name: string): string {
  return path.join(grokUserHome(), "plugin-data", sanitizeName(name));
}

function sanitizeName(name: string): string {
  return String(name || "plugin")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9.-]/g, "")
    .slice(0, 64) || "plugin";
}

function run(
  cmd: string,
  args: string[],
  cwd?: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: cwd || process.cwd(),
      windowsHide: true,
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      resolve({ code: 1, stdout, stderr: err.message });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function looksLikeGitUrl(src: string): boolean {
  return (
    /^https?:\/\//i.test(src) ||
    /^git@/i.test(src) ||
    src.endsWith(".git") ||
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(@[A-Za-z0-9_./-]+)?(#[A-Za-z0-9_./-]+)?$/.test(
      src
    )
  );
}

function parseGithubShorthand(src: string): {
  url: string;
  ref?: string;
  subdir?: string;
} | null {
  // user/repo@ref#subdir
  const m =
    /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:@([A-Za-z0-9_./-]+))?(?:#([A-Za-z0-9_./-]+))?$/.exec(
      src.trim()
    );
  if (!m) {
    return null;
  }
  return {
    url: `https://github.com/${m[1]}.git`,
    ref: m[2],
    subdir: m[3],
  };
}

function readPluginName(root: string, fallback: string): string {
  for (const rel of [
    "plugin.json",
    path.join(".grok-plugin", "plugin.json"),
    path.join(".claude-plugin", "plugin.json"),
  ]) {
    try {
      const p = path.join(root, rel);
      if (fs.existsSync(p)) {
        const j = JSON.parse(fs.readFileSync(p, "utf8")) as { name?: string };
        if (j.name) {
          return sanitizeName(j.name);
        }
      }
    } catch {
      /* ignore */
    }
  }
  return sanitizeName(fallback);
}

export interface InstallResult {
  ok: boolean;
  message: string;
  name?: string;
  installPath?: string;
}

/**
 * Install a plugin from local path or git source.
 * @param trust When true, mark trusted (hooks/MCP active).
 */
export async function installPlugin(
  source: string,
  opts?: { trust?: boolean; name?: string }
): Promise<InstallResult> {
  const src = String(source || "").trim();
  if (!src) {
    return { ok: false, message: "Source is required" };
  }

  const trust = opts?.trust !== false; // GrokCode default: trust on install from UI
  fs.mkdirSync(userPluginsDir(), { recursive: true });

  // Local path
  const localPath = src.replace(/^~(?=$|[\\/])/, os.homedir());
  if (
    !looksLikeGitUrl(src) ||
    fs.existsSync(localPath)
  ) {
    const abs = path.resolve(localPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
      if (!looksLikeGitUrl(src)) {
        return { ok: false, message: `Local path not found: ${abs}` };
      }
      // fall through to git
    } else {
      return installFromLocal(abs, { trust, name: opts?.name });
    }
  }

  // Git / GitHub
  let url = src;
  let ref: string | undefined;
  let subdir: string | undefined;
  const gh = parseGithubShorthand(src);
  if (gh) {
    url = gh.url;
    ref = gh.ref;
    subdir = gh.subdir;
  }

  const tmp = path.join(
    os.tmpdir(),
    `grokcode-plugin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const cloneArgs = ["clone", "--depth", "1"];
    if (ref) {
      cloneArgs.push("--branch", ref);
    }
    cloneArgs.push(url, tmp);
    const clone = await run("git", cloneArgs);
    if (clone.code !== 0) {
      return {
        ok: false,
        message: `git clone failed: ${(clone.stderr || clone.stdout).trim().slice(0, 400)}`,
      };
    }
    const root = subdir ? path.join(tmp, subdir) : tmp;
    if (!fs.existsSync(root)) {
      return { ok: false, message: `Subdir not found in repo: ${subdir}` };
    }
    const name = readPluginName(root, path.basename(url, ".git"));
    const dest = path.join(userPluginsDir(), name);
    if (fs.existsSync(dest)) {
      fs.rmSync(dest, { recursive: true, force: true });
    }
    copyDir(root, dest);
    const shaRes = await run("git", ["rev-parse", "HEAD"], tmp);
    const sha = shaRes.stdout.trim() || undefined;
    return finalizeInstall(name, dest, {
      source: "git",
      url,
      sha,
      trust,
    });
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function installFromLocal(
  abs: string,
  opts: { trust: boolean; name?: string }
): InstallResult {
  const name = readPluginName(abs, opts.name || path.basename(abs));
  const dest = path.join(userPluginsDir(), name);
  // If already under plugins dir, just register
  if (path.resolve(abs) === path.resolve(dest)) {
    return finalizeInstall(name, dest, { source: "local", trust: opts.trust });
  }
  if (fs.existsSync(dest)) {
    fs.rmSync(dest, { recursive: true, force: true });
  }
  copyDir(abs, dest);
  return finalizeInstall(name, dest, { source: "local", trust: opts.trust });
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === ".git") {
      continue;
    }
    const from = path.join(src, ent.name);
    const to = path.join(dest, ent.name);
    if (ent.isDirectory()) {
      copyDir(from, to);
    } else if (ent.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function finalizeInstall(
  name: string,
  installPath: string,
  opts: {
    source: InstalledPluginRecord["source"];
    url?: string;
    sha?: string;
    trust: boolean;
    marketplace?: string;
  }
): InstallResult {
  const state = loadPluginState();
  const rec: InstalledPluginRecord = {
    name,
    installPath,
    source: opts.source,
    url: opts.url,
    sha: opts.sha,
    marketplace: opts.marketplace,
    installedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.installed[name] = rec;
  // Remove from disabled, ensure enabled
  state.disabled = state.disabled.filter(
    (x) => x !== name && !x.endsWith("/" + name)
  );
  if (!state.enabled.includes(name)) {
    state.enabled.push(name);
  }
  if (opts.trust && !state.trusted.includes(name)) {
    state.trusted.push(name);
  }
  savePluginState(state);
  fs.mkdirSync(pluginDataDir(name), { recursive: true });
  return {
    ok: true,
    message: `Installed plugin "${name}" → ${installPath}`,
    name,
    installPath,
  };
}

export function uninstallPlugin(
  name: string,
  opts?: { keepData?: boolean }
): InstallResult {
  const n = sanitizeName(name);
  const state = loadPluginState();
  const rec = state.installed[n];
  const installPath =
    rec?.installPath || path.join(userPluginsDir(), n);

  if (fs.existsSync(installPath)) {
    // Only delete if under ~/.grok/plugins or installed-plugins
    const pluginsRoot = path.resolve(userPluginsDir());
    const installedRoot = path.resolve(
      path.join(grokUserHome(), "installed-plugins")
    );
    const abs = path.resolve(installPath);
    if (abs.startsWith(pluginsRoot) || abs.startsWith(installedRoot)) {
      fs.rmSync(abs, { recursive: true, force: true });
    }
  }

  delete state.installed[n];
  state.enabled = state.enabled.filter((x) => x !== n && !x.endsWith("/" + n));
  state.disabled = state.disabled.filter((x) => x !== n && !x.endsWith("/" + n));
  state.trusted = state.trusted.filter((x) => x !== n && !x.endsWith("/" + n));
  savePluginState(state);

  if (!opts?.keepData) {
    const data = pluginDataDir(n);
    if (fs.existsSync(data)) {
      fs.rmSync(data, { recursive: true, force: true });
    }
  }

  return { ok: true, message: `Uninstalled plugin "${n}"` };
}

export function setPluginEnabled(name: string, enabled: boolean): void {
  const n = sanitizeName(name);
  const state = loadPluginState();
  if (enabled) {
    state.disabled = state.disabled.filter(
      (x) => x !== n && !x.endsWith("/" + n)
    );
    if (!state.enabled.includes(n)) {
      state.enabled.push(n);
    }
  } else {
    state.enabled = state.enabled.filter(
      (x) => x !== n && !x.endsWith("/" + n)
    );
    if (!state.disabled.includes(n)) {
      state.disabled.push(n);
    }
  }
  savePluginState(state);
}

export function setPluginTrusted(name: string, trusted: boolean): void {
  const n = sanitizeName(name);
  const state = loadPluginState();
  if (trusted) {
    if (!state.trusted.includes(n)) {
      state.trusted.push(n);
    }
  } else {
    state.trusted = state.trusted.filter(
      (x) => x !== n && !x.endsWith("/" + n)
    );
  }
  savePluginState(state);
}

/**
 * Install a marketplace entry (git url + optional sha, or local path under marketplace cache).
 */
export async function installMarketplacePlugin(entry: {
  name: string;
  source: {
    source?: string;
    type?: string;
    url?: string;
    sha?: string;
    path?: string;
  };
  marketplaceRoot?: string;
  trust?: boolean;
}): Promise<InstallResult> {
  const src = entry.source || {};
  const type = String(src.source || src.type || "").toLowerCase();
  if (type === "local" || src.path) {
    let p = String(src.path || "");
    if (p.startsWith("./") && entry.marketplaceRoot) {
      p = path.join(entry.marketplaceRoot, p.slice(2));
    }
    p = p.replace(/^~(?=$|[\\/])/, os.homedir());
    return installPlugin(p, { trust: entry.trust !== false, name: entry.name });
  }
  const url = String(src.url || "");
  if (!url) {
    return { ok: false, message: "Marketplace entry has no source url/path" };
  }
  // Clone full and optionally checkout sha
  const tmp = path.join(
    os.tmpdir(),
    `grokcode-mkt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const clone = await run("git", ["clone", url, tmp]);
    if (clone.code !== 0) {
      return {
        ok: false,
        message: `git clone failed: ${(clone.stderr || clone.stdout).trim().slice(0, 400)}`,
      };
    }
    if (src.sha) {
      const co = await run("git", ["checkout", src.sha], tmp);
      if (co.code !== 0) {
        return {
          ok: false,
          message: `git checkout ${src.sha} failed: ${(co.stderr || "").trim().slice(0, 300)}`,
        };
      }
    }
    const name = readPluginName(tmp, entry.name);
    const dest = path.join(userPluginsDir(), name);
    if (fs.existsSync(dest)) {
      fs.rmSync(dest, { recursive: true, force: true });
    }
    copyDir(tmp, dest);
    return finalizeInstall(name, dest, {
      source: "marketplace",
      url,
      sha: src.sha,
      trust: entry.trust !== false,
    });
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
