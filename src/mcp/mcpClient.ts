import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { httpFetch } from "../net/httpClient";
import type { McpServerConfig } from "./mcpConfig";

/**
 * Minimal MCP client (stdio JSON-RPC with Content-Length framing + HTTP JSON-RPC).
 * Implements initialize + tools/list + tools/call for agent use.
 */

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpCallResult {
  ok: boolean;
  content: string;
  isError?: boolean;
}

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class McpClient {
  private proc?: ChildProcessWithoutNullStreams;
  private buf = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private tools: McpToolInfo[] = [];
  private closed = false;
  private initDone = false;

  constructor(
    readonly name: string,
    private readonly config: McpServerConfig
  ) {}

  get toolList(): McpToolInfo[] {
    return this.tools;
  }

  get isReady(): boolean {
    return this.initDone && !this.closed;
  }

  async start(): Promise<void> {
    if (this.config.url) {
      await this.startHttp();
      return;
    }
    await this.startStdio();
  }

  async stop(): Promise<void> {
    this.closed = true;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("MCP client stopped"));
    }
    this.pending.clear();
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = undefined;
    }
  }

  async listTools(): Promise<McpToolInfo[]> {
    if (this.config.url && !this.proc) {
      // HTTP: re-list
      const result = (await this.httpRequest("tools/list", {})) as {
        tools?: Array<{
          name: string;
          description?: string;
          inputSchema?: Record<string, unknown>;
        }>;
      };
      this.tools = (result.tools || []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema || { type: "object", properties: {} },
      }));
      return this.tools;
    }
    const result = (await this.request("tools/list", {})) as {
      tools?: Array<{
        name: string;
        description?: string;
        inputSchema?: Record<string, unknown>;
      }>;
    };
    this.tools = (result.tools || []).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema || { type: "object", properties: {} },
    }));
    return this.tools;
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<McpCallResult> {
    try {
      const result = this.config.url
        ? await this.httpRequest(
            "tools/call",
            { name: toolName, arguments: args },
            timeoutMs
          )
        : await this.request(
            "tools/call",
            { name: toolName, arguments: args },
            timeoutMs
          );
      return formatCallResult(result);
    } catch (e) {
      return {
        ok: false,
        isError: true,
        content: e instanceof Error ? e.message : String(e),
      };
    }
  }

  private async startStdio(): Promise<void> {
    const command = this.config.command?.trim();
    if (!command) {
      throw new Error(`MCP server "${this.name}": no command or url`);
    }
    const args = this.config.args || [];
    const env = {
      ...process.env,
      ...(this.config.env || {}),
    } as NodeJS.ProcessEnv;

    const startupMs = (this.config.startupTimeoutSec ?? 30) * 1000;

    this.proc = spawn(command, args, {
      cwd: this.config.cwd || process.cwd(),
      env,
      shell: process.platform === "win32",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.proc.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    this.proc.stderr.on("data", (chunk: Buffer) => {
      const t = chunk.toString("utf8").trim();
      if (t) {
        console.log(`[GrokCode MCP:${this.name}:stderr] ${t.slice(0, 500)}`);
      }
    });
    this.proc.on("error", (err) => {
      console.warn(`[GrokCode MCP:${this.name}] process error`, err.message);
      this.failAll(err);
    });
    this.proc.on("exit", (code) => {
      this.closed = true;
      this.failAll(new Error(`MCP process exited (${code})`));
    });

    await this.initialize(startupMs);
    this.tools = await this.listTools();
  }

  private async startHttp(): Promise<void> {
    const url = this.config.url?.trim();
    if (!url) {
      throw new Error(`MCP server "${this.name}": empty url`);
    }
    const startupMs = (this.config.startupTimeoutSec ?? 30) * 1000;
    // HTTP initialize
    await this.httpRequest(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "grokcode", version: "0.1.0" },
      },
      startupMs
    );
    // notifications/initialized — best effort
    try {
      await this.httpNotify("notifications/initialized", {});
    } catch {
      // some servers ignore
    }
    this.initDone = true;
    this.tools = await this.listTools();
  }

  private async initialize(timeoutMs: number): Promise<void> {
    const result = (await this.request(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "grokcode", version: "0.1.0" },
      },
      timeoutMs
    )) as { protocolVersion?: string };

    // Required notification after initialize
    this.notify("notifications/initialized", {});
    this.initDone = true;
    void result;
  }

  private request(
    method: string,
    params: unknown,
    timeoutMs = 60_000
  ): Promise<unknown> {
    if (!this.proc || this.closed) {
      return Promise.reject(new Error(`MCP "${this.name}" not running`));
    }
    const id = this.nextId++;
    const msg = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP "${this.name}" ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.writeMessage(msg);
    });
  }

  private notify(method: string, params: unknown): void {
    this.writeMessage({
      jsonrpc: "2.0",
      method,
      params,
    });
  }

  private writeMessage(obj: unknown): void {
    if (!this.proc?.stdin.writable) {
      return;
    }
    const body = Buffer.from(JSON.stringify(obj), "utf8");
    const header = Buffer.from(
      `Content-Length: ${body.length}\r\n\r\n`,
      "utf8"
    );
    this.proc.stdin.write(Buffer.concat([header, body]));
  }

  private onData(chunk: Buffer): void {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (true) {
      const sep = this.buf.indexOf("\r\n\r\n");
      if (sep < 0) {
        // Some servers use bare newlines JSONL — try parse lines
        if (this.tryParseJsonLines()) {
          continue;
        }
        return;
      }
      const header = this.buf.slice(0, sep).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        // Drop until next potential frame
        this.buf = this.buf.slice(sep + 4);
        continue;
      }
      const len = Number(match[1]);
      const start = sep + 4;
      if (this.buf.length < start + len) {
        return;
      }
      const body = this.buf.slice(start, start + len).toString("utf8");
      this.buf = this.buf.slice(start + len);
      this.handleMessage(body);
    }
  }

  /** Fallback for servers that emit NDJSON without Content-Length. */
  private tryParseJsonLines(): boolean {
    const text = this.buf.toString("utf8");
    if (!text.includes("\n")) {
      return false;
    }
    const lines = text.split("\n");
    let consumed = 0;
    let any = false;
    for (let i = 0; i < lines.length - 1; i++) {
      const rawLine = lines[i] ?? "";
      const line = rawLine.trim();
      consumed += rawLine.length + 1;
      if (!line || !line.startsWith("{")) {
        continue;
      }
      try {
        this.handleMessage(line);
        any = true;
      } catch {
        // not complete json
      }
    }
    if (any) {
      this.buf = Buffer.from(lines[lines.length - 1] || "", "utf8");
    }
    return any;
  }

  private handleMessage(body: string): void {
    let msg: {
      id?: number | string;
      result?: unknown;
      error?: { message?: string; code?: number };
      method?: string;
    };
    try {
      msg = JSON.parse(body);
    } catch {
      return;
    }
    if (msg.id === undefined || msg.id === null) {
      // notification from server — ignore
      return;
    }
    const id = Number(msg.id);
    const pending = this.pending.get(id);
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    this.pending.delete(id);
    if (msg.error) {
      pending.reject(
        new Error(msg.error.message || `MCP error ${msg.error.code}`)
      );
    } else {
      pending.resolve(msg.result);
    }
  }

  private failAll(err: Error): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  private async httpRequest(
    method: string,
    params: unknown,
    timeoutMs = 60_000
  ): Promise<unknown> {
    const url = this.config.url!.replace(/\/+$/, "");
    const id = this.nextId++;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await httpFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(this.config.headers || {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          params,
        }),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      }
      // SSE-ish: look for data: lines
      let jsonText = text.trim();
      if (jsonText.includes("data:")) {
        const dataLines = jsonText
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim());
        jsonText = dataLines[dataLines.length - 1] || jsonText;
      }
      const msg = JSON.parse(jsonText) as {
        result?: unknown;
        error?: { message?: string };
      };
      if (msg.error) {
        throw new Error(msg.error.message || "MCP HTTP error");
      }
      return msg.result;
    } finally {
      clearTimeout(t);
    }
  }

  private async httpNotify(method: string, params: unknown): Promise<void> {
    const url = this.config.url!.replace(/\/+$/, "");
    await httpFetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.config.headers || {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        params,
      }),
    });
  }
}

function formatCallResult(result: unknown): McpCallResult {
  if (!result || typeof result !== "object") {
    return { ok: true, content: String(result ?? "") };
  }
  const r = result as {
    content?: Array<{ type?: string; text?: string; data?: string }>;
    isError?: boolean;
    toolResult?: unknown;
  };
  const parts: string[] = [];
  if (Array.isArray(r.content)) {
    for (const c of r.content) {
      if (c?.type === "text" && typeof c.text === "string") {
        parts.push(c.text);
      } else if (typeof c?.text === "string") {
        parts.push(c.text);
      } else if (c?.data) {
        parts.push(String(c.data));
      } else {
        parts.push(JSON.stringify(c));
      }
    }
  } else {
    parts.push(JSON.stringify(result));
  }
  const content = parts.join("\n\n").trim() || "(empty MCP result)";
  const isError = Boolean(r.isError);
  return { ok: !isError, content, isError };
}
