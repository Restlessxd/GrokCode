import * as vscode from "vscode";
import {
  clearAuthConfig,
  loadAuthConfig,
  saveAuthConfig,
} from "../config/authStore";
import { ensureGrokcodeHome } from "../config/paths";
import {
  clearOidcCredential,
  isExpired,
  readOidcCredential,
  writeOidcCredential,
  type GrokOidcCredential,
} from "./grokAuthStore";
import {
  fetchUserInfo,
  OAuthError,
  pollDeviceToken,
  refreshAccessToken,
  requestDeviceCode,
  runBrowserPkceLogin,
  type DeviceCodeResponse,
  type TokenResponse,
} from "./xaiOidc";

/** Legacy SecretStorage key (migrated once into ~/.grok/grokcode/auth.json). */
const LEGACY_TOKEN_KEY = "grokcode.authToken";

export type AuthMethod = "oauth" | "api_key" | "none";

/**
 * Token storage with Grok Build–compatible OAuth:
 * - Primary: ~/.grok/auth.json (shared with Grok CLI)
 * - Fallback: ~/.grok/grokcode/auth.json (pasted API key / legacy)
 * - Auto-refresh OIDC access tokens via refresh_token
 */
export class TokenStore {
  private refreshInFlight?: Promise<string | undefined>;

  constructor(private readonly secrets: vscode.SecretStorage) {}

  async getToken(): Promise<string | undefined> {
    // 1) OIDC session (Grok Build)
    const access = await this.getValidOidcAccessToken();
    if (access) {
      return access;
    }

    // 2) GrokCode local paste / API key
    const file = loadAuthConfig();
    if (file?.token) {
      return file.token;
    }

    // 3) One-time migrate from VS Code SecretStorage
    try {
      const legacy = await this.secrets.get(LEGACY_TOKEN_KEY);
      if (legacy?.trim()) {
        ensureGrokcodeHome();
        saveAuthConfig(legacy.trim());
        try {
          await this.secrets.delete(LEGACY_TOKEN_KEY);
        } catch {
          // keep legacy if delete fails
        }
        return legacy.trim();
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  async getAuthMethod(): Promise<AuthMethod> {
    const oidc = readOidcCredential();
    if (oidc?.key) {
      return "oauth";
    }
    if (loadAuthConfig()?.token) {
      return "api_key";
    }
    return "none";
  }

  /**
   * Force refresh OIDC token (e.g. after API 401).
   */
  async forceRefresh(): Promise<string | undefined> {
    const cred = readOidcCredential();
    if (!cred?.refresh_token) {
      return this.getToken();
    }
    return this.refreshOidc(cred, true);
  }

  async setToken(token: string): Promise<void> {
    const cleaned = token.trim();
    if (!cleaned) {
      throw new Error("Token is empty");
    }
    ensureGrokcodeHome();
    saveAuthConfig(cleaned);
    try {
      await this.secrets.delete(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
  }

  async clearToken(): Promise<void> {
    clearOidcCredential();
    clearAuthConfig();
    try {
      await this.secrets.delete(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
  }

  async isSignedIn(): Promise<boolean> {
    return Boolean(await this.getToken());
  }

  /**
   * Browser PKCE OAuth. Completes either via loopback redirect or by pasting
   * the one-time code from the xAI “copy into Grok Build” page.
   */
  async loginWithBrowser(
    signal?: AbortSignal,
    opts?: {
      waitForPastedCode?: (signal?: AbortSignal) => Promise<string | undefined>;
      onStatus?: (message: string) => void;
    }
  ): Promise<GrokOidcCredential> {
    const tokens = await runBrowserPkceLogin({
      openUrl: (url) => vscode.env.openExternal(vscode.Uri.parse(url)),
      signal,
      waitForPastedCode: opts?.waitForPastedCode,
      onStatus: opts?.onStatus,
    });
    return this.persistOidcTokens(tokens);
  }

  /**
   * Preferred GUI login: device-code OAuth (reliable in VS Code; same as
   * `grok login --device-code`). Browser opens verification URL; we poll until
   * approved — that is the “callback” the success page waits for.
   */
  async loginWithDeviceCodeFlow(
    opts?: {
      signal?: AbortSignal;
      openBrowser?: boolean;
      onDevice?: (device: DeviceCodeResponse) => void;
      onTick?: (remainingSec: number) => void;
    }
  ): Promise<GrokOidcCredential> {
    const device = await requestDeviceCode(opts?.signal);
    opts?.onDevice?.(device);
    if (opts?.openBrowser !== false) {
      const url =
        device.verification_uri_complete || device.verification_uri;
      void vscode.env.openExternal(vscode.Uri.parse(url));
    }
    const tokens = await pollDeviceToken({
      deviceCode: device.device_code,
      intervalSec: device.interval,
      expiresInSec: device.expires_in,
      signal: opts?.signal,
      onTick: opts?.onTick,
    });
    return this.persistOidcTokens(tokens);
  }

  /**
   * Device-code OAuth (same as `grok login --device-code`).
   * Returns device info immediately; call `completeDeviceLogin` after UI shows the code.
   */
  async beginDeviceLogin(signal?: AbortSignal): Promise<DeviceCodeResponse> {
    return requestDeviceCode(signal);
  }

  async completeDeviceLogin(
    device: DeviceCodeResponse,
    opts?: {
      signal?: AbortSignal;
      onTick?: (remainingSec: number) => void;
    }
  ): Promise<GrokOidcCredential> {
    const tokens = await pollDeviceToken({
      deviceCode: device.device_code,
      intervalSec: device.interval,
      expiresInSec: device.expires_in,
      signal: opts?.signal,
      onTick: opts?.onTick,
    });
    return this.persistOidcTokens(tokens);
  }

  private async getValidOidcAccessToken(): Promise<string | undefined> {
    const cred = readOidcCredential();
    if (!cred?.key) {
      return undefined;
    }
    if (!isExpired(cred, 300)) {
      return cred.key;
    }
    if (!cred.refresh_token) {
      return cred.key; // best-effort; API may 401
    }
    return this.refreshOidc(cred);
  }

  private async refreshOidc(
    cred: GrokOidcCredential,
    force = false
  ): Promise<string | undefined> {
    if (!force && this.refreshInFlight) {
      return this.refreshInFlight;
    }
    const run = (async () => {
      try {
        if (!cred.refresh_token) {
          return cred.key;
        }
        const tokens = await refreshAccessToken(cred.refresh_token);
        // Keep old refresh_token if server omits a new one
        if (!tokens.refresh_token) {
          tokens.refresh_token = cred.refresh_token;
        }
        const next = writeOidcCredential(tokens, null, cred);
        // Enrich profile in background
        void this.enrichProfile(next.key);
        return next.key;
      } catch (err) {
        if (err instanceof OAuthError) {
          const terminal =
            err.code === "invalid_grant" ||
            /invalid_grant|revoked|expired/i.test(err.message);
          if (terminal) {
            // Quarantine dead refresh — clear OIDC so UI re-prompts
            clearOidcCredential();
            return undefined;
          }
        }
        // Transient: return stale access token
        return cred.key;
      } finally {
        this.refreshInFlight = undefined;
      }
    })();
    this.refreshInFlight = run;
    return run;
  }

  private async persistOidcTokens(
    tokens: TokenResponse
  ): Promise<GrokOidcCredential> {
    const previous = readOidcCredential();
    let profile = null;
    try {
      profile = await fetchUserInfo(tokens.access_token);
    } catch {
      // ignore
    }
    const cred = writeOidcCredential(tokens, profile, previous);
    // Drop legacy paste token so OAuth is the single source of truth
    clearAuthConfig();
    try {
      await this.secrets.delete(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
    return cred;
  }

  private async enrichProfile(accessToken: string): Promise<void> {
    try {
      const profile = await fetchUserInfo(accessToken);
      const cred = readOidcCredential();
      if (!cred || !profile) {
        return;
      }
      writeOidcCredential(
        {
          access_token: cred.key,
          refresh_token: cred.refresh_token,
          expires_in: cred.expires_at
            ? Math.max(
                60,
                Math.floor((Date.parse(cred.expires_at) - Date.now()) / 1000)
              )
            : undefined,
        },
        profile,
        cred
      );
    } catch {
      // ignore
    }
  }
}
