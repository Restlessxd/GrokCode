# Grok Code

**A coding agent for VS Code, powered by Grok.**

Not a thin chat panel. Grok Code can read your project, edit files, run commands, plan first, spawn helpers, and undo mistakes — with permissions you control.

<p align="center">
  <img src="media/icon.png" alt="Grok Code" width="128" height="128" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT" /></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.1.0-purple.svg" alt="0.1.0" /></a>
  <img src="https://img.shields.io/badge/VS%20Code-1.98%2B-007ACC?logo=visualstudiocode&logoColor=white" alt="VS Code" />
</p>

---

## Why this exists

Most AI plugins stop at “answer in a sidebar.”  
You still copy-paste, still babysit every edit, still lose track of what changed.

**Grok Code** is meant to feel like a teammate inside the editor:

1. You describe the goal  
2. It explores the repo with tools  
3. It edits, runs, and checks work  
4. You can **approve**, **rewind**, or **fork** the conversation if something went sideways  

Built for [xAI Grok](https://x.ai) from the ground up — not a wrapper around someone else’s CLI.

---

## What you get

| | |
|--|--|
| **Real tools** | Read / write files, search, terminal, git, web |
| **Plan mode** | Think first, implement after you approve |
| **Permissions** | Manual · Plan · Auto-edit · Bypass + allowlists |
| **Checkpoints** | Rewind agent file edits; fork the chat |
| **Subagents** | Parallel workers (explore, plan, review…) |
| **Skills & plugins** | Extend behavior like Grok Build |
| **MCP** | Plug in external tool servers |
| **Sessions** | History, compact, resume after reload |

---

## Install

### From a VSIX (today)

```bash
code --install-extension path/to/grokcode-0.1.0.vsix
```

Then reload VS Code.

### From source

```bash
git clone https://github.com/xrquic/GrokCode.git
cd GrokCode
npm install
npm run compile
```

Press **F5** in VS Code (“Run Extension”), or:

```bash
code --extensionDevelopmentPath=/path/to/GrokCode
```

> Marketplace listing: publish with `npx vsce publish` when your publisher is ready. Item id will be `xrquic.grokcode`.

---

## First 60 seconds

1. Open a **folder** (workspace) — tools need a project root  
2. Click the **Grok Code** icon in the activity bar (or run **Grok Code: Open**)  
3. Sign in:
   - browser login, or  
   - device code, or  
   - paste an API token from [console.x.ai](https://console.x.ai)  
4. Ask something concrete, e.g.  
   *“Find where auth tokens are stored and explain the flow.”*

You’re in. From there you can edit code, run tests, or switch to Plan mode for bigger work.

---

## Everyday tips

**Context**

- Type `@` to mention files/folders  
- **+ File** attaches paths as chips  
- Selection → right‑click → *Add Selection to Context*

**Slash commands** (composer starts with `/`)

| Command | What it does |
|---------|----------------|
| `/help` | List commands |
| `/plan …` | Plan mode for a task |
| `/act` | Leave plan mode |
| `/compact` | Shrink API history |
| `/agents` | Subagent types & status |
| `/permissions` | Open permissions UI |
| `/clear` | New chat |

**Permission chip** (next to the model name)

- **Manual** — ask before edits / shell / MCP  
- **Plan** — explore only until you approve  
- **Accept edits** — files auto-apply; shell still asks  
- **Bypass** — no prompts (trusted env only)

**Message actions** (hover a bubble)

- Fork conversation  
- Rewind code only  
- Fork + rewind  

**Subagents**

- The main agent can spawn parallel workers  
- A dock shows who is running; cancel one or all  
- Shared notes live on a session scratchpad  

---

## Requirements

- VS Code **1.98+**  
- An xAI account: API key and/or Grok subscription for OAuth  
- A workspace folder open for file tools  

---

## Config you’ll actually touch

| Setting | Default | Notes |
|---------|---------|--------|
| `grokcode.model` | `grok-4.5` | Main model |
| `grokcode.baseUrl` | `https://api.x.ai/v1` | OpenAI-compatible API |
| `grokcode.reasoningEffort` | `medium` | When the model supports it |
| `grokcode.subagents.maxConcurrent` | `4` | Parallel workers cap |
| `grokcode.mcp.enabled` | `true` | Load MCP tools |
| `grokcode.autoCompact` | `true` | Compact long chats |

Global permission allowlists:  
`~/.grok/grokcode/permissions.json`  
(also editable from the extension settings UI)

MCP servers:  
`~/.grok/grokcode/mcp.json`

---

## Privacy (short version)

- Prompts, code context, and tool payloads go to the **API you configured** (default xAI).  
- Tokens sit in VS Code **Secret Storage**, not in plain text settings.  
- Chat history / checkpoints live **on your machine** (VS Code state + `~/.grok/grokcode/`).  
- This extension does **not** ship a separate analytics backend.

---

## Develop

```bash
npm install
npm run compile   # TypeScript → out/
npm test          # smoke pack
npm run package   # → grokcode-0.1.0.vsix
```

| Path | What |
|------|------|
| `src/` | Extension source |
| `media/` | Webview UI + icons |
| `scripts/smoke-test.js` | Fast regression checks |
| `out/` | Compiled JS (gitignored) |

---

## Project layout

```
GrokCode/
├── src/           # TypeScript (extension host + tools)
├── media/         # Webview CSS/JS, icons
├── scripts/       # smoke tests
├── package.json   # VS Code extension manifest
├── LICENSE        # MIT
└── CHANGELOG.md
```

---

## Contributing

Issues and PRs are welcome.

1. Fork + branch  
2. `npm install && npm test`  
3. Keep changes focused; update `CHANGELOG.md` if user-facing  
4. Open a PR with a short “what / why”

No CLA. Be kind in reviews.

---

## Roadmap (honest)

Done in **0.1.0**: agent loop, plan mode, permissions, checkpoints, subagents, skills/plugins, MCP, resume-after-reload, smoke tests.

Next likely areas: stronger worktree isolation, richer multi-file diff review, marketplace polish.

See [CHANGELOG.md](CHANGELOG.md) for releases.

---

## License

[MIT](LICENSE) — use it, fork it, ship it.

---

**Not affiliated with xAI.** “Grok” is a product of xAI; this is an independent VS Code client.
