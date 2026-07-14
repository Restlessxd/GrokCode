import * as crypto from "crypto";
import * as http from "http";
import { URL } from "url";
import { httpFetch } from "../net/httpClient";

/**
 * xAI / Grok Build OIDC (public client, PKCE + device code).
 * Same client_id and endpoints as Grok CLI (`~/.grok/auth.json`).
 */
export const XAI_OIDC = {
  issuer: "https://auth.x.ai",
  clientId: "b1a00492-073a-47ea-816f-4c329264a828",
  authorizationEndpoint: "https://auth.x.ai/oauth2/authorize",
  tokenEndpoint: "https://auth.x.ai/oauth2/token",
  deviceAuthorizationEndpoint: "https://auth.x.ai/oauth2/device/code",
  userinfoEndpoint: "https://auth.x.ai/oauth2/userinfo",
  revocationEndpoint: "https://auth.x.ai/oauth2/revoke",
  /** Scopes match Grok Build / grok-cli JWT. */
  scopes: [
    "openid",
    "profile",
    "email",
    "offline_access",
    "grok-cli:access",
    "api:access",
    "conversations:read",
    "conversations:write",
  ].join(" "),
} as const;

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  id_token?: string;
  scope?: string;
}

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval?: number;
}

export interface UserInfo {
  sub?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  email_verified?: boolean;
  picture?: string;
}

export class OAuthError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

function base64Url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function generatePkce(): {
  verifier: string;
  challenge: string;
} {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(
    crypto.createHash("sha256").update(verifier).digest()
  );
  return { verifier, challenge };
}

export function generateState(): string {
  return base64Url(crypto.randomBytes(16));
}

async function postForm(
  url: string,
  params: Record<string, string>,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const body = new URLSearchParams(params).toString();
  const res = await httpFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body,
    signal,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new OAuthError(
      `OAuth non-JSON response (${res.status}): ${text.slice(0, 200)}`
    );
  }
  if (!res.ok) {
    const err =
      String(json.error_description || json.error || text || res.status) ||
      `HTTP ${res.status}`;
    throw new OAuthError(err, String(json.error || res.status));
  }
  return json;
}

export async function exchangeAuthorizationCode(opts: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
  signal?: AbortSignal;
}): Promise<TokenResponse> {
  const json = await postForm(
    XAI_OIDC.tokenEndpoint,
    {
      grant_type: "authorization_code",
      client_id: XAI_OIDC.clientId,
      code: opts.code,
      redirect_uri: opts.redirectUri,
      code_verifier: opts.codeVerifier,
    },
    opts.signal
  );
  return normalizeTokenResponse(json);
}

export async function refreshAccessToken(
  refreshToken: string,
  signal?: AbortSignal
): Promise<TokenResponse> {
  const json = await postForm(
    XAI_OIDC.tokenEndpoint,
    {
      grant_type: "refresh_token",
      client_id: XAI_OIDC.clientId,
      refresh_token: refreshToken,
    },
    signal
  );
  return normalizeTokenResponse(json);
}

export async function requestDeviceCode(
  signal?: AbortSignal
): Promise<DeviceCodeResponse> {
  const json = await postForm(
    XAI_OIDC.deviceAuthorizationEndpoint,
    {
      client_id: XAI_OIDC.clientId,
      scope: XAI_OIDC.scopes,
    },
    signal
  );
  const device_code = String(json.device_code || "");
  const user_code = String(json.user_code || "");
  const verification_uri = String(json.verification_uri || "");
  if (!device_code || !user_code || !verification_uri) {
    throw new OAuthError("Invalid device code response from xAI");
  }
  return {
    device_code,
    user_code,
    verification_uri,
    verification_uri_complete: json.verification_uri_complete
      ? String(json.verification_uri_complete)
      : undefined,
    expires_in: Number(json.expires_in) || 1800,
    interval: Number(json.interval) || 5,
  };
}

/**
 * Poll token endpoint until user approves device login or timeout.
 */
export async function pollDeviceToken(opts: {
  deviceCode: string;
  intervalSec?: number;
  expiresInSec?: number;
  signal?: AbortSignal;
  onTick?: (remainingSec: number) => void;
}): Promise<TokenResponse> {
  const interval = Math.max(3, opts.intervalSec ?? 5);
  const deadline = Date.now() + (opts.expiresInSec ?? 1800) * 1000;
  let wait = interval;

  while (Date.now() < deadline) {
    if (opts.signal?.aborted) {
      throw new OAuthError("Device login cancelled", "cancelled");
    }
    opts.onTick?.(Math.max(0, Math.floor((deadline - Date.now()) / 1000)));

    try {
      const json = await postForm(
        XAI_OIDC.tokenEndpoint,
        {
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          client_id: XAI_OIDC.clientId,
          device_code: opts.deviceCode,
        },
        opts.signal
      );
      return normalizeTokenResponse(json);
    } catch (err) {
      if (err instanceof OAuthError) {
        if (
          err.code === "authorization_pending" ||
          err.message.includes("authorization_pending")
        ) {
          // keep polling
        } else if (
          err.code === "slow_down" ||
          err.message.includes("slow_down")
        ) {
          wait += 5;
        } else if (
          err.code === "expired_token" ||
          err.message.includes("expired")
        ) {
          throw new OAuthError(
            "Device code expired — start sign-in again",
            "expired_token"
          );
        } else if (
          err.code === "access_denied" ||
          err.message.includes("access_denied")
        ) {
          throw new OAuthError("Sign-in was denied", "access_denied");
        } else if (err.code === "cancelled") {
          throw err;
        } else {
          // Some servers put error only in message
          const m = err.message.toLowerCase();
          if (m.includes("authorization_pending")) {
            // continue
          } else {
            throw err;
          }
        }
      } else {
        throw err;
      }
    }

    await sleep(wait * 1000, opts.signal);
  }
  throw new OAuthError("Device login timed out", "timeout");
}

export async function fetchUserInfo(
  accessToken: string,
  signal?: AbortSignal
): Promise<UserInfo | null> {
  try {
    const res = await httpFetch(XAI_OIDC.userinfoEndpoint, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      signal,
    });
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as UserInfo;
  } catch {
    return null;
  }
}

/**
 * Browser PKCE authorization-code flow with loopback redirect.
 *
 * xAI may show a “copy this code into Grok Build” page instead of
 * redirecting to 127.0.0.1 — in that case the user pastes the code via
 * `waitForPastedCode`. Exchanging the code is the “callback”: the page
 * then auto-detects successful completion.
 */
export async function runBrowserPkceLogin(opts: {
  openUrl: (url: string) => Thenable<boolean> | Promise<boolean> | boolean;
  signal?: AbortSignal;
  /** Max wait for callback (ms). Default 10 minutes. */
  timeoutMs?: number;
  /**
   * Optional: resolve with the one-time code shown on the xAI success page
   * (“Copy the code below into Grok Build…”).
   */
  waitForPastedCode?: (signal?: AbortSignal) => Promise<string | undefined>;
  onStatus?: (message: string) => void;
}): Promise<TokenResponse> {
  const { verifier, challenge } = generatePkce();
  const state = generateState();
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;

  const { port, waitForCode, close, injectCode } = await startLoopbackServer(
    state,
    opts.signal
  );
  // Port-agnostic registration style used by Grok CLI docs (RFC 8252)
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  const authUrl = new URL(XAI_OIDC.authorizationEndpoint);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", XAI_OIDC.clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", XAI_OIDC.scopes);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  try {
    opts.onStatus?.(
      "Open the browser, sign in, then wait — or paste the code if shown…"
    );
    const opened = await opts.openUrl(authUrl.toString());
    if (!opened) {
      console.log(`[GrokCode] Open this URL to sign in:\n${authUrl}`);
    }

    const pastePromise = (async () => {
      if (!opts.waitForPastedCode) {
        // Never resolves (loopback / timeout win)
        return new Promise<string>(() => {
          /* hang */
        });
      }
      const pasted = await opts.waitForPastedCode(opts.signal);
      if (!pasted?.trim()) {
        return new Promise<string>(() => {
          /* hang — user cancelled paste UI */
        });
      }
      // Accept raw code or full redirect URL containing ?code=
      return extractAuthCode(pasted.trim());
    })();

    const code = await Promise.race([
      waitForCode(),
      pastePromise,
      sleepReject(
        timeoutMs,
        new OAuthError("Browser sign-in timed out", "timeout"),
        opts.signal
      ),
    ]);

    opts.onStatus?.("Exchanging code for tokens…");
    // Unblock loopback waiter if paste won
    injectCode(code);

    return await exchangeAuthorizationCode({
      code,
      redirectUri,
      codeVerifier: verifier,
      signal: opts.signal,
    });
  } finally {
    close();
  }
}

/** Pull `code` from a pasted value or redirect URL. */
export function extractAuthCode(raw: string): string {
  const s = raw.trim();
  if (!s) {
    throw new OAuthError("Empty login code");
  }
  try {
    if (s.includes("code=")) {
      const u = s.includes("://")
        ? new URL(s)
        : new URL(s, "http://127.0.0.1/callback");
      const c = u.searchParams.get("code");
      if (c) {
        return c;
      }
    }
  } catch {
    // not a URL
  }
  // Strip quotes / whitespace / trailing junk
  return s.replace(/^["'\s]+|["'\s]+$/g, "");
}

function normalizeTokenResponse(json: Record<string, unknown>): TokenResponse {
  const access_token = String(json.access_token || "").trim();
  if (!access_token) {
    throw new OAuthError("Token response missing access_token");
  }
  return {
    access_token,
    refresh_token: json.refresh_token
      ? String(json.refresh_token)
      : undefined,
    expires_in:
      typeof json.expires_in === "number"
        ? json.expires_in
        : json.expires_in
          ? Number(json.expires_in)
          : undefined,
    token_type: json.token_type ? String(json.token_type) : undefined,
    id_token: json.id_token ? String(json.id_token) : undefined,
    scope: json.scope ? String(json.scope) : undefined,
  };
}

function startLoopbackServer(
  expectedState: string,
  signal?: AbortSignal
): Promise<{
  port: number;
  waitForCode: () => Promise<string>;
  /** Manually complete wait (e.g. user pasted code). */
  injectCode: (code: string) => void;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let codeResolve: ((code: string) => void) | undefined;
    let codeReject: ((err: Error) => void) | undefined;
    let done = false;
    const codePromise = new Promise<string>((res, rej) => {
      codeResolve = res;
      codeReject = rej;
    });

    const finishOk = (code: string) => {
      if (done) {
        return;
      }
      done = true;
      codeResolve?.(code);
    };
    const finishErr = (err: Error) => {
      if (done) {
        return;
      }
      done = true;
      codeReject?.(err);
    };

    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || "/", "http://127.0.0.1");
        if (u.pathname !== "/callback" && u.pathname !== "/") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const err = u.searchParams.get("error");
        if (err) {
          const desc =
            u.searchParams.get("error_description") || err;
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(htmlPage("Sign-in failed", desc));
          finishErr(new OAuthError(desc, err));
          return;
        }
        const code = u.searchParams.get("code");
        const state = u.searchParams.get("state");
        // Accept missing state match only if code present and state omitted (paste path)
        if (!code || (state && state !== expectedState)) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(htmlPage("Sign-in failed", "Invalid state or missing code"));
          finishErr(new OAuthError("Invalid OAuth callback"));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          htmlPage(
            "Signed in to GrokCode",
            "You can close this tab and return to VS Code."
          )
        );
        finishOk(code);
      } catch (e) {
        res.writeHead(500);
        res.end("Error");
        finishErr(e instanceof Error ? e : new Error(String(e)));
      }
    });

    const onAbort = () => {
      server.close();
      finishErr(new OAuthError("Sign-in cancelled", "cancelled"));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        reject(new OAuthError("Sign-in cancelled", "cancelled"));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new OAuthError("Failed to bind loopback server"));
        return;
      }
      if (!settled) {
        settled = true;
        resolve({
          port: addr.port,
          waitForCode: () => codePromise,
          injectCode: (code: string) => finishOk(code),
          close: () => {
            try {
              server.close();
            } catch {
              // ignore
            }
          },
        });
      }
    });

    server.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function htmlPage(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(
    title
  )}</title>
  <style>
    body{font-family:system-ui,sans-serif;background:#111;color:#eee;display:flex;
    align-items:center;justify-content:center;min-height:100vh;margin:0}
    .card{background:#1c1c1f;border:1px solid #333;border-radius:12px;padding:28px 32px;
    max-width:420px;text-align:center}
    h1{font-size:18px;margin:0 0 10px}p{color:#aaa;margin:0;line-height:1.45}
  </style></head><body><div class="card"><h1>${escapeHtml(
    title
  )}</h1><p>${escapeHtml(body)}</p></div></body></html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new OAuthError("cancelled", "cancelled"));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new OAuthError("cancelled", "cancelled"));
      },
      { once: true }
    );
  });
}

function sleepReject(
  ms: number,
  err: Error,
  signal?: AbortSignal
): Promise<never> {
  return new Promise((_, reject) => {
    if (signal?.aborted) {
      reject(new OAuthError("cancelled", "cancelled"));
      return;
    }
    const t = setTimeout(() => reject(err), ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new OAuthError("cancelled", "cancelled"));
      },
      { once: true }
    );
  });
}
