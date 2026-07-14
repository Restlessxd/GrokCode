import type { ToolDefinition } from "../tools/types";
import {
  ensureMcpConfigFile,
  loadMcpConfig,
  type McpConfigFile,
  type McpServerConfig,
} from "./mcpConfig";
import { McpClient } from "./mcpClient";
import { encodeMcpToolName, parseMcpToolName } from "./mcpNames";

export type McpServerStatus =
  | "disabled"
  | "connecting"
  | "ready"
  | "error"
  | "stopped";

export interface McpServerState {
  name: string;
  status: McpServerStatus;
  toolCount: number;
  error?: string;
  transport: "stdio" | "http";
}

/**
 * Multi-server MCP registry for GrokCode.
 * Starts enabled servers, exposes OpenAI-style tool definitions, routes calls.
 */
export class McpManager {
  private clients = new Map<string, McpClient>();
  private states = new Map<string, McpServerState>();
  private config: McpConfigFile = ensureMcpConfigFile();
  private starting?: Promise<void>;

  get enabled(): boolean {
    return this.config.enabled !== false;
  }

  get maxOutputBytes(): number {
    return this.config.maxOutputBytes ?? 20_000;
  }

  listStates(): McpServerState[] {
    return [...this.states.values()].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  /** Load config from disk and (re)connect all enabled servers. */
  async reload(): Promise<void> {
    await this.stopAll();
    this.config = loadMcpConfig();
    await this.startAll();
  }

  async startAll(): Promise<void> {
    if (this.starting) {
      return this.starting;
    }
    this.starting = this.doStartAll().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async doStartAll(): Promise<void> {
    this.config = loadMcpConfig();
    this.states.clear();

    if (!this.config.enabled) {
      for (const name of Object.keys(this.config.servers)) {
        const server = this.config.servers[name];
        this.states.set(name, {
          name,
          status: "disabled",
          toolCount: 0,
          transport: server?.url ? "http" : "stdio",
        });
      }
      return;
    }

    const entries = Object.entries(this.config.servers);
    await Promise.all(
      entries.map(async ([name, cfg]) => {
        await this.startOne(name, cfg);
      })
    );
  }

  private async startOne(name: string, cfg: McpServerConfig): Promise<void> {
    const transport: "stdio" | "http" = cfg.url ? "http" : "stdio";
    if (cfg.enabled === false) {
      this.states.set(name, {
        name,
        status: "disabled",
        toolCount: 0,
        transport,
      });
      return;
    }
    if (!cfg.command && !cfg.url) {
      this.states.set(name, {
        name,
        status: "error",
        toolCount: 0,
        transport,
        error: "Need command (stdio) or url (http)",
      });
      return;
    }

    this.states.set(name, {
      name,
      status: "connecting",
      toolCount: 0,
      transport,
    });

    const client = new McpClient(name, cfg);
    try {
      await client.start();
      this.clients.set(name, client);
      this.states.set(name, {
        name,
        status: "ready",
        toolCount: client.toolList.length,
        transport,
      });
      console.log(
        `[GrokCode MCP] ${name} ready (${client.toolList.length} tools, ${transport})`
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.states.set(name, {
        name,
        status: "error",
        toolCount: 0,
        transport,
        error: message,
      });
      console.warn(`[GrokCode MCP] ${name} failed: ${message}`);
      try {
        await client.stop();
      } catch {
        // ignore
      }
    }
  }

  async stopAll(): Promise<void> {
    const stops = [...this.clients.values()].map((c) => c.stop());
    this.clients.clear();
    for (const [name, st] of this.states) {
      if (st.status === "ready" || st.status === "connecting") {
        this.states.set(name, {
          ...st,
          status: "stopped",
          toolCount: 0,
        });
      }
    }
    await Promise.allSettled(stops);
  }

  /**
   * OpenAI/xAI tool definitions for all ready MCP tools.
   */
  getToolDefinitions(): ToolDefinition[] {
    if (!this.enabled) {
      return [];
    }
    const out: ToolDefinition[] = [];
    for (const [server, client] of this.clients) {
      if (!client.isReady) {
        continue;
      }
      for (const t of client.toolList) {
        const fullName = encodeMcpToolName(server, t.name);
        const schema =
          t.inputSchema && typeof t.inputSchema === "object"
            ? t.inputSchema
            : { type: "object", properties: {} };
        out.push({
          type: "function",
          function: {
            name: fullName,
            description:
              (t.description || `MCP tool ${t.name} from ${server}`) +
              ` [mcp:${server}]`,
            parameters: schema as Record<string, unknown>,
          },
        });
      }
    }
    return out;
  }

  async callTool(
    encodedName: string,
    args: Record<string, unknown>
  ): Promise<{ ok: boolean; content: string; summary: string }> {
    const parsed = parseMcpToolName(encodedName);
    if (!parsed) {
      return {
        ok: false,
        content: `Not an MCP tool: ${encodedName}`,
        summary: "invalid mcp name",
      };
    }
    const client = this.clients.get(parsed.server);
    if (!client?.isReady) {
      return {
        ok: false,
        content: `MCP server not ready: ${parsed.server}`,
        summary: "mcp offline",
      };
    }
    const cfg = this.config.servers[parsed.server];
    const timeoutMs = (cfg?.toolTimeoutSec ?? 60) * 1000;
    const result = await client.callTool(parsed.tool, args, timeoutMs);
    let content = result.content || "";
    const max = this.maxOutputBytes;
    if (Buffer.byteLength(content, "utf8") > max) {
      const buf = Buffer.from(content, "utf8").slice(0, max);
      content =
        buf.toString("utf8") +
        `\n\n…[MCP output truncated at ${max} bytes]`;
    }
    const summary = result.ok
      ? `mcp ${parsed.server}/${parsed.tool}`
      : `mcp error ${parsed.server}/${parsed.tool}`;
    return {
      ok: result.ok && !result.isError,
      content: result.isError ? `Error: ${content}` : content,
      summary,
    };
  }
}

/** Process-wide manager (set from extension.activate). */
let singleton: McpManager | undefined;

export function getMcpManager(): McpManager {
  if (!singleton) {
    singleton = new McpManager();
  }
  return singleton;
}

export function setMcpManager(m: McpManager | undefined): void {
  singleton = m;
}
