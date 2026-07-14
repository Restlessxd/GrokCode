/**
 * Grok Build–compatible plugin model.
 *
 * A plugin directory may contain any of:
 *   skills/   agents/   commands/   hooks/hooks.json   .mcp.json   .lsp.json
 * Optional manifest: plugin.json or .grok-plugin/plugin.json
 */

export type PluginScope =
  | "user"
  | "project"
  | "project-claude"
  | "installed"
  | "custom"
  | "session";

export interface PluginManifest {
  name?: string;
  version?: string;
  description?: string;
  author?: string | { name?: string; url?: string; email?: string };
  homepage?: string;
  repository?: string;
  license?: string;
  keywords?: string[];
  /** Override component paths relative to plugin root */
  skills?: string;
  agents?: string;
  commands?: string;
  hooks?: string;
  mcpServers?: string;
  lspServers?: string;
}

export interface PluginComponentCounts {
  skills: string[];
  agents: string[];
  commands: string[];
  hooks: number;
  mcpServers: string[];
  lspServers: string[];
}

export interface DiscoveredPlugin {
  /** Stable id: scope/hashOrShort/name */
  id: string;
  name: string;
  version: string;
  description: string;
  scope: PluginScope;
  /** Absolute path to plugin root */
  root: string;
  enabled: boolean;
  /** Hooks/MCP/LSP only active when trusted */
  trusted: boolean;
  components: PluginComponentCounts;
  homepage?: string;
  author?: string;
  manifestPath?: string;
}

export interface PluginStateFile {
  /** Plugin ids or bare names to skip loading */
  disabled: string[];
  /** Plugin ids or bare names forced on (default discover = enabled for user/installed) */
  enabled: string[];
  /** Trusted plugin ids (hooks + MCP active) */
  trusted: string[];
  /** Extra scan directories */
  paths: string[];
  /** Install records */
  installed: Record<string, InstalledPluginRecord>;
  updatedAt?: string;
}

export interface InstalledPluginRecord {
  name: string;
  installPath: string;
  source: "local" | "git" | "marketplace";
  url?: string;
  sha?: string;
  marketplace?: string;
  installedAt: string;
  updatedAt?: string;
}

export interface MarketplacePluginEntry {
  name: string;
  description: string;
  category?: string;
  homepage?: string;
  keywords?: string[];
  domains?: string[];
  source:
    | { source?: string; type?: string; url?: string; sha?: string; path?: string }
    | string;
  installed?: boolean;
  marketplaceName?: string;
  marketplaceRoot?: string;
}

export interface MarketplaceCatalog {
  name: string;
  description?: string;
  root: string;
  plugins: MarketplacePluginEntry[];
}
