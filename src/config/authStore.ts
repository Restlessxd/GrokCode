import * as fs from "fs";
import { authConfigPath, ensureGrokcodeHome } from "./paths";

export interface AuthConfig {
  token: string;
  updatedAt?: string;
}

export function loadAuthConfig(): AuthConfig | null {
  try {
    const p = authConfigPath();
    if (!fs.existsSync(p)) {
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<AuthConfig> & {
      access_token?: string;
      key?: string;
    };
    const token = String(raw.token || raw.access_token || raw.key || "").trim();
    if (!token) {
      return null;
    }
    return {
      token,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function saveAuthConfig(token: string): AuthConfig {
  ensureGrokcodeHome();
  const cleaned = token.trim();
  if (!cleaned) {
    throw new Error("Token is empty");
  }
  const cfg: AuthConfig = {
    token: cleaned,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(authConfigPath(), JSON.stringify(cfg, null, 2), "utf8");
  return cfg;
}

export function clearAuthConfig(): void {
  try {
    const p = authConfigPath();
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  } catch {
    // ignore
  }
}
