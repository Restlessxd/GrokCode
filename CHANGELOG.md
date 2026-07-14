# Changelog

All notable changes to Grok Code are documented in this file.

## [0.1.0] — 2026-07-14

### Features

- Chat with Grok (streaming, reasoning / thinking UI)
- Workspace tools: read, write, search, terminal, git, web
- Plan mode with review / approve flow
- Permission modes: Manual, Plan, Accept edits, Bypass + tool/shell/MCP allowlists
- Checkpoints: fork conversation, rewind code, fork + rewind
- Subagents: parallel spawn, wait, cancel, shared scratchpad, active dock
- Skills, plugins, marketplace
- MCP server integration
- Context budget, auto-compact, session history
- Resume after reload (session + file checkpoints)
- Auth: OAuth / device code / token (Secret Storage)

### Quality

- Smoke test pack (`npm test`)
- Terminal safety filters
- Path safety for workspace tools
