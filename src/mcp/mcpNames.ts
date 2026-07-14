/**
 * MCP tools are exposed to the model as: mcp__{server}__{tool}
 * so they never collide with built-in GrokCode tools.
 */

const PREFIX = "mcp__";

export function encodeMcpToolName(server: string, tool: string): string {
  const s = sanitizePart(server);
  const t = sanitizePart(tool);
  return `${PREFIX}${s}__${t}`;
}

export function parseMcpToolName(
  name: string
): { server: string; tool: string } | null {
  if (!name || !name.startsWith(PREFIX)) {
    return null;
  }
  const rest = name.slice(PREFIX.length);
  const idx = rest.indexOf("__");
  if (idx <= 0) {
    return null;
  }
  const server = rest.slice(0, idx);
  const tool = rest.slice(idx + 2);
  if (!server || !tool) {
    return null;
  }
  return { server, tool };
}

export function isMcpToolName(name: string): boolean {
  return Boolean(parseMcpToolName(name));
}

function sanitizePart(s: string): string {
  return String(s || "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}
