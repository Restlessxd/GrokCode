import * as fs from "fs";
import * as path from "path";
import { ensureGrokcodeHome, grokcodeHome } from "../config/paths";
import type { PluginStateFile } from "./types";

export function pluginsStatePath(): string {
  return path.join(grokcodeHome(), "plugins-state.json");
}

function defaultState(): PluginStateFile {
  return {
    disabled: [],
    enabled: [],
    trusted: [],
    paths: [],
    installed: {},
  };
}

function normalize(raw: Partial<PluginStateFile>): PluginStateFile {
  const strArr = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim())
          .slice(0, 500)
      : [];
  const installed: PluginStateFile["installed"] = {};
  if (raw.installed && typeof raw.installed === "object") {
    for (const [k, rec] of Object.entries(raw.installed)) {
      if (!rec || typeof rec !== "object") {
        continue;
      }
      const name = String(rec.name || k).trim();
      const installPath = String(rec.installPath || "").trim();
      if (!name || !installPath) {
        continue;
      }
      installed[name] = {
        name,
        installPath,
        source:
          rec.source === "git" || rec.source === "marketplace"
            ? rec.source
            : "local",
        url: typeof rec.url === "string" ? rec.url : undefined,
        sha: typeof rec.sha === "string" ? rec.sha : undefined,
        marketplace:
          typeof rec.marketplace === "string" ? rec.marketplace : undefined,
        installedAt:
          typeof rec.installedAt === "string"
            ? rec.installedAt
            : new Date().toISOString(),
        updatedAt:
          typeof rec.updatedAt === "string" ? rec.updatedAt : undefined,
      };
    }
  }
  return {
    disabled: strArr(raw.disabled),
    enabled: strArr(raw.enabled),
    trusted: strArr(raw.trusted),
    paths: strArr(raw.paths),
    installed,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

export function loadPluginState(): PluginStateFile {
  try {
    const p = pluginsStatePath();
    if (!fs.existsSync(p)) {
      return defaultState();
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<PluginStateFile>;
    return normalize(raw);
  } catch {
    return defaultState();
  }
}

export function savePluginState(
  partial: Partial<PluginStateFile>
): PluginStateFile {
  ensureGrokcodeHome();
  const next = normalize({ ...loadPluginState(), ...partial });
  next.updatedAt = new Date().toISOString();
  fs.writeFileSync(pluginsStatePath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function ensurePluginStateFile(): PluginStateFile {
  ensureGrokcodeHome();
  const p = pluginsStatePath();
  if (!fs.existsSync(p)) {
    return savePluginState(defaultState());
  }
  return loadPluginState();
}

export function matchesPluginRef(
  refs: string[],
  plugin: { id: string; name: string }
): boolean {
  const id = plugin.id.toLowerCase();
  const name = plugin.name.toLowerCase();
  for (const r of refs) {
    const x = r.toLowerCase().trim();
    if (!x) {
      continue;
    }
    if (x === id || x === name) {
      return true;
    }
    // id ends with /name
    if (id.endsWith("/" + x)) {
      return true;
    }
  }
  return false;
}
