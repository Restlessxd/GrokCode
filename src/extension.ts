import * as vscode from "vscode";
import { TokenStore } from "./auth/tokenStore";
import {
  ensureProxyConfigFile,
  loadProxyConfig,
  saveProxyConfig,
} from "./config/proxyStore";
import { ensurePermissionsFile } from "./config/permissionsStore";
import {
  grokcodeHome,
  proxyConfigPath,
  authConfigPath,
  mcpConfigPath,
} from "./config/paths";
import { ensureMcpConfigFile } from "./mcp/mcpConfig";
import { getMcpManager, setMcpManager, McpManager } from "./mcp/mcpManager";
import { WorkspaceContext } from "./context/workspaceContext";
import { reloadProxyFromDisk, setRuntimeProxy } from "./net/httpClient";
import { SessionStore } from "./sessions/sessionStore";
import { registerDiffActions } from "./editor/diffActions";
import { registerDiffViewer } from "./editor/diffViewer";
import { ensureHooksFile } from "./hooks/hooksRunner";
import { ChatViewProvider } from "./webview/chatViewProvider";

function applyProxyFromDisk(): void {
  ensureProxyConfigFile();
  const url = reloadProxyFromDisk();
  setRuntimeProxy(url);
}

export function activate(context: vscode.ExtensionContext): void {
  applyProxyFromDisk();
  ensurePermissionsFile();
  ensureMcpConfigFile();
  ensureHooksFile();
  registerDiffViewer(context);
  registerDiffActions(context);

  const mcp = new McpManager();
  setMcpManager(mcp);
  // Connect MCP servers in background (stdio/http)
  void mcp.startAll().then(() => {
    console.log(
      `[GrokCode] MCP: ${mcp
        .listStates()
        .map((s) => `${s.name}=${s.status}(${s.toolCount})`)
        .join(", ") || "no servers"}`
    );
  });

  const tokenStore = new TokenStore(context.secrets);
  const workspaceContext = new WorkspaceContext();
  const sessionStore = new SessionStore(context.workspaceState);
  const provider = new ChatViewProvider(
    context.extensionUri,
    tokenStore,
    workspaceContext,
    sessionStore
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      provider,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    // Restore movable editor tab across window reloads (like a normal editor)
    vscode.window.registerWebviewPanelSerializer(
      ChatViewProvider.panelType,
      {
        async deserializeWebviewPanel(panel: vscode.WebviewPanel) {
          provider.attachExistingPanel(panel);
        },
      }
    )
  );

  // Status bar icon (Claude Code–style always-visible entry)
  const statusItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  statusItem.text = "$(sparkle) GrokCode";
  statusItem.tooltip = "Open GrokCode as editor tab (movable / splittable)";
  statusItem.command = "grokcode.open";
  statusItem.show();
  context.subscriptions.push(statusItem);

  context.subscriptions.push(
    vscode.commands.registerCommand("grokcode.open", () =>
      provider.openEditorPanel(vscode.ViewColumn.Beside)
    ),
    vscode.commands.registerCommand("grokcode.openActive", () =>
      provider.openEditorPanel(vscode.ViewColumn.Active)
    ),
    vscode.commands.registerCommand("grokcode.openSidebar", () =>
      provider.openSidebar()
    ),
    vscode.commands.registerCommand("grokcode.newChat", () =>
      provider.newChat()
    ),
    vscode.commands.registerCommand("grokcode.login", () =>
      provider.loginWithBrowser()
    ),
    vscode.commands.registerCommand("grokcode.loginDevice", () =>
      provider.loginWithDeviceCode()
    ),
    vscode.commands.registerCommand("grokcode.setToken", () =>
      provider.promptSetToken()
    ),
    vscode.commands.registerCommand("grokcode.signOut", () =>
      provider.signOut()
    ),
    vscode.commands.registerCommand("grokcode.setProxy", async () => {
      const current = loadProxyConfig();
      const value = await vscode.window.showInputBox({
        title: "GrokCode — HTTPS proxy",
        prompt: `Saved to ${proxyConfigPath()}  (empty = disable)`,
        value: current.url || "",
        placeHolder: "http://user:pass@host:port",
        ignoreFocusOut: true,
      });
      if (value === undefined) {
        return;
      }
      const trimmed = value.trim();
      if (!trimmed) {
        saveProxyConfig("", false);
        setRuntimeProxy(undefined);
        provider.notify({
          variant: "info",
          title: "Proxy disabled",
          message: "Cleared proxy.json",
        });
        return;
      }
      try {
        // Validate URL shape early
        // eslint-disable-next-line no-new
        new URL(trimmed);
      } catch {
        provider.notify({
          variant: "error",
          title: "Invalid proxy URL",
          message: "Example: http://user:pass@host:port",
        });
        return;
      }
      saveProxyConfig(trimmed, true);
      setRuntimeProxy(trimmed);
      provider.notify({
        variant: "success",
        title: "Proxy saved",
        message: proxyConfigPath(),
      });
    }),
    vscode.commands.registerCommand("grokcode.openConfigFolder", async () => {
      const dir = grokcodeHome();
      ensureProxyConfigFile();
      await vscode.commands.executeCommand(
        "revealFileInOS",
        vscode.Uri.file(dir)
      );
    }),
    vscode.commands.registerCommand(
      "grokcode.addFileContext",
      (uri?: vscode.Uri) => {
        const target =
          uri ?? vscode.window.activeTextEditor?.document.uri;
        if (!target || target.scheme !== "file") {
          provider.notify({
            variant: "warning",
            title: "No file",
            message: "Open a file first",
          });
          return;
        }
        provider.addFileContext(target);
      }
    ),
    vscode.commands.registerCommand("grokcode.addSelectionContext", () => {
      provider.addSelectionContext();
    }),
    vscode.commands.registerCommand("grokcode.undoLastEdits", () =>
      provider.undoLastEdits()
    ),
    vscode.commands.registerCommand("grokcode.compactHistory", () =>
      provider.compactHistory()
    ),
    vscode.commands.registerCommand("grokcode.mcpReload", async () => {
      provider.notify({
        variant: "loading",
        title: "MCP",
        message: "Reloading servers…",
        id: "mcp-reload",
        durationMs: 0,
      });
      try {
        await getMcpManager().reload();
        const states = getMcpManager().listStates();
        const ready = states.filter((s) => s.status === "ready");
        const tools = ready.reduce((n, s) => n + s.toolCount, 0);
        provider.notifyUpdate("mcp-reload", {
          variant: "success",
          title: "MCP reloaded",
          message: `${ready.length} server(s), ${tools} tool(s)`,
          durationMs: 4500,
        });
        provider.postMcpStatus();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        provider.notifyUpdate("mcp-reload", {
          variant: "error",
          title: "MCP reload failed",
          message: msg,
          durationMs: 6000,
        });
      }
    }),
    vscode.commands.registerCommand("grokcode.mcpOpenConfig", async () => {
      ensureMcpConfigFile();
      const doc = await vscode.workspace.openTextDocument(
        vscode.Uri.file(mcpConfigPath())
      );
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand("grokcode.hooksOpenConfig", async () => {
      const p = ensureHooksFile();
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(p));
      await vscode.window.showTextDocument(doc);
    })
  );

  context.subscriptions.push({
    dispose: () => {
      void getMcpManager().stopAll();
      setMcpManager(undefined);
    },
  });

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void provider.onWorkspaceFoldersChanged();
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      // Full refresh of active-file chip (file switch)
      provider.notifyActiveEditorChanged({ reason: "editor" });
    }),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      // Only matters when selection emptiness / range affects the active chip label.
      // Cursor moves with empty selection are no-ops after host-side equality check,
      // but we still debounce so listViewChips is not hammered while typing.
      if (e.kind === vscode.TextEditorSelectionChangeKind.Command) {
        // Ignore programmatic selection storms when possible
      }
      provider.notifyActiveEditorChanged({ reason: "selection" });
    })
  );

  // Soft note once if proxy is empty (geo-restricted regions need it)
  const cfg = loadProxyConfig();
  if (!cfg.url) {
    console.log(
      `[GrokCode] No proxy in ${proxyConfigPath()}. Run "GrokCode: Set Proxy" if grok.com is geo-blocked.`
    );
  }
  console.log(
    `[GrokCode] config dir=${grokcodeHome()} auth=${authConfigPath()} proxy=${proxyConfigPath()}`
  );
}

export function deactivate(): void {
  void getMcpManager().stopAll();
  setMcpManager(undefined);
}
