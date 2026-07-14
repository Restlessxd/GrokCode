import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { httpFetch } from "../net/httpClient";

export interface UsageBar {
  id: string;
  label: string;
  /** 0–100 used percentage */
  percent: number;
  usedLabel: string;
  remainingLabel: string;
  /** Human reset text, e.g. "in 12m" or "rolling window" */
  resetLabel: string;
}

export interface ProfileInfo {
  name: string;
  handle: string;
  plan: string;
  initials: string;
  avatarUrl?: string;
  limits: Array<{ label: string; value: string }>;
  usage: UsageBar[];
  source: "live" | "jwt" | "api" | "fallback";
  userId?: string;
  teamId?: string;
  email?: string;
}

interface UserInfo {
  sub?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  email?: string;
  email_verified?: boolean;
}

interface MeResponse {
  user_id?: string;
  team_id?: string;
  zdr_status?: string;
  team_blocked?: boolean;
  oauth?: { client_id?: string };
}

interface JwtClaims {
  sub?: string;
  tier?: number | string;
  team_id?: string;
  principal_id?: string;
  scope?: string;
  exp?: number;
}

interface CreditsUsageSnapshot {
  /** 0–100 used percentage of weekly SuperGrok pool (same as grok.com/?_s=usage) */
  usedPercent?: number;
  /** Absolute reset instant */
  resetsAt?: Date;
}

const CREDITS_CONFIG_URL =
  "https://grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig";

/** Empty protobuf message framed as gRPC-web (flags=0, length=0). */
const EMPTY_GRPC_WEB_FRAME = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00]);

function maskToken(token: string): string {
  const t = token.trim();
  if (t.length <= 12) {
    return "••••••••";
  }
  return `${t.slice(0, 6)}…${t.slice(-4)}`;
}

function initialsFrom(name: string): string {
  const parts = name
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return "G";
  }
  const first = parts[0] ?? "";
  if (parts.length === 1) {
    return first.slice(0, 2).toUpperCase();
  }
  const second = parts[1] ?? "";
  return ((first[0] ?? "") + (second[0] ?? "")).toUpperCase() || "G";
}

function decodeJwt(token: string): JwtClaims | null {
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
    ) as JwtClaims;
  } catch {
    return null;
  }
}

/**
 * Official consumer plan names (x.ai/pricing):
 * Free · SuperGrok Lite · SuperGrok · SuperGrok Heavy
 */
function planFromSubscriptionTier(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const t = raw.toUpperCase().replace(/^SUBSCRIPTION_TIER_/, "");
  // Explicit enums from grok.com/rest/subscriptions
  const map: Record<string, string> = {
    FREE: "Free",
    SUPER_GROK_LITE: "SuperGrok Lite",
    SUPERGROK_LITE: "SuperGrok Lite",
    SUPER_GROK: "SuperGrok",
    SUPERGROK: "SuperGrok",
    // Internal name for Heavy ($300) — confirmed on live accounts
    SUPER_GROK_PRO: "SuperGrok Heavy",
    SUPERGROK_PRO: "SuperGrok Heavy",
    SUPER_GROK_HEAVY: "SuperGrok Heavy",
    SUPERGROK_HEAVY: "SuperGrok Heavy",
    HEAVY: "SuperGrok Heavy",
    BUSINESS: "Business",
    ENTERPRISE: "Enterprise",
  };
  if (map[t]) {
    return map[t];
  }
  // Fuzzy fallback
  if (t.includes("LITE")) {
    return "SuperGrok Lite";
  }
  if (t.includes("HEAVY") || t.includes("PRO")) {
    return "SuperGrok Heavy";
  }
  if (t.includes("SUPER") && t.includes("GROK")) {
    return "SuperGrok";
  }
  if (t.includes("BUSINESS")) {
    return "Business";
  }
  if (t.includes("ENTERPRISE")) {
    return "Enterprise";
  }
  if (t === "FREE" || t.includes("FREE")) {
    return "Free";
  }
  return undefined;
}

/** JWT numeric tier is a coarse fallback only. */
function planFromJwtTier(tier: number | string | undefined): string {
  if (tier === undefined || tier === null || tier === "") {
    return "Unknown";
  }
  const n = typeof tier === "number" ? tier : Number(tier);
  // Best-effort; prefer grok.com/rest/subscriptions when available
  const known: Record<number, string> = {
    0: "Free",
    1: "Free",
    2: "SuperGrok Lite",
    3: "SuperGrok Lite",
    4: "SuperGrok",
    5: "SuperGrok Heavy",
    6: "SuperGrok Heavy",
  };
  if (!Number.isNaN(n) && known[n]) {
    return known[n];
  }
  return `Tier ${tier}`;
}

interface SubscriptionsResponse {
  subscriptions?: Array<{
    tier?: string;
    status?: string;
  }>;
}

async function fetchSubscriptionPlan(
  token: string
): Promise<string | undefined> {
  try {
    const res = await httpFetch("https://grok.com/rest/subscriptions", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      return undefined;
    }
    const data = (await res.json()) as SubscriptionsResponse;
    const active =
      data.subscriptions?.find((s) =>
        (s.status || "").toUpperCase().includes("ACTIVE")
      ) || data.subscriptions?.[0];
    return planFromSubscriptionTier(active?.tier);
  } catch {
    return undefined;
  }
}

function resolvePictureUrl(picture: string | undefined): string | undefined {
  if (!picture) {
    return undefined;
  }
  if (/^https?:\/\//i.test(picture)) {
    return picture;
  }
  return `https://assets.x.ai/${picture.replace(/^\/+/, "")}`;
}

async function fetchJson<T>(url: string, token: string): Promise<T | null> {
  try {
    const res = await httpFetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchAvatarDataUrl(
  pictureUrl: string,
  token: string
): Promise<string | undefined> {
  try {
    const res = await httpFetch(pictureUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "image/*",
      },
    });
    if (!res.ok) {
      return undefined;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const ct = res.headers.get("content-type") || "image/webp";
    return `data:${ct};base64,${buf.toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Format absolute reset like grok.com: "19 июля 2026 г. в 01:09" (locale-aware). */
function formatResetDate(date: Date | undefined): string {
  if (!date || !Number.isFinite(date.getTime())) {
    return "—";
  }
  try {
    // Prefer Russian-style absolute datetime when system locale supports it;
    // falls back to a clear numeric form.
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || "ru-RU";
    const dayMonthYear = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
    const time = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
    // Match grok.com Russian phrasing when locale is Russian
    if (locale.toLowerCase().startsWith("ru")) {
      // e.g. "19 июля 2026 г." + " в " + "01:09"
      const withYearSuffix = /г\.?\s*$/.test(dayMonthYear.trim())
        ? dayMonthYear.trim()
        : `${dayMonthYear.trim()} г.`;
      return `${withYearSuffix} в ${time}`;
    }
    return `${dayMonthYear}, ${time}`;
  } catch {
    return date.toISOString();
  }
}

function clampPercent(n: number): number {
  if (!Number.isFinite(n)) {
    return 0;
  }
  // Keep one decimal like the site when needed (e.g. 2.4), drop .0
  const rounded = Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
  return rounded;
}

function formatUsedLabel(percent: number): string {
  const p =
    Number.isInteger(percent) || Math.abs(percent - Math.round(percent)) < 0.05
      ? String(Math.round(percent))
      : percent.toFixed(1);
  return `${p}% used`;
}

interface ProtoFixed32 {
  path: number[];
  value: number;
  order: number;
}

interface ProtoVarint {
  path: number[];
  value: number;
}

interface ProtoScan {
  fixed32: ProtoFixed32[];
  varints: ProtoVarint[];
}

function readVarint(
  buf: Uint8Array,
  offset: { i: number }
): number | undefined {
  let value = 0;
  let shift = 0;
  while (offset.i < buf.length && shift < 53) {
    const byte = buf[offset.i++];
    if (byte === undefined) {
      return undefined;
    }
    value += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) {
      return value;
    }
    shift += 7;
  }
  return undefined;
}

function scanProtobuf(
  data: Uint8Array,
  depth: number,
  path: number[],
  orderStart: number
): { scan: ProtoScan; order: number } {
  const scan: ProtoScan = { fixed32: [], varints: [] };
  const offset = { i: 0 };
  let order = orderStart;

  while (offset.i < data.length) {
    const fieldStart = offset.i;
    const key = readVarint(data, offset);
    if (key === undefined || key === 0) {
      offset.i = fieldStart + 1;
      continue;
    }
    const fieldNumber = Math.floor(key / 8);
    const wireType = key % 8;
    const fieldPath = path.concat(fieldNumber);

    if (wireType === 0) {
      const value = readVarint(data, offset);
      if (value === undefined) {
        offset.i = fieldStart + 1;
        continue;
      }
      scan.varints.push({ path: fieldPath, value });
    } else if (wireType === 1) {
      if (offset.i + 8 > data.length) {
        break;
      }
      offset.i += 8;
    } else if (wireType === 2) {
      const length = readVarint(data, offset);
      if (
        length === undefined ||
        length < 0 ||
        offset.i + length > data.length
      ) {
        offset.i = fieldStart + 1;
        continue;
      }
      const start = offset.i;
      const end = offset.i + length;
      if (depth < 4) {
        const nested = scanProtobuf(
          data.subarray(start, end),
          depth + 1,
          fieldPath,
          order
        );
        scan.fixed32.push(...nested.scan.fixed32);
        scan.varints.push(...nested.scan.varints);
        order = nested.order;
      }
      offset.i = end;
    } else if (wireType === 5) {
      if (offset.i + 4 > data.length) {
        break;
      }
      const b0 = data[offset.i] ?? 0;
      const b1 = data[offset.i + 1] ?? 0;
      const b2 = data[offset.i + 2] ?? 0;
      const b3 = data[offset.i + 3] ?? 0;
      const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
      // Interpret as IEEE-754 float32
      const view = new DataView(new ArrayBuffer(4));
      view.setUint32(0, bits >>> 0, true);
      const value = view.getFloat32(0, true);
      scan.fixed32.push({ path: fieldPath, value, order });
      order += 1;
      offset.i += 4;
    } else {
      offset.i = fieldStart + 1;
    }
  }

  return { scan, order };
}

function looksLikeProtobuf(data: Uint8Array): boolean {
  if (data.length === 0) {
    return false;
  }
  const first = data[0];
  if (first === undefined) {
    return false;
  }
  const fieldNumber = first >> 3;
  const wireType = first & 0x07;
  return (
    fieldNumber > 0 &&
    (wireType === 0 || wireType === 1 || wireType === 2 || wireType === 5)
  );
}

function grpcWebDataFrames(data: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  let index = 0;
  while (index < data.length) {
    if (index + 5 > data.length) {
      return [];
    }
    const flags = data[index] ?? 0;
    const length =
      ((data[index + 1] ?? 0) << 24) |
      ((data[index + 2] ?? 0) << 16) |
      ((data[index + 3] ?? 0) << 8) |
      (data[index + 4] ?? 0);
    const start = index + 5;
    const end = start + length;
    if (length < 0 || end > data.length) {
      return [];
    }
    // Data frames have high bit clear; trailers have 0x80 set
    if ((flags & 0x80) === 0) {
      frames.push(data.subarray(start, end));
    }
    index = end;
  }
  return frames;
}

function grpcWebTrailerFields(data: Uint8Array): Record<string, string> {
  const fields: Record<string, string> = {};
  let index = 0;
  while (index + 5 <= data.length) {
    const flags = data[index] ?? 0;
    const length =
      ((data[index + 1] ?? 0) << 24) |
      ((data[index + 2] ?? 0) << 16) |
      ((data[index + 3] ?? 0) << 8) |
      (data[index + 4] ?? 0);
    const start = index + 5;
    const end = start + length;
    if (length < 0 || end > data.length) {
      break;
    }
    if ((flags & 0x80) !== 0) {
      const text = Buffer.from(data.subarray(start, end)).toString("utf8");
      for (const line of text.split(/\r?\n/)) {
        if (!line) {
          continue;
        }
        const sep = line.indexOf(":");
        if (sep < 0) {
          continue;
        }
        const key = line.slice(0, sep).trim().toLowerCase();
        let value = line.slice(sep + 1).trim();
        try {
          value = decodeURIComponent(value);
        } catch {
          // keep raw
        }
        fields[key] = value;
      }
    }
    index = end;
  }
  return fields;
}

function pathEquals(a: number[], b: number[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function pathStartsWith(path: number[], prefix: number[]): boolean {
  if (path.length < prefix.length) {
    return false;
  }
  for (let i = 0; i < prefix.length; i++) {
    if (path[i] !== prefix[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Parse GetGrokCreditsConfig gRPC-web body → weekly usage % + reset time.
 * Mirrors CodexBar's GrokWebBillingFetcher protobuf scan.
 */
function parseGrokCreditsConfig(
  data: Uint8Array,
  now: Date = new Date()
): CreditsUsageSnapshot | null {
  let payloads = grpcWebDataFrames(data);
  if (payloads.length === 0 && looksLikeProtobuf(data)) {
    payloads = [data];
  }
  if (payloads.length === 0) {
    return null;
  }

  const trailers = grpcWebTrailerFields(data);
  if (trailers["grpc-status"] && trailers["grpc-status"] !== "0") {
    return null;
  }

  const scan: ProtoScan = { fixed32: [], varints: [] };
  let order = 0;
  for (const payload of payloads) {
    const nested = scanProtobuf(payload, 0, [], order);
    scan.fixed32.push(...nested.scan.fixed32);
    scan.varints.push(...nested.scan.varints);
    order = nested.order;
  }

  // credit_usage_percent is fixed32; prefer shallowest field whose last tag is 1
  const percentCandidates = scan.fixed32.filter(
    (f) =>
      f.path[f.path.length - 1] === 1 &&
      Number.isFinite(f.value) &&
      f.value >= 0 &&
      f.value <= 100
  );
  percentCandidates.sort((a, b) =>
    a.path.length === b.path.length ? a.order - b.order : a.path.length - b.path.length
  );

  // Fallback: any fixed32 in 0–100 (shallowest first) — covers alternate layouts
  let usedPercent: number | undefined = percentCandidates[0]?.value;
  if (usedPercent === undefined) {
    const anyPct = [...scan.fixed32]
      .filter(
        (f) => Number.isFinite(f.value) && f.value >= 0 && f.value <= 100
      )
      .sort((a, b) =>
        a.path.length === b.path.length
          ? a.order - b.order
          : a.path.length - b.path.length
      );
    usedPercent = anyPct[0]?.value;
  }

  const nowMs = now.getTime();
  const resetCandidates = scan.varints
    .map((f) => {
      const raw = f.value;
      // Unix seconds roughly 2023–2036
      if (raw < 1_700_000_000 || raw > 2_100_000_000) {
        return null;
      }
      const date = new Date(raw * 1000);
      if (date.getTime() <= nowMs) {
        return null;
      }
      return { path: f.path, date };
    })
    .filter((x): x is { path: number[]; date: Date } => x !== null);

  // Prefer current period end path [1, 5, 1] (CodexBar convention)
  let resetsAt =
    resetCandidates.find((c) => pathEquals(c.path, [1, 5, 1]))?.date ??
    resetCandidates.map((c) => c.date).sort((a, b) => a.getTime() - b.getTime())[0];

  const hasUsagePeriod = scan.varints.some(
    (f) =>
      pathStartsWith(f.path, [1, 6]) ||
      (pathEquals(f.path, [1, 8, 1]) && (f.value === 1 || f.value === 2))
  );

  // Omitted proto3 percent with a valid period = 0% used
  if (
    usedPercent === undefined &&
    scan.fixed32.length === 0 &&
    resetsAt &&
    hasUsagePeriod
  ) {
    usedPercent = 0;
  }

  if (usedPercent === undefined && !resetsAt) {
    return null;
  }

  return {
    usedPercent:
      usedPercent === undefined ? undefined : clampPercent(usedPercent),
    resetsAt,
  };
}

/**
 * Weekly SuperGrok usage from grok.com (same source as Settings → Usage).
 * Uses OAuth Bearer — not API x-ratelimit headers (those are RPM/TPM only).
 * Goes through global proxy (~/.grok/grokcode/proxy.json).
 */
async function fetchCreditsUsage(
  token: string
): Promise<CreditsUsageSnapshot | null> {
  try {
    const res = await httpFetch(CREDITS_CONFIG_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "https://grok.com",
        Referer: "https://grok.com/?_s=usage",
        Accept: "*/*",
        "Content-Type": "application/grpc-web+proto",
        "x-grpc-web": "1",
        "x-user-agent": "connect-es/2.1.1",
        "User-Agent": "GrokCode",
      },
      body: EMPTY_GRPC_WEB_FRAME,
    });

    if (!res.ok) {
      return null;
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    // Reject HTML geo-block pages
    if (buf.length > 0 && buf[0] === 0x3c /* '<' */) {
      return null;
    }
    return parseGrokCreditsConfig(buf);
  } catch {
    return null;
  }
}

function buildUsageBars(snap: CreditsUsageSnapshot | null): UsageBar[] {
  if (!snap || snap.usedPercent === undefined) {
    return [];
  }
  const percent = clampPercent(snap.usedPercent);
  const cycleLabel = (() => {
    if (!snap.resetsAt) {
      return "Weekly";
    }
    const days =
      (snap.resetsAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    // ~7-day window → Weekly; ~30-day → Monthly
    if (days > 20 && days < 45) {
      return "Monthly";
    }
    return "Weekly";
  })();

  return [
    {
      id: "weekly",
      label: cycleLabel,
      percent,
      usedLabel: formatUsedLabel(percent),
      remainingLabel: formatUsedLabel(percent),
      resetLabel: formatResetDate(snap.resetsAt),
    },
  ];
}

function readGrokAuthCache(token: string): {
  email?: string;
  first_name?: string;
  last_name?: string;
  profile_image_asset_id?: string;
  user_id?: string;
  team_id?: string;
} | null {
  try {
    const p = path.join(os.homedir(), ".grok", "auth.json");
    if (!fs.existsSync(p)) {
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(p, "utf8")) as Record<
      string,
      Record<string, unknown>
    >;
    for (const entry of Object.values(raw)) {
      if (!entry || typeof entry !== "object") {
        continue;
      }
      if (entry.key === token || entry.access_token === token) {
        return {
          email: typeof entry.email === "string" ? entry.email : undefined,
          first_name:
            typeof entry.first_name === "string" ? entry.first_name : undefined,
          last_name:
            typeof entry.last_name === "string" ? entry.last_name : undefined,
          profile_image_asset_id:
            typeof entry.profile_image_asset_id === "string"
              ? entry.profile_image_asset_id
              : undefined,
          user_id:
            typeof entry.user_id === "string" ? entry.user_id : undefined,
          team_id:
            typeof entry.team_id === "string" ? entry.team_id : undefined,
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Live profile from xAI using the stored Bearer token.
 */
export async function loadProfile(
  token: string,
  _baseUrl?: string
): Promise<ProfileInfo> {
  const trimmed = token.trim();
  const isApiKey = trimmed.startsWith("xai-");
  const jwt = decodeJwt(trimmed);
  const cache = isApiKey ? null : readGrokAuthCache(trimmed);

  const [userInfo, me, creditsSnap, subscriptionPlan] = await Promise.all([
    isApiKey
      ? Promise.resolve(null)
      : fetchJson<UserInfo>("https://auth.x.ai/oauth2/userinfo", trimmed),
    fetchJson<MeResponse>("https://api.x.ai/v1/me", trimmed),
    // Weekly SuperGrok pool (grok.com/?_s=usage), not API RPM/TPM headers
    isApiKey ? Promise.resolve(null) : fetchCreditsUsage(trimmed),
    // Official plan: Free / SuperGrok Lite / SuperGrok / SuperGrok Heavy
    isApiKey ? Promise.resolve(undefined) : fetchSubscriptionPlan(trimmed),
  ]);

  const name =
    userInfo?.name ||
    [cache?.first_name, cache?.last_name].filter(Boolean).join(" ") ||
    userInfo?.given_name ||
    (isApiKey ? "API key account" : "xAI user");

  const email = userInfo?.email || cache?.email;
  const userId = me?.user_id || userInfo?.sub || cache?.user_id || jwt?.sub;
  const teamId = me?.team_id || cache?.team_id || jwt?.team_id;
  const plan = isApiKey
    ? "API"
    : subscriptionPlan || planFromJwtTier(jwt?.tier);

  const picturePath =
    userInfo?.picture || cache?.profile_image_asset_id || undefined;
  const pictureUrl = resolvePictureUrl(picturePath);
  let avatarUrl: string | undefined;
  if (pictureUrl) {
    avatarUrl = await fetchAvatarDataUrl(pictureUrl, trimmed);
  }

  // Limits list — no Team ID / Rate limits (usage shown as bars)
  const limits: Array<{ label: string; value: string }> = [];
  if (userId) {
    limits.push({ label: "User ID", value: userId });
  }
  if (jwt?.tier !== undefined) {
    limits.push({ label: "Tier", value: String(jwt.tier) });
  }
  if (me?.zdr_status) {
    limits.push({
      label: "ZDR",
      value: me.zdr_status === "no_zdr" ? "Off" : me.zdr_status,
    });
  }
  if (me?.team_blocked) {
    limits.push({ label: "Team", value: "Blocked" });
  }
  if (jwt?.scope) {
    const scopes = jwt.scope.split(/\s+/).filter(Boolean);
    limits.push({
      label: "Scopes",
      value:
        scopes.length > 4
          ? `${scopes.slice(0, 4).join(", ")}…`
          : scopes.join(", "),
    });
  }
  if (jwt?.exp) {
    const expMs = jwt.exp * 1000;
    const left = expMs - Date.now();
    const hrs = Math.max(0, Math.round(left / 3600000));
    limits.push({
      label: "Token expires",
      value: left > 0 ? `in ~${hrs}h` : "expired",
    });
  }

  const usage = buildUsageBars(creditsSnap);

  const source: ProfileInfo["source"] =
    userInfo || me || usage.length
      ? "live"
      : jwt
        ? "jwt"
        : isApiKey
          ? "api"
          : "fallback";

  return {
    name: name.trim() || "xAI user",
    handle: email || maskToken(trimmed),
    plan,
    initials: initialsFrom(name),
    avatarUrl,
    limits,
    usage,
    source,
    userId,
    teamId,
    email,
  };
}
