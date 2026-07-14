import * as fs from "fs";
import { ensureGrokcodeHome, proxyConfigPath } from "./paths";

export interface ProxyConfig {
  /** e.g. http://user:pass@host:port */
  url: string;
  /** When false, proxy is ignored even if url is set */
  enabled: boolean;
  updatedAt?: string;
}

const DEFAULT: ProxyConfig = {
  url: "",
  enabled: true,
};

export function loadProxyConfig(): ProxyConfig {
  try {
    const p = proxyConfigPath();
    if (!fs.existsSync(p)) {
      return { ...DEFAULT };
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<ProxyConfig> & {
      httpsProxy?: string;
      proxy?: string;
    };
    const url = String(raw.url || raw.httpsProxy || raw.proxy || "").trim();
    return {
      url,
      enabled: raw.enabled !== false,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT };
  }
}

export function saveProxyConfig(
  url: string,
  enabled: boolean = true
): ProxyConfig {
  ensureGrokcodeHome();
  const cfg: ProxyConfig = {
    url: url.trim(),
    enabled,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(proxyConfigPath(), JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

/** Resolved proxy URL if enabled and non-empty, else undefined. */
export function resolveProxyUrlFromFile(): string | undefined {
  const cfg = loadProxyConfig();
  if (!cfg.enabled || !cfg.url) {
    return undefined;
  }
  return cfg.url;
}

/** Ensure proxy.json exists (empty template if missing). */
export function ensureProxyConfigFile(): ProxyConfig {
  ensureGrokcodeHome();
  const p = proxyConfigPath();
  if (!fs.existsSync(p)) {
    return saveProxyConfig("", true);
  }
  return loadProxyConfig();
}
