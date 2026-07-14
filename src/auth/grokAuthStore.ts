import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { XAI_OIDC, type TokenResponse, type UserInfo } from "./xaiOidc";

/**
 * Grok Build–compatible credential file: ~/.grok/auth.json
 *
 * Shape:
 * {
 *   "https://auth.x.ai::b1a00492-…": {
 *     "key": "<access_token>",
 *     "auth_mode": "oidc",
 *     "refresh_token": "…",
 *     "expires_at": "…",
 *     "oidc_issuer": "https://auth.x.ai",
 *     "oidc_client_id": "…",
 *     …
 *   }
 * }
 */

export interface GrokOidcCredential {
  key: string;
  auth_mode: "oidc";
  create_time: string;
  user_id?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  profile_image_asset_id?: string;
  principal_type?: string;
  principal_id?: string;
  team_id?: string;
  coding_data_retention_opt_out?: boolean;
  refresh_token?: string;
  expires_at?: string;
  oidc_issuer: string;
  oidc_client_id: string;
}

type AuthFile = Record<string, GrokOidcCredential | Record<string, unknown>>;

export function grokHome(): string {
  return path.join(os.homedir(), ".grok");
}

export function grokAuthPath(): string {
  return path.join(grokHome(), "auth.json");
}

export function credentialKey(
  issuer = XAI_OIDC.issuer,
  clientId = XAI_OIDC.clientId
): string {
  return `${issuer}::${clientId}`;
}

export function loadGrokAuthFile(): AuthFile {
  try {
    const p = grokAuthPath();
    if (!fs.existsSync(p)) {
      return {};
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {};
    }
    return raw as AuthFile;
  } catch {
    return {};
  }
}

export function readOidcCredential(): GrokOidcCredential | null {
  const file = loadGrokAuthFile();
  const preferred = credentialKey();
  const direct = file[preferred];
  if (isOidcCred(direct)) {
    return direct;
  }
  // Any xAI OIDC entry
  for (const [k, v] of Object.entries(file)) {
    if (k.includes("auth.x.ai") && isOidcCred(v)) {
      return v;
    }
    if (isOidcCred(v) && (v as GrokOidcCredential).oidc_issuer?.includes("auth.x.ai")) {
      return v as GrokOidcCredential;
    }
  }
  return null;
}

export function writeOidcCredential(
  tokens: TokenResponse,
  profile?: UserInfo | null,
  previous?: GrokOidcCredential | null
): GrokOidcCredential {
  const now = new Date();
  const expiresAt =
    tokens.expires_in && tokens.expires_in > 0
      ? new Date(now.getTime() + tokens.expires_in * 1000).toISOString()
      : previous?.expires_at;

  const cred: GrokOidcCredential = {
    key: tokens.access_token,
    auth_mode: "oidc",
    create_time: previous?.create_time || now.toISOString(),
    refresh_token: tokens.refresh_token || previous?.refresh_token,
    expires_at: expiresAt,
    oidc_issuer: XAI_OIDC.issuer,
    oidc_client_id: XAI_OIDC.clientId,
    user_id: profile?.sub || previous?.user_id,
    email: profile?.email || previous?.email,
    first_name: profile?.given_name || previous?.first_name,
    last_name: profile?.family_name || previous?.last_name,
    principal_type: previous?.principal_type || "User",
    principal_id: profile?.sub || previous?.principal_id,
    team_id: previous?.team_id,
    coding_data_retention_opt_out:
      previous?.coding_data_retention_opt_out ?? false,
    profile_image_asset_id: previous?.profile_image_asset_id,
  };

  // Parse team_id / tier from JWT if present
  const claims = decodeJwtPayload(tokens.access_token);
  if (claims) {
    if (typeof claims.team_id === "string") {
      cred.team_id = claims.team_id;
    }
    if (typeof claims.principal_id === "string") {
      cred.principal_id = claims.principal_id;
    }
    if (typeof claims.sub === "string" && !cred.user_id) {
      cred.user_id = claims.sub;
      cred.principal_id = claims.sub;
    }
  }

  const dir = grokHome();
  fs.mkdirSync(dir, { recursive: true });
  const file = loadGrokAuthFile();
  file[credentialKey()] = cred;
  // Atomic-ish write
  const p = grokAuthPath();
  const tmp = p + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(file, null, 2), "utf8");
  fs.renameSync(tmp, p);
  return cred;
}

export function clearOidcCredential(): void {
  const p = grokAuthPath();
  if (!fs.existsSync(p)) {
    return;
  }
  try {
    const file = loadGrokAuthFile();
    const key = credentialKey();
    delete file[key];
    // Also drop other auth.x.ai entries we may have matched
    for (const k of Object.keys(file)) {
      if (k.includes("auth.x.ai")) {
        delete file[k];
      }
    }
    if (Object.keys(file).length === 0) {
      fs.unlinkSync(p);
    } else {
      fs.writeFileSync(p, JSON.stringify(file, null, 2), "utf8");
    }
  } catch {
    // ignore
  }
}

export function isExpired(
  cred: GrokOidcCredential,
  skewSec = 300
): boolean {
  if (!cred.expires_at) {
    // Fall back to JWT exp
    const claims = decodeJwtPayload(cred.key);
    if (claims?.exp && typeof claims.exp === "number") {
      return Date.now() / 1000 >= claims.exp - skewSec;
    }
    return false;
  }
  const exp = Date.parse(cred.expires_at);
  if (!Number.isFinite(exp)) {
    return false;
  }
  return Date.now() >= exp - skewSec * 1000;
}

function isOidcCred(v: unknown): v is GrokOidcCredential {
  if (!v || typeof v !== "object") {
    return false;
  }
  const o = v as GrokOidcCredential;
  return (
    typeof o.key === "string" &&
    o.key.length > 10 &&
    (o.auth_mode === "oidc" ||
      typeof o.refresh_token === "string" ||
      typeof o.oidc_client_id === "string")
  );
}

export function decodeJwtPayload(
  token: string
): Record<string, unknown> | null {
  const parts = token.split(".");
  const payload = parts[1];
  if (!payload) {
    return null;
  }
  try {
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    return JSON.parse(
      Buffer.from(b64 + pad, "base64").toString("utf8")
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}
