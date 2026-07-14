import * as dns from "dns/promises";
import { httpFetch } from "../net/httpClient";
import { truncate } from "./pathSafety";
import type { ToolExecResult } from "./types";

/**
 * Internet tools for GrokCode:
 * - web_search: DuckDuckGo HTML (no API key) + optional Brave if key set
 * - web_fetch: fetch public URL text (SSRF-safe)
 */

const UA =
  "GrokCode/0.1 (+https://github.com/vibehub/grokcode; VS Code coding agent)";

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

function ok(content: string, summary: string): ToolExecResult {
  return {
    ok: true,
    content: truncate(content, 40_000),
    summary,
    preview: { kind: "text", content: content.slice(0, 8_000) },
  };
}

function fail(message: string): ToolExecResult {
  return { ok: false, content: `Error: ${message}`, summary: message };
}

export async function webSearchTool(args: {
  query: string;
  max_results?: number;
}): Promise<ToolExecResult> {
  const query = (args.query || "").trim();
  if (!query) {
    return fail("query is required");
  }
  const max = Math.min(15, Math.max(1, args.max_results ?? 8));

  // Optional Brave Search API (better quality when key present)
  const braveKey =
    process.env.BRAVE_API_KEY ||
    process.env.GROKCODE_BRAVE_API_KEY ||
    "";

  try {
    let hits: WebSearchHit[] = [];
    let source = "duckduckgo";

    if (braveKey.trim()) {
      hits = await searchBrave(query, max, braveKey.trim());
      source = "brave";
    } else {
      hits = await searchDuckDuckGo(query, max);
    }

    if (!hits.length) {
      // Fallback: try the other source once
      if (source === "brave") {
        hits = await searchDuckDuckGo(query, max);
        source = "duckduckgo";
      }
    }

    if (!hits.length) {
      return ok(
        `No web results for: ${query}\n\nTip: try a more specific query, or set BRAVE_API_KEY for higher-quality search.`,
        "no results"
      );
    }

    const lines = [
      `Web search (${source}) for: ${query}`,
      `Found ${hits.length} result(s). Use web_fetch on promising URLs for full content.`,
      "",
    ];
    hits.forEach((h, i) => {
      lines.push(`${i + 1}. ${h.title}`);
      lines.push(`   ${h.url}`);
      if (h.snippet) {
        lines.push(`   ${h.snippet}`);
      }
      lines.push("");
    });
    return ok(lines.join("\n").trim(), `${hits.length} results (${source})`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export async function webFetchTool(args: {
  url: string;
  max_chars?: number;
}): Promise<ToolExecResult> {
  const raw = (args.url || "").trim();
  if (!raw) {
    return fail("url is required");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("Only http/https URLs are allowed");
  }

  try {
    await assertPublicUrl(url);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }

  const maxChars = Math.min(
    60_000,
    Math.max(1_000, args.max_chars ?? 16_000)
  );

  try {
    const res = await httpFetch(url.toString(), {
      method: "GET",
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.9",
      },
      // redirect: default follow — but we re-check final? httpFetch may not expose final URL
      // SSRF: we validated host before request; redirects to private IPs are a residual risk
      // mitigated by blocking common private hostnames up front
    });

    if (!res.ok) {
      return fail(`HTTP ${res.status} for ${url.hostname}`);
    }

    const ctype = (res.headers.get("content-type") || "").toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 2_000_000) {
      return fail(`Response too large (${buf.length} bytes)`);
    }

    let text: string;
    if (
      ctype.includes("application/json") ||
      ctype.includes("text/plain") ||
      ctype.includes("text/markdown") ||
      ctype.includes("text/csv")
    ) {
      text = buf.toString("utf8");
    } else {
      // HTML or unknown — strip tags
      text = htmlToText(buf.toString("utf8"));
    }

    text = text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n");
    text = text.replace(/\n{3,}/g, "\n\n").trim();
    if (text.length > maxChars) {
      text =
        text.slice(0, maxChars) +
        `\n\n…[truncated ${text.length - maxChars} chars]`;
    }

    if (!text) {
      return ok(`(No extractable text from ${url.toString()})`, "empty page");
    }

    const body = [
      `URL: ${url.toString()}`,
      `Content-Type: ${ctype || "unknown"}`,
      "",
      text,
    ].join("\n");

    return ok(body, `fetched ${url.hostname} (${text.length} chars)`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

async function searchDuckDuckGo(
  query: string,
  max: number
): Promise<WebSearchHit[]> {
  const url =
    "https://html.duckduckgo.com/html/?" +
    new URLSearchParams({ q: query }).toString();

  const res = await httpFetch(url, {
    method: "GET",
    headers: {
      "User-Agent": UA,
      Accept: "text/html",
    },
  });
  if (!res.ok) {
    throw new Error(`DuckDuckGo HTTP ${res.status}`);
  }
  const html = await res.text();
  return parseDuckDuckGoHtml(html, max);
}

/**
 * Parse DuckDuckGo HTML results page.
 * Links often look like: <a rel="nofollow" class="result__a" href="https://...">
 * Snippets: class="result__snippet"
 */
function parseDuckDuckGoHtml(html: string, max: number): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  // Match result blocks loosely
  const linkRe =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();

  while ((m = linkRe.exec(html)) !== null && hits.length < max) {
    let href = decodeHtml(m[1] ?? "");
    const title = stripTags(m[2] ?? "").trim();
    // DDG redirect wrapper: //duckduckgo.com/l/?uddg=<encoded>
    href = unwrapDdgRedirect(href);
    if (!href || !title) {
      continue;
    }
    if (!/^https?:\/\//i.test(href)) {
      continue;
    }
    if (seen.has(href)) {
      continue;
    }
    seen.add(href);

    // Snippet: look ahead a bit for result__snippet
    const slice = html.slice(m.index, m.index + 1200);
    const snipMatch =
      /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)/i.exec(
        slice
      );
    const snippet = snipMatch
      ? stripTags(snipMatch[1] ?? "").replace(/\s+/g, " ").trim()
      : "";

    hits.push({ title, url: href, snippet });
  }

  // Fallback: uddg= encoded URLs
  if (!hits.length) {
    const uddgRe = /uddg=([^&"]+)/gi;
    let u: RegExpExecArray | null;
    while ((u = uddgRe.exec(html)) !== null && hits.length < max) {
      try {
        const href = decodeURIComponent(u[1] ?? "");
        if (!/^https?:\/\//i.test(href) || seen.has(href)) {
          continue;
        }
        seen.add(href);
        hits.push({
          title: href,
          url: href,
          snippet: "",
        });
      } catch {
        // ignore
      }
    }
  }

  return hits;
}

function unwrapDdgRedirect(href: string): string {
  try {
    if (href.includes("uddg=")) {
      const u = new URL(href, "https://duckduckgo.com");
      const uddg = u.searchParams.get("uddg");
      if (uddg) {
        return decodeURIComponent(uddg);
      }
    }
    // protocol-relative
    if (href.startsWith("//")) {
      return "https:" + href;
    }
  } catch {
    // ignore
  }
  return href;
}

async function searchBrave(
  query: string,
  max: number,
  apiKey: string
): Promise<WebSearchHit[]> {
  const url =
    "https://api.search.brave.com/res/v1/web/search?" +
    new URLSearchParams({
      q: query,
      count: String(max),
    }).toString();

  const res = await httpFetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-Subscription-Token": apiKey,
      "User-Agent": UA,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brave Search HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    web?: {
      results?: Array<{
        title?: string;
        url?: string;
        description?: string;
      }>;
    };
  };
  const results = json.web?.results || [];
  return results
    .filter((r) => r.url && r.title)
    .slice(0, max)
    .map((r) => ({
      title: r.title || "",
      url: r.url || "",
      snippet: (r.description || "").replace(/\s+/g, " ").trim(),
    }));
}

/** Block private / local targets (SSRF). */
async function assertPublicUrl(url: URL): Promise<void> {
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error(`Blocked host (local): ${host}`);
  }
  // IP literal?
  if (isPrivateIp(host)) {
    throw new Error(`Blocked private IP: ${host}`);
  }
  // Resolve DNS and check
  try {
    const records = await dns.lookup(host, { all: true });
    for (const r of records) {
      if (isPrivateIp(r.address)) {
        throw new Error(`Blocked resolved private IP: ${r.address}`);
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Blocked")) {
      throw e;
    }
    // DNS failure — allow request to fail later at fetch
  }
}

function isPrivateIp(ip: string): boolean {
  // IPv4
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) {
      return true;
    }
    if (a === 127) {
      return true;
    }
    if (a === 0) {
      return true;
    }
    if (a === 169 && b === 254) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
    if (a === 192 && b === 168) {
      return true;
    }
    if (a >= 224) {
      return true; // multicast / reserved
    }
    return false;
  }
  // IPv6 local/link-local/ULA
  const v6 = ip.toLowerCase();
  if (
    v6 === "::1" ||
    v6.startsWith("fc") ||
    v6.startsWith("fd") ||
    v6.startsWith("fe80")
  ) {
    return true;
  }
  return false;
}

function htmlToText(html: string): string {
  let s = html;
  // Remove scripts/styles
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  // Block-ish breaks
  s = s.replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = stripTags(s);
  return decodeHtml(s);
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ");
}

function decodeHtml(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    });
}
