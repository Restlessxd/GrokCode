import * as vscode from "vscode";
import { TokenStore } from "../auth/tokenStore";
import {
  buildUserMessageContent,
  IMAGE_LIMITS,
  type ChatMessage,
  type ImageAttachment,
  XaiClientError,
} from "../api/xaiClient";
import { searchMentions, type MentionSuggestion } from "../context/mentionSearch";
import { WorkspaceContext } from "../context/workspaceContext";
import {
  DEFAULT_CONTEXT_BUDGET,
  estimateMessagesTokens,
  estimateTokens,
  formatBudgetToast,
  estimateToolDefsOverhead,
  type ContextBudgetConfig,
} from "../context/contextBudget";
import { selectTools } from "../tools/toolSelect";
import { getMcpManager } from "../mcp/mcpManager";
import type { McpServerState } from "../mcp/mcpManager";
import { prepareApiHistoryGrokBuild } from "../context/grokBuildCompact";
import { SessionTokenTracker } from "../api/localTokenizer";
import {
  formatTokenCount,
  getModelContextTokens,
  getModelInfo,
  listModelsForConfig,
  type ModelInfo,
} from "../models/catalog";
import {
  ChatSession,
  SessionStore,
  SessionSummary,
  SessionTurn,
} from "../sessions/sessionStore";
import {
  loadSessionRuntime,
  patchSessionRuntime,
} from "../sessions/sessionRuntime";
import { loadProfile, type ProfileInfo } from "../auth/profileService";
import {
  flagsForPermissionMode,
  normalizePermissionMode,
  PERMISSION_MODE_INFO,
} from "../config/permissionMode";
import {
  loadPermissions,
  savePermissions,
  type PermissionsConfig,
} from "../config/permissionsStore";
import { runAgentLoop } from "../tools/agentLoop";
import { CheckpointStore } from "../tools/checkpointStore";
import {
  applyCode,
  openWorkspacePath,
  readForDiff,
} from "../editor/codeActions";
import {
  languageIdFromPath,
  openNativeDiff,
} from "../editor/diffViewer";
import {
  countUserTurns,
  formatSlashHelp,
  parseSlashCommand,
  truncateApiMessagesToUserTurns,
  SLASH_COMMANDS,
} from "../slash/commands";
import {
  buildSkillsTokenReport,
  findSkill,
  formatSkillActivation,
  getSkillsCached,
  invalidateSkillsCache,
  matchSkillForPrompt,
  parseSkillSlash,
  skillsToSlashEntries,
  type SkillInfo,
  type SkillsTokenReport,
} from "../skills/skillLoader";
import { ensureGlobalProjectDir } from "../context/projectRules";
import {
  discoverPlugins,
  ensurePluginStateFile,
  installMarketplacePlugin,
  installPlugin,
  listMarketplacePlugins,
  refreshMarketplaceCaches,
  setPluginEnabled,
  setPluginTrusted,
  uninstallPlugin,
  userPluginsDir,
} from "../plugins";
import {
  planModeSystemBlock,
  sessionPlanPath,
  type PlanReviewResult,
} from "../plan/planMode";
import { buildDiffContext, buildPrContext } from "../context/branchContext";
import {
  ensureHooksFile,
  hooksConfigPaths,
  loadHooksConfig,
} from "../hooks/hooksRunner";
import {
  discoverAgentTypes,
  formatAgentCatalog,
} from "../subagents/agentDefs";
import { discoverPersonas } from "../subagents/personas";
import { getSubagentRegistry } from "../subagents/registry";
import type { SubagentHostContext } from "../subagents/runner";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const EFFORT_OPTIONS = ["low", "medium", "high"] as const;

type HostToWebview =
  | { type: "authState"; signedIn: boolean; method?: string }
  | {
      type: "deviceLoginInfo";
      userCode: string;
      verificationUri: string;
      verificationUriComplete?: string;
      expiresIn: number;
    }
  | { type: "deviceLoginStatus"; message: string; done?: boolean; ok?: boolean }
  | {
      type: "config";
      useCtrlEnterToSend: boolean;
      model: string;
      reasoningEffort: string;
      efforts: string[];
      models: ModelInfo[];
      modelLabel: string;
      doNotLinkFiles: boolean;
      permissions: PermissionsConfig;
    }
  | { type: "permissions"; permissions: PermissionsConfig }
  | { type: "profile"; profile: ProfileInfo | null; loading?: boolean }
  | {
      type: "chips";
      chips: Array<{
        id: string;
        label: string;
        kind: string;
        enabled: boolean;
        removable: boolean;
      }>;
    }
  | { type: "activeHint"; hint?: string }
  | { type: "chatReset" }
  | {
      type: "userMessage";
      id: string;
      text: string;
      images?: Array<{ name?: string; dataUrl: string }>;
      /** Optimistic client id from webview (for instant UI reconcile). */
      clientId?: string;
      /** Index in session turns (for rewind). */
      turnIndex?: number;
    }
  | { type: "userMessageClear"; clientId: string }
  | {
      type: "mentionResults";
      requestId: string;
      items: MentionSuggestion[];
    }
  | {
      type: "imagesPicked";
      images: Array<{ name?: string; dataUrl: string }>;
    }
  | { type: "assistantStart"; id: string }
  | { type: "assistantDelta"; id: string; text: string }
  | { type: "assistantReasoning"; id: string; text: string }
  /** Close thinking / open next thought block (Claude Code timeline). */
  | {
      type: "assistantPhase";
      id: string;
      phase: "tool_calls_started" | "tools_done" | "step_done";
      step: number;
    }
  | {
      type: "toolStart";
      messageId: string;
      toolId: string;
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: "toolResult";
      messageId: string;
      toolId: string;
      name: string;
      ok: boolean;
      summary: string;
      diff?: {
        path: string;
        lines: string[];
        startLine?: number;
        language?: string;
        adds?: number;
        dels?: number;
      };
      preview?: {
        kind: "code" | "text" | "diff";
        path?: string;
        language?: string;
        content?: string;
        startLine?: number;
        diff?: {
          path: string;
          lines: string[];
          startLine?: number;
          language?: string;
          adds?: number;
          dels?: number;
        };
      };
    }
  | {
      type: "toolConfirm";
      requestId: string;
      messageId: string;
      toolId: string;
      kind: "write" | "edit" | "terminal" | "mcp" | "tool";
      tool: string;
      title: string;
      target: string;
      detail: string;
      offerAlways?: boolean;
    }
  | {
      type: "permissionMode";
      mode: string;
    }
  | { type: "toolConfirmClear"; requestId: string }
  | { type: "assistantDone"; id: string; turnIndex?: number }
  | { type: "error"; message: string }
  | { type: "status"; busy: boolean }
  | {
      type: "checkpointState";
      canUndo: boolean;
      files?: string[];
      stackSize?: number;
    }
  | {
      type: "toast";
      id?: string;
      /** success | error | info | warning | loading */
      variant?: "success" | "error" | "info" | "warning" | "loading";
      title?: string;
      message: string;
      /** Auto-dismiss ms; 0 = sticky. Default depends on variant. */
      durationMs?: number;
      /** @deprecated use variant */
      ok?: boolean;
      actions?: Array<{ id: string; label: string; primary?: boolean }>;
    }
  | {
      type: "toastUpdate";
      id: string;
      variant?: "success" | "error" | "info" | "warning" | "loading";
      title?: string;
      message?: string;
      durationMs?: number;
    }
  | { type: "toastDismiss"; id: string }
  | {
      type: "mcpStatus";
      enabled: boolean;
      servers: McpServerState[];
    }
  | {
      type: "skillsStatus";
      report: SkillsTokenReport;
    }
  | { type: "openPlugins" }
  | {
      type: "pluginsStatus";
      plugins: Array<{
        id: string;
        name: string;
        version: string;
        description: string;
        scope: string;
        enabled: boolean;
        trusted: boolean;
        root: string;
        skills: number;
        agents: number;
        hooks: number;
        mcp: number;
      }>;
      marketplace: Array<{
        name: string;
        description: string;
        category?: string;
        homepage?: string;
        installed?: boolean;
        sourceLabel: string;
        source: Record<string, string | undefined>;
        marketplaceRoot?: string;
      }>;
    }
  | {
      type: "sessionState";
      sessionId: string;
      title: string;
    }
  /** Grok Build–style topbar: used / max context + agent step / max steps */
  | {
      type: "contextStatus";
      usedTokens: number;
      maxTokens: number;
      usedLabel: string;
      maxLabel: string;
      step: number;
      maxSteps: number;
      busy: boolean;
    }
  | {
      type: "historyList";
      sessions: SessionSummary[];
      activeId?: string;
    }
  | {
      type: "sessionLoaded";
      sessionId: string;
      title: string;
      turns: SessionTurn[];
    }
  | {
      type: "diffPreview";
      path: string;
      diff: string;
      exists: boolean;
    }
  | {
      type: "applyResult";
      ok: boolean;
      message: string;
      path?: string;
    }
  | {
      type: "systemNotice";
      id: string;
      text: string;
      kind?: "info" | "success" | "warning";
    }
  | {
      type: "conversationRewound";
      turns: SessionTurn[];
      sessionId?: string;
      title?: string;
    }
  | {
      type: "slashCatalog";
      commands: Array<{
        name: string;
        description: string;
        argsHint?: string;
        aliases?: string[];
      }>;
    }
  | { type: "openPermissions" }
  | { type: "fillInput"; text: string }
  | { type: "planModeState"; active: boolean }
  | {
      type: "planReview";
      requestId: string;
      plan: string;
      summary?: string;
      planPath: string;
    }
  | { type: "planReviewClear"; requestId: string }
  | {
      type: "askUser";
      requestId: string;
      question: string;
      options?: Array<{ id: string; label: string }>;
      allowFreeText?: boolean;
    }
  | { type: "askUserClear"; requestId: string }
  | {
      type: "subagentStatus";
      agents: Array<{
        id: string;
        type: string;
        description: string;
        status: string;
        summary?: string;
        steps?: number;
        lastTool?: string;
        liveText?: string;
        startedAt?: number;
        finishedAt?: number;
        model?: string;
        error?: string;
      }>;
      /** running + queued (in flight for this session) */
      activeCount: number;
      /** Currently executing (capped by maxConcurrent) */
      runningCount: number;
      queuedCount: number;
      maxConcurrent: number;
    };

type WebviewToHost =
  | { type: "ready" }
  | { type: "saveToken"; token: string }
  | { type: "oauthLogin" }
  | { type: "deviceLogin" }
  | { type: "deviceLoginCancel" }
  | { type: "toastAction"; toastId: string; actionId: string }
  | { type: "mcpReload" }
  | { type: "mcpOpenConfig" }
  | { type: "mcpRefreshStatus" }
  | { type: "skillsRefresh" }
  | { type: "skillsOpenFolder" }
  | { type: "skillsOpenPath"; path: string }
  | { type: "pluginsRefresh" }
  | { type: "pluginsReload" }
  | { type: "pluginsOpenFolder" }
  | {
      type: "pluginsSetEnabled";
      name: string;
      enabled: boolean;
    }
  | { type: "pluginsSetTrusted"; name: string; trusted: boolean }
  | { type: "pluginsInstall"; source: string; trust?: boolean }
  | { type: "pluginsUninstall"; name: string }
  | {
      type: "pluginsInstallMarketplace";
      name: string;
      source?: Record<string, string | undefined>;
      marketplaceRoot?: string;
    }
  | { type: "pluginsRefreshMarketplace" }
  | { type: "signOut" }
  | { type: "switchAccount" }
  | {
      type: "send";
      text: string;
      images?: ImageAttachment[];
      /** Optimistic bubble id already shown in the webview. */
      clientId?: string;
    }
  | { type: "cancel" }
  | { type: "newChat" }
  | { type: "compactHistory" }
  | { type: "undoLastEdits" }
  | { type: "removeChip"; id: string }
  | { type: "toggleChip"; id: string }
  | { type: "pickFiles" }
  | {
      type: "mentionQuery";
      requestId: string;
      query: string;
    }
  | {
      type: "pinMention";
      kind: "file" | "folder" | "special";
      path?: string;
      special?: "git" | "problems";
      insert?: string;
    }
  | { type: "setModel"; model: string }
  | { type: "setEffort"; effort: string }
  | { type: "setDoNotLinkFiles"; value: boolean }
  | { type: "loadProfile" }
  | {
      type: "setPermission";
      key: keyof PermissionsConfig;
      value: boolean | number | string[];
    }
  | { type: "setProxy" }
  | { type: "openConfigFolder" }
  | { type: "listHistory" }
  | { type: "openSession"; id: string }
  | { type: "deleteSession"; id: string }
  | { type: "renameSession"; id: string; title: string }
  | {
      type: "toolConfirmResult";
      requestId: string;
      allowed: boolean;
      always?: boolean;
    }
  | {
      type: "applyCode";
      mode: "apply" | "insert" | "create";
      content: string;
      path?: string;
    }
  | {
      /** Rewind UI turns to keep [0, turnIndex) — drop turnIndex and after */
      type: "rewindToTurn";
      turnIndex: number;
      restoreFiles?: boolean;
    }
  | {
      type: "rewindLast";
      /** How many user turns to drop from the end (default 1). "all" via host slash. */
      userTurns?: number;
      restoreFiles?: boolean;
    }
  | {
      /**
       * Claude Code–style message actions:
       * - fork: new session with history through turnIndex (files untouched)
       * - rewindCode: restore agent files to this point; keep full chat
       * - forkAndRewind: restore files + new session through turnIndex
       */
      type: "messageAction";
      action: "fork" | "rewindCode" | "forkAndRewind";
      turnIndex: number;
    }
  | { type: "setPermissionMode"; mode: string }
  | { type: "cancelSubagent"; id: string }
  | { type: "cancelAllSubagents" }
  | { type: "setPlanMode"; active: boolean }
  | {
      type: "planReviewResult";
      requestId: string;
      action: "approve" | "revise" | "quit";
      feedback?: string;
    }
  | {
      type: "askUserResult";
      requestId: string;
      selectedIds?: string[];
      freeText?: string;
      cancelled?: boolean;
    }
  | {
      type: "previewDiff";
      path: string;
      content: string;
      requestId?: string;
    }
  | {
      type: "openPath";
      path: string;
      line?: number;
      column?: number;
    };

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "grokcode.chatView";
  /** Editor-area panel id (movable tab like Claude Code). */
  public static readonly panelType = "grokcode.editorPanel";

  /** Sidebar webview (activity bar). */
  private view?: vscode.WebviewView;
  /** Primary UI: editor tab webview panel (draggable / splittable). */
  private panel?: vscode.WebviewPanel;
  private panelDisposed = true;
  private messages: ChatMessage[] = [];
  private turns: SessionTurn[] = [];
  private session?: ChatSession;
  /** Last system prompt used (live context is rebuilt each turn). */
  private sessionSystemPrompt?: string;
  private abort?: AbortController;
  private msgSeq = 0;
  private lastAssistantReasoning = "";
  private readonly checkpoints = new CheckpointStore();
  /** Grok Build–style: local estimate until model reports prompt_tokens */
  private readonly tokenTracker = new SessionTokenTracker();
  /** Current agent loop step (1-based while running; last completed after). */
  private agentStep = 0;
  private agentMaxSteps = 192;
  private lastContextStatusJson = "";
  /** Pending in-GUI tool confirmations */
  private pendingConfirms = new Map<
    string,
    {
      resolve: (allowed: boolean) => void;
      kind: "write" | "edit" | "terminal" | "mcp" | "tool";
      alwaysPattern?: string;
      alwaysList?: "tools" | "shell" | "mcp";
    }
  >();
  private confirmSeq = 0;
  /** Plan mode (Claude Code–style): explore + plan only until approved. */
  private planMode = false;
  private planReviewSeq = 0;
  private pendingPlanReviews = new Map<
    string,
    { resolve: (r: PlanReviewResult) => void }
  >();
  private askUserSeq = 0;
  private pendingAskUsers = new Map<
    string,
    {
      resolve: (r: {
        selectedIds?: string[];
        freeText?: string;
        cancelled?: boolean;
      }) => void;
    }
  >();
  /** One-shot context injected into the next agent system prompt (/pr, /diff). */
  private pendingBranchContext?: string;

  /**
   * Last payloads posted to the webview — skip no-op updates so the UI
   * does not rebuild DOM when the active editor/selection fires repeatedly.
   */
  private lastUiPayload: {
    chips?: string;
    activeHint?: string;
    sessionState?: string;
    history?: string;
    checkpoint?: string;
  } = {};
  private activeEditorNotifyTimer?: ReturnType<typeof setTimeout>;
  private activeEditorNotifyReason: "editor" | "selection" | "force" =
    "editor";
  private oauthAbort?: AbortController;
  /** Ignore OAuth start messages that arrive during webview bootstrap. */
  private oauthReadyAt = 0;
  private toastSeq = 0;
  private toastActionWaiters = new Map<
    string,
    { resolve: (actionId: string | undefined) => void }
  >();
  /** Tracks workspace scope so history reloads when the opened project changes. */
  private workspaceScopeId = "";

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly tokenStore: TokenStore,
    private readonly context: WorkspaceContext,
    private readonly sessions: SessionStore
  ) {
    this.workspaceScopeId = this.sessions.currentScopeId();
    this.ensureSubagentRegistryWatch();
  }

  /**
   * Called when VS Code workspace folders change (switch project / multi-root edit).
   * Drops in-memory chat state and reloads history for the new scope.
   */
  async onWorkspaceFoldersChanged(): Promise<void> {
    const nextScope = this.sessions.currentScopeId();
    if (nextScope === this.workspaceScopeId) {
      return;
    }
    this.workspaceScopeId = nextScope;
    await this.resetForWorkspaceScopeChange();
  }

  private async resetForWorkspaceScopeChange(): Promise<void> {
    this.abort?.abort();
    this.abort = undefined;
    this.rejectAllConfirms();
    this.rejectAllPlanReviews();
    this.rejectAllAskUsers();
    this.session = undefined;
    this.messages = [];
    this.turns = [];
    this.sessionSystemPrompt = undefined;
    this.checkpoints.clear();
    this.context.clear();
    this.invalidateUiPayloadCache();
    this.post({ type: "chatReset" });
    this.post({ type: "planModeState", active: this.planMode });
    this.postCheckpointState();
    this.postChips(true);
    this.post({ type: "status", busy: false });
    await this.pushState();
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    this.configureWebview(webviewView.webview);
    webviewView.webview.html = this.getHtml(webviewView.webview);
    this.attachMessageHandler(webviewView.webview);

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        // Prefer editor tab if user already opened it
        if (this.panel && !this.panelDisposed) {
          void this.openEditorPanel();
        } else {
          void this.pushState();
        }
      }
    });
  }

  /**
   * Open GrokCode as a normal editor tab (movable, splittable — Claude Code style).
   * Falls back to focusing the sidebar view if panel creation fails.
   */
  async open(): Promise<void> {
    await this.openEditorPanel();
  }

  /** Focus/create the editor-area webview panel. */
  async openEditorPanel(
    column: vscode.ViewColumn = vscode.ViewColumn.Beside
  ): Promise<void> {
    if (this.panel && !this.panelDisposed) {
      this.panel.reveal(this.panel.viewColumn ?? column, false);
      return;
    }

    const icon = this.panelIconUri();
    this.panel = vscode.window.createWebviewPanel(
      ChatViewProvider.panelType,
      "GrokCode",
      {
        viewColumn: column,
        preserveFocus: false,
      },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, "media"),
        ],
        enableFindWidget: true,
      }
    );
    this.bindEditorPanel(this.panel, icon);
  }

  /**
   * Re-attach a restored editor tab after VS Code window reload
   * (WebviewPanelSerializer).
   */
  attachExistingPanel(panel: vscode.WebviewPanel): void {
    // Drop any stale reference; restored panel is the source of truth
    if (this.panel && this.panel !== panel && !this.panelDisposed) {
      try {
        this.panel.dispose();
      } catch {
        /* ignore */
      }
    }
    this.panel = panel;
    this.bindEditorPanel(panel, this.panelIconUri());
  }

  private panelIconUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.extensionUri, "media", "icon.svg");
  }

  private bindEditorPanel(
    panel: vscode.WebviewPanel,
    icon: vscode.Uri
  ): void {
    this.panelDisposed = false;
    panel.iconPath = { light: icon, dark: icon };
    this.configureWebview(panel.webview);
    panel.webview.html = this.getHtml(panel.webview);
    this.attachMessageHandler(panel.webview);

    panel.onDidDispose(() => {
      if (this.panel === panel) {
        this.panel = undefined;
        this.panelDisposed = true;
      }
    });
  }

  /** Focus the activity-bar sidebar webview (optional secondary UI). */
  async openSidebar(): Promise<void> {
    await vscode.commands.executeCommand("grokcode.chatView.focus");
  }

  private configureWebview(webview: vscode.Webview): void {
    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "media"),
      ],
    };
  }

  private attachMessageHandler(webview: vscode.Webview): void {
    // Each webview instance needs its own subscription
    webview.onDidReceiveMessage(async (raw: WebviewToHost) => {
      try {
        await this.onMessage(raw);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.post({ type: "error", message });
        this.post({ type: "status", busy: false });
      }
    });
  }

  /**
   * In-app toast (top-right cards). Prefer over vscode.window.show*Message.
   */
  notify(opts: {
    message: string;
    variant?: "success" | "error" | "info" | "warning" | "loading";
    title?: string;
    durationMs?: number;
    id?: string;
    actions?: Array<{ id: string; label: string; primary?: boolean }>;
    /** @deprecated */
    ok?: boolean;
  }): string {
    const id = opts.id || `toast-${++this.toastSeq}`;
    let variant = opts.variant;
    if (!variant && opts.ok !== undefined) {
      variant = opts.ok ? "success" : "error";
    }
    if (!variant) {
      variant = "info";
    }
    this.post({
      type: "toast",
      id,
      variant,
      title: opts.title,
      message: opts.message,
      durationMs: opts.durationMs,
      actions: opts.actions,
      ok: opts.ok,
    });
    return id;
  }

  notifyUpdate(
    id: string,
    opts: {
      message?: string;
      variant?: "success" | "error" | "info" | "warning" | "loading";
      title?: string;
      durationMs?: number;
    }
  ): void {
    this.post({
      type: "toastUpdate",
      id,
      ...opts,
    });
  }

  notifyDismiss(id: string): void {
    this.post({ type: "toastDismiss", id });
  }

  /** Push MCP server status to the webview settings. */
  postMcpStatus(): void {
    try {
      const mcp = getMcpManager();
      const cfgEnabled =
        vscode.workspace
          .getConfiguration("grokcode")
          .get<boolean>("mcp.enabled", true) !== false;
      this.post({
        type: "mcpStatus",
        enabled: cfgEnabled && mcp.enabled,
        servers: mcp.listStates(),
      });
    } catch {
      this.post({ type: "mcpStatus", enabled: false, servers: [] });
    }
  }

  /** Push skills list + token estimates to Settings. */
  postSkillsStatus(): void {
    try {
      invalidateSkillsCache();
      const report = buildSkillsTokenReport(this.context.workspaceRoot());
      this.post({ type: "skillsStatus", report });
      this.postSlashCatalog();
    } catch {
      this.post({
        type: "skillsStatus",
        report: {
          skills: [],
          count: 0,
          catalogTokens: 0,
          bodyTokens: 0,
          catalogBlockTokens: 0,
          maxBodyTokens: 0,
        },
      });
    }
  }

  /** Grok Build–compatible plugins + marketplace catalog. */
  postPluginsStatus(): void {
    try {
      ensurePluginStateFile();
      const root = this.context.workspaceRoot();
      const plugins = discoverPlugins(root).map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        description: p.description,
        scope: p.scope,
        enabled: p.enabled,
        trusted: p.trusted,
        root: p.root,
        skills: p.components.skills.length,
        agents: p.components.agents.length,
        hooks: p.components.hooks,
        mcp: p.components.mcpServers.length,
      }));
      const marketplace = listMarketplacePlugins().map((m) => {
        const src =
          m.source && typeof m.source === "object"
            ? (m.source as Record<string, string | undefined>)
            : {};
        const sourceLabel = src.url
          ? String(src.url)
          : src.path
            ? String(src.path)
            : "—";
        return {
          name: m.name,
          description: m.description,
          category: m.category,
          homepage: m.homepage,
          installed: Boolean(m.installed),
          sourceLabel,
          source: {
            source: src.source,
            type: src.type,
            url: src.url,
            sha: src.sha,
            path: src.path,
          },
          marketplaceRoot: m.marketplaceRoot,
        };
      });
      this.post({ type: "pluginsStatus", plugins, marketplace });
    } catch (e) {
      console.error("[GrokCode] postPluginsStatus", e);
      this.post({ type: "pluginsStatus", plugins: [], marketplace: [] });
    }
  }

  private async reloadPluginsAndIntegrations(): Promise<void> {
    invalidateSkillsCache();
    this.postSkillsStatus();
    this.postPluginsStatus();
    this.postSlashCatalog();
    try {
      await getMcpManager().reload();
      this.postMcpStatus();
    } catch (e) {
      console.error("[GrokCode] MCP reload after plugins", e);
    }
  }

  /**
   * Toast with action buttons; resolves when user clicks an action or toast expires.
   */
  notifyChoice(opts: {
    message: string;
    variant?: "success" | "error" | "info" | "warning";
    title?: string;
    actions: Array<{ id: string; label: string; primary?: boolean }>;
    /** Sticky until action (default). */
    durationMs?: number;
  }): Promise<string | undefined> {
    const id = this.notify({
      ...opts,
      variant: opts.variant || "warning",
      durationMs: opts.durationMs ?? 0,
    });
    return new Promise((resolve) => {
      this.toastActionWaiters.set(id, { resolve });
      // Safety timeout 2 min
      setTimeout(() => {
        if (this.toastActionWaiters.has(id)) {
          this.toastActionWaiters.delete(id);
          this.notifyDismiss(id);
          resolve(undefined);
        }
      }, 120_000);
    });
  }

  async newChat(): Promise<void> {
    this.abort?.abort();
    this.abort = undefined;
    this.rejectAllConfirms();
    this.rejectAllPlanReviews();
    this.rejectAllAskUsers();
    await this.persistCurrentIfNeeded();
    const prevId = this.session?.id;
    if (prevId) {
      // Mark previous session idle (keep its checkpoints for later open)
      try {
        patchSessionRuntime(prevId, {
          agentRunning: false,
          planMode: this.planMode,
          checkpoints: this.checkpoints.toJSON(),
        });
      } catch {
        /* ignore */
      }
    }
    this.session = await this.sessions.create("Untitled");
    this.messages = [];
    this.turns = [];
    this.sessionSystemPrompt = undefined;
    this.checkpoints.clear();
    this.postCheckpointState();
    this.context.clear();
    this.tokenTracker.reset();
    this.agentStep = 0;
    this.pendingResumeNotice = undefined;
    // Fresh runtime for new chat (plan preference may still be on)
    this.persistSessionRuntime({ agentRunning: false });
    // Keep planMode toggle as user preference across chats
    this.post({ type: "chatReset" });
    this.post({ type: "planModeState", active: this.planMode });
    this.postSessionState();
    this.postContextStatus(true);
    this.postChips();
    this.post({ type: "status", busy: false });
    await this.postHistory();
  }

  private rejectAllPlanReviews(): void {
    for (const [id, p] of this.pendingPlanReviews) {
      p.resolve({ action: "quit" });
      this.post({ type: "planReviewClear", requestId: id });
    }
    this.pendingPlanReviews.clear();
  }

  private rejectAllAskUsers(): void {
    for (const [id, p] of this.pendingAskUsers) {
      p.resolve({ cancelled: true });
      this.post({ type: "askUserClear", requestId: id });
    }
    this.pendingAskUsers.clear();
  }

  async promptSetToken(): Promise<void> {
    const token = await vscode.window.showInputBox({
      title: "GrokCode — paste token (advanced)",
      prompt:
        "Optional: paste xAI API key or session JWT. Prefer Sign in with Grok (OAuth).",
      password: true,
      ignoreFocusOut: true,
      placeHolder: "xai-… or session JWT",
    });
    if (token === undefined) {
      return;
    }
    await this.tokenStore.setToken(token);
    await this.pushState();
    this.notify({
      variant: "success",
      title: "Token saved",
      message: "Stored in ~/.grok/grokcode/auth.json",
    });
  }

  /**
   * Primary “Sign in with Grok” — device-code OAuth (Grok Build–compatible).
   * Browser opens; we poll until approved. That poll is the “callback” the
   * success page is waiting for (“will automatically detect completion”).
   */
  async loginWithBrowser(): Promise<void> {
    // Primary path is device code (reliable in VS Code / no broken loopback).
    await this.loginWithDeviceCode();
  }

  /**
   * Optional PKCE browser flow with paste-code fallback (xAI success page code).
   */
  async loginWithPkceBrowser(): Promise<void> {
    this.oauthReadyAt = 0;
    this.oauthAbort?.abort();
    this.oauthAbort = new AbortController();
    const signal = this.oauthAbort.signal;
    const toastId = this.notify({
      variant: "loading",
      title: "Signing in…",
      message: "Complete sign-in in the browser",
      durationMs: 0,
    });
    try {
      await this.tokenStore.loginWithBrowser(signal, {
        onStatus: (m) =>
          this.notifyUpdate(toastId, { message: m, variant: "loading" }),
        waitForPastedCode: async (sig) => {
          const code = await vscode.window.showInputBox({
            title: "GrokCode — paste login code",
            prompt:
              "If the browser shows a code (“copy into Grok Build”), paste it here. Leave empty to keep waiting for automatic redirect.",
            placeHolder: "Paste code from the browser page…",
            ignoreFocusOut: true,
          });
          if (sig?.aborted) {
            return undefined;
          }
          return code?.trim() || undefined;
        },
      });
      this.notifyUpdate(toastId, {
        variant: "success",
        title: "Signed in",
        message: "Saved to ~/.grok/auth.json",
        durationMs: 4200,
      });
      await this.pushState();
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) {
        this.notifyDismiss(toastId);
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.notifyUpdate(toastId, {
        variant: "warning",
        title: "Browser sign-in failed",
        message: `${message} — trying device code…`,
        durationMs: 3500,
      });
      await this.loginWithDeviceCode();
    } finally {
      this.oauthAbort = undefined;
      this.post({ type: "status", busy: false });
    }
  }

  /**
   * Device-code OAuth — same as `grok login --device-code`.
   * Polling token endpoint completes the login the browser page waits for.
   */
  async loginWithDeviceCode(): Promise<void> {
    this.oauthReadyAt = 0;
    this.oauthAbort?.abort();
    this.oauthAbort = new AbortController();
    const signal = this.oauthAbort.signal;
    try {
      this.post({
        type: "deviceLoginStatus",
        message: "Starting sign-in…",
      });

      await this.tokenStore.loginWithDeviceCodeFlow({
        signal,
        openBrowser: true,
        onDevice: (device) => {
          this.post({
            type: "deviceLoginInfo",
            userCode: device.user_code,
            verificationUri: device.verification_uri,
            verificationUriComplete: device.verification_uri_complete,
            expiresIn: device.expires_in,
          });
          this.post({
            type: "deviceLoginStatus",
            message:
              "Sign in in the browser. This page will finish automatically when you approve.",
          });
        },
        onTick: (remaining) => {
          this.post({
            type: "deviceLoginStatus",
            message: `Waiting for browser approval… (${remaining}s left)`,
          });
        },
      });

      this.post({
        type: "deviceLoginStatus",
        message: "Signed in",
        done: true,
        ok: true,
      });
      await this.pushState();
      this.notify({
        variant: "success",
        title: "Signed in",
        message: "Session saved to ~/.grok/auth.json (shared with Grok Build)",
      });
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) {
        this.post({
          type: "deviceLoginStatus",
          message: "Cancelled",
          done: true,
          ok: false,
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.post({
        type: "deviceLoginStatus",
        message,
        done: true,
        ok: false,
      });
      const action = await this.notifyChoice({
        variant: "error",
        title: "Sign-in failed",
        message,
        actions: [
          { id: "paste", label: "Paste browser code", primary: true },
          { id: "dismiss", label: "Dismiss" },
        ],
      });
      if (action === "paste") {
        await this.loginWithPkceBrowser();
      }
    } finally {
      this.oauthAbort = undefined;
    }
  }

  cancelOAuth(): void {
    this.oauthAbort?.abort();
    this.oauthAbort = undefined;
  }

  async signOut(): Promise<void> {
    this.abort?.abort();
    this.cancelOAuth();
    await this.persistCurrentIfNeeded();
    await this.tokenStore.clearToken();
    this.messages = [];
    this.turns = [];
    this.sessionSystemPrompt = undefined;
    this.context.clear();
    this.post({ type: "chatReset" });
    await this.pushState();
  }

  addFileContext(uri: vscode.Uri): void {
    this.context.addFile(uri);
    this.postChips();
    void this.open();
  }

  addSelectionContext(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      this.notify({
        variant: "warning",
        title: "No selection",
        message: "Select some code first",
      });
      return;
    }
    const text = editor.document.getText(editor.selection);
    this.context.addSelection(
      editor.document.uri,
      editor.selection,
      text
    );
    this.postChips();
    void this.open();
  }

  /**
   * Active editor / selection changed in VS Code.
   * Debounced + equality-checked so file switching does not thrash the webview DOM.
   */
  notifyActiveEditorChanged(opts?: {
    reason?: "editor" | "selection" | "force";
  }): void {
    const reason = opts?.reason ?? "editor";
    if (reason === "force") {
      this.activeEditorNotifyReason = "force";
    } else if (this.activeEditorNotifyReason !== "force") {
      // Prefer "editor" over "selection" if both fire close together
      if (
        reason === "editor" ||
        this.activeEditorNotifyReason !== "editor"
      ) {
        this.activeEditorNotifyReason = reason;
      }
    }

    if (this.activeEditorNotifyTimer) {
      clearTimeout(this.activeEditorNotifyTimer);
    }
    // Selection storms while typing: coalesce; editor switch can be slightly snappier
    const delay = this.activeEditorNotifyReason === "selection" ? 80 : 32;
    this.activeEditorNotifyTimer = setTimeout(() => {
      this.activeEditorNotifyTimer = undefined;
      const wasForce = this.activeEditorNotifyReason === "force";
      this.activeEditorNotifyReason = "editor";
      this.postChips(wasForce);
      this.postActiveHint(wasForce);
    }, delay);
  }

  /** Drop cached UI payloads (webview recreated / full pushState). */
  private invalidateUiPayloadCache(): void {
    this.lastUiPayload = {};
  }

  /**
   * Resolve + / Open dialog picks:
   * - workspace path → pin chip (agent uses read_file)
   * - folder → pin folder chip
   * - image anywhere → pending vision attachment in composer
   * - text file outside workspace → inline document chip (can't read_file outside)
   */
  private async attachUrisFromPicker(uris: vscode.Uri[]): Promise<{
    files: number;
    docs: number;
    images: Array<{ name?: string; dataUrl: string }>;
    skipped: number;
  }> {
    let files = 0;
    let docs = 0;
    let skipped = 0;
    const images: Array<{ name?: string; dataUrl: string }> = [];
    const imageExt = new Set([
      ".png",
      ".jpg",
      ".jpeg",
      ".webp",
      ".gif",
      ".bmp",
    ]);

    for (const uri of uris) {
      if (uri.scheme !== "file") {
        skipped += 1;
        continue;
      }
      let stat: vscode.FileStat;
      try {
        stat = await vscode.workspace.fs.stat(uri);
      } catch {
        skipped += 1;
        continue;
      }

      const name = uri.fsPath.split(/[/\\]/).pop() || "file";
      const ext = name.includes(".")
        ? `.${name.split(".").pop()!.toLowerCase()}`
        : "";

      if (stat.type & vscode.FileType.Directory) {
        this.context.addFolder(uri);
        files += 1;
        continue;
      }

      if (imageExt.has(ext)) {
        if (images.length >= IMAGE_LIMITS.maxImages) {
          skipped += 1;
          continue;
        }
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          if (bytes.byteLength > IMAGE_LIMITS.maxBytes) {
            skipped += 1;
            continue;
          }
          const mime =
            ext === ".jpg" || ext === ".jpeg"
              ? "image/jpeg"
              : ext === ".webp"
                ? "image/webp"
                : ext === ".gif"
                  ? "image/gif"
                  : "image/png";
          const b64 = Buffer.from(bytes).toString("base64");
          images.push({
            name,
            dataUrl: `data:${mime};base64,${b64}`,
          });
        } catch {
          skipped += 1;
        }
        continue;
      }

      if (this.context.isInsideWorkspace(uri.fsPath)) {
        this.context.addFile(uri);
        files += 1;
        continue;
      }

      // Outside workspace: inline text (tools cannot read outside)
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        if (bytes.byteLength > 2 * 1024 * 1024) {
          skipped += 1;
          continue;
        }
        const text = Buffer.from(bytes).toString("utf8");
        if (text.includes("\u0000")) {
          skipped += 1;
          continue;
        }
        this.context.addDocument(name, text, uri.fsPath);
        docs += 1;
      } catch {
        skipped += 1;
      }
    }

    return { files, docs, images, skipped };
  }

  private async ensureSession(): Promise<ChatSession> {
    if (this.session) {
      return this.session;
    }
    const activeId = this.sessions.getActiveId();
    if (activeId) {
      const existing = this.sessions.get(activeId);
      if (existing) {
        this.session = existing;
        this.messages = [...existing.apiMessages];
        this.turns = [...existing.turns];
        this.sessionSystemPrompt = existing.systemPrompt;
        await this.restoreSessionRuntime(existing.id, { quiet: true });
        return existing;
      }
    }
    this.session = await this.sessions.create("Untitled");
    this.messages = [];
    this.turns = [];
    this.sessionSystemPrompt = undefined;
    this.checkpoints.clear();
    this.planMode = false;
    return this.session;
  }

  private async persistCurrentIfNeeded(): Promise<void> {
    if (!this.session) {
      return;
    }
    this.session.turns = [...this.turns];
    this.session.apiMessages = [...this.messages];
    this.session.systemPrompt = this.sessionSystemPrompt;
    if (this.turns.length === 0 && this.session.title === "Untitled") {
      return;
    }
    await this.sessions.save(this.session);
    this.persistSessionRuntime();
  }

  /**
   * Disk snapshot: plan mode + checkpoints + interrupted-run flag.
   * Survives VS Code / extension host reload.
   */
  private persistSessionRuntime(opts?: {
    agentRunning?: boolean;
    runLabel?: string;
  }): void {
    if (!this.session?.id) {
      return;
    }
    try {
      patchSessionRuntime(this.session.id, {
        planMode: this.planMode,
        agentRunning:
          opts?.agentRunning !== undefined
            ? opts.agentRunning
            : Boolean(this.abort),
        runLabel: opts?.runLabel,
        checkpoints: this.checkpoints.toJSON(),
      });
    } catch (e) {
      console.warn("[GrokCode] persistSessionRuntime failed", e);
    }
  }

  /** Pending user-visible resume notice (webview may not be ready during ensureSession). */
  private pendingResumeNotice?: {
    interrupted: boolean;
    runLabel?: string;
    checkpointCount: number;
  };

  /**
   * Restore runtime after reload / session switch.
   * If a run was in flight, finalize as interrupted (cannot resume live stream).
   */
  private async restoreSessionRuntime(
    sessionId: string,
    opts?: { quiet?: boolean }
  ): Promise<{ interrupted: boolean }> {
    const snap = loadSessionRuntime(sessionId);
    if (!snap) {
      this.checkpoints.clear();
      this.pendingResumeNotice = undefined;
      return { interrupted: false };
    }

    // Checkpoints → undo / rewind still works after reload
    this.checkpoints.loadFromJSON(snap.checkpoints);
    this.postCheckpointState(true);

    // Plan mode
    this.planMode = Boolean(snap.planMode);
    this.post({ type: "planModeState", active: this.planMode });

    let interrupted = false;
    if (snap.agentRunning) {
      interrupted = true;
      // Cannot resume mid-stream; mark clean idle
      patchSessionRuntime(sessionId, {
        agentRunning: false,
        planMode: this.planMode,
        checkpoints: this.checkpoints.toJSON(),
        runLabel: undefined,
      });
      this.abort = undefined;
      this.post({ type: "status", busy: false });
      this.pendingResumeNotice = {
        interrupted: true,
        runLabel: snap.runLabel,
        checkpointCount: this.checkpoints.stackSize(),
      };
    } else if (this.checkpoints.stackSize() > 0) {
      this.pendingResumeNotice = {
        interrupted: false,
        checkpointCount: this.checkpoints.stackSize(),
      };
    } else {
      this.pendingResumeNotice = undefined;
    }

    if (!opts?.quiet) {
      this.flushResumeNotice();
    }

    return { interrupted };
  }

  private flushResumeNotice(): void {
    const n = this.pendingResumeNotice;
    if (!n) {
      return;
    }
    this.pendingResumeNotice = undefined;
    if (n.interrupted) {
      this.postSystemNotice(
        "Session resumed after reload · previous agent run was interrupted" +
          (n.runLabel ? ` (“${n.runLabel.slice(0, 80)}”)` : "") +
          (n.checkpointCount
            ? `\nRestored ${n.checkpointCount} file checkpoint(s) — Undo / message rewind still work.`
            : "") +
          "\nRe-send your last prompt if you need the agent to continue.",
        "warning"
      );
      this.notify({
        variant: "warning",
        title: "Resumed after reload",
        message: "Agent run was interrupted — re-send if needed",
      });
    } else if (n.checkpointCount > 0) {
      this.postSystemNotice(
        `Session restored · ${n.checkpointCount} file checkpoint(s) available for Undo / rewind`,
        "info"
      );
    }
  }

  /**
   * Claude Code–style system: rules + env + path index + GROK.md + skills.
   * No full-file dumps — agent uses read_file/grep for contents.
   */
  private async buildClaudeStyleSystemPrompt(opts?: {
    activeSkill?: SkillInfo;
    skillArgs?: string;
  }): Promise<string> {
    const snap = await this.context.buildWorkspaceSnapshot();
    const activeSkill =
      opts?.activeSkill &&
      formatSkillActivation(opts.activeSkill, opts.skillArgs);
    let contextBlock = snap.contextBlock;
    if (this.planMode && this.session?.id) {
      const planBlock = planModeSystemBlock(sessionPlanPath(this.session.id));
      contextBlock = contextBlock
        ? `${planBlock}\n\n${contextBlock}`
        : planBlock;
    }
    if (this.pendingBranchContext?.trim()) {
      const bc = this.pendingBranchContext.trim();
      this.pendingBranchContext = undefined;
      contextBlock = contextBlock ? `${bc}\n\n${contextBlock}` : bc;
    }
    // Subagent catalog for parent agent
    const subEnabled =
      vscode.workspace
        .getConfiguration("grokcode")
        .get<boolean>("subagents.enabled", true) !== false;
    if (subEnabled && !this.planMode) {
      const root = this.context.workspaceRoot();
      const types = discoverAgentTypes(root);
      const cat = formatAgentCatalog(types);
      if (cat) {
        contextBlock = contextBlock ? `${contextBlock}\n\n${cat}` : cat;
      }
    }
    this.sessionSystemPrompt = this.context.composeSystemPrompt(contextBlock, {
      checkpointNote: this.checkpoints.summaryForPrompt() || undefined,
      activeSkill: activeSkill || undefined,
    });
    if (this.session) {
      this.session.systemPrompt = this.sessionSystemPrompt;
    }
    this.postChips();
    return this.sessionSystemPrompt;
  }

  setPlanMode(active: boolean, opts?: { quiet?: boolean }): void {
    const next = Boolean(active);
    if (this.planMode === next) {
      this.post({ type: "planModeState", active: this.planMode });
      return;
    }
    this.planMode = next;
    this.post({ type: "planModeState", active: this.planMode });
    this.persistSessionRuntime({ agentRunning: Boolean(this.abort) });
    // Keep permission mode chip in sync when plan is toggled via /plan or banner
    const cur = loadPermissions();
    if (next && cur.permissionMode !== "plan") {
      savePermissions({ permissionMode: "plan" });
      this.post({ type: "permissions", permissions: loadPermissions() });
      this.postPermissionMode();
    } else if (!next && cur.permissionMode === "plan") {
      savePermissions({ permissionMode: "manual" });
      this.post({ type: "permissions", permissions: loadPermissions() });
      this.postPermissionMode();
    }
    if (!opts?.quiet) {
      this.postSystemNotice(
        this.planMode
          ? "Plan mode ON — explore & write plan only (no project edits). Use update_plan → exit_plan_mode."
          : "Plan mode OFF — normal agent tools restored.",
        this.planMode ? "info" : "success"
      );
      this.notify({
        variant: "info",
        title: this.planMode ? "Plan mode" : "Act mode",
        message: this.planMode
          ? "Read-only except session plan.md"
          : "Full tools available",
      });
    }
  }

  private waitPlanReview(info: {
    plan: string;
    summary?: string;
    planPath: string;
  }): Promise<PlanReviewResult> {
    const requestId = `plan-${++this.planReviewSeq}`;
    return new Promise((resolve) => {
      this.pendingPlanReviews.set(requestId, { resolve });
      this.post({
        type: "planReview",
        requestId,
        plan: info.plan,
        summary: info.summary,
        planPath: info.planPath,
      });
      // Safety timeout 15 min
      setTimeout(() => {
        if (this.pendingPlanReviews.has(requestId)) {
          this.pendingPlanReviews.delete(requestId);
          this.post({ type: "planReviewClear", requestId });
          resolve({ action: "quit" });
        }
      }, 15 * 60_000);
    });
  }

  private waitAskUser(req: {
    question: string;
    options?: Array<{ id: string; label: string }>;
    allowFreeText?: boolean;
  }): Promise<{
    selectedIds?: string[];
    freeText?: string;
    cancelled?: boolean;
  }> {
    const requestId = `ask-${++this.askUserSeq}`;
    return new Promise((resolve) => {
      this.pendingAskUsers.set(requestId, { resolve });
      this.post({
        type: "askUser",
        requestId,
        question: req.question,
        options: req.options,
        allowFreeText: req.allowFreeText !== false,
      });
      setTimeout(() => {
        if (this.pendingAskUsers.has(requestId)) {
          this.pendingAskUsers.delete(requestId);
          this.post({ type: "askUserClear", requestId });
          resolve({ cancelled: true });
        }
      }, 15 * 60_000);
    });
  }

  /**
   * Parse `/diff [base] [rest…]` or `/pr [base] [rest…]`.
   * base is first token if it looks like a ref (no spaces, not a sentence).
   */
  private splitRefAndQuestion(args: string): {
    base?: string;
    question: string;
  } {
    const t = (args || "").trim();
    if (!t) {
      return { question: "" };
    }
    const m = /^(\S+)\s+([\s\S]+)$/.exec(t);
    if (!m) {
      // single token: could be base or question
      if (/^(main|master|develop|trunk|HEAD([~^].*)?|origin\/\S+)$/i.test(t)) {
        return { base: t, question: "" };
      }
      // ambiguous short token without spaces — treat as base if looks like ref
      if (/^[A-Za-z0-9._\/~^-]+$/.test(t) && t.length < 80 && !/\s/.test(t)) {
        return { base: t, question: "" };
      }
      return { question: t };
    }
    const first = m[1] ?? "";
    const rest = (m[2] ?? "").trim();
    // If first looks like prose, whole thing is question
    if (first.length > 40 || /^(please|review|fix|what|how|can|could)/i.test(first)) {
      return { question: t };
    }
    return { base: first, question: rest };
  }

  /** Create .grok/GROK.md + global ~/.grok/projects/<name>/GROK.md if missing. */
  private async scaffoldProjectInstructions(): Promise<void> {
    const root = this.context.workspaceRoot();
    if (!root) {
      this.notify({
        variant: "warning",
        title: "No workspace",
        message: "Open a folder first",
      });
      return;
    }
    const localDir = path.join(root, ".grok");
    const localMd = path.join(localDir, "GROK.md");
    const globalDir = ensureGlobalProjectDir(root);
    const globalMd = path.join(globalDir, "GROK.md");

    fs.mkdirSync(localDir, { recursive: true });
    const created: string[] = [];
    if (!fs.existsSync(localMd)) {
      const name = path.basename(root);
      fs.writeFileSync(
        localMd,
        `# ${name}\n\n` +
          `Local project instructions for GrokCode (committed with the repo).\n\n` +
          `## Conventions\n\n` +
          `- …\n\n` +
          `## Build & test\n\n` +
          `- …\n\n` +
          `## Notes\n\n` +
          `- Skills: put packages in \`.grok/skills/<name>/SKILL.md\`\n` +
          `- Global memory for this folder: \`~/.grok/projects/${name}/GROK.md\`\n`,
        "utf8"
      );
      created.push(".grok/GROK.md");
    }
    if (fs.existsSync(globalMd)) {
      // ensureGlobalProjectDir may have created a stub
    }
    created.push(`global: ${globalMd}`);

    // skills folder stub
    const skillsDir = path.join(localDir, "skills");
    if (!fs.existsSync(skillsDir)) {
      fs.mkdirSync(skillsDir, { recursive: true });
      created.push(".grok/skills/");
    }

    this.postSystemNotice(
      "Project instructions ready:\n" +
        created.map((c) => `• ${c}`).join("\n") +
        "\n\nThese are merged into the system prompt on every turn.",
      "success"
    );
    this.notify({
      variant: "success",
      title: "Initialized",
      message: ".grok/GROK.md + global project GROK.md",
    });
    try {
      const doc = await vscode.workspace.openTextDocument(
        vscode.Uri.file(localMd)
      );
      await vscode.window.showTextDocument(doc, { preview: true });
    } catch {
      // ignore
    }
  }

  /**
   * Grok Build–style budget: auto-compact at % of model context window.
   */
  private loadContextBudgetConfig(): ContextBudgetConfig {
    const config = vscode.workspace.getConfiguration("grokcode");
    const model = config.get<string>("model", "grok-4.5");
    const contextWindowTokens = getModelContextTokens(model);

    return {
      contextWindowTokens,
      autoCompactThresholdPercent: Math.min(
        99,
        Math.max(
          50,
          config.get<number>(
            "autoCompactThresholdPercent",
            DEFAULT_CONTEXT_BUDGET.autoCompactThresholdPercent
          )
        )
      ),
      autoCompact: config.get<boolean>(
        "autoCompact",
        DEFAULT_CONTEXT_BUDGET.autoCompact
      ),
      compactThresholdOverride: Math.max(
        0,
        config.get<number>("compactThresholdOverride", 0) || 0
      ),
      keepRecentUserTurns: Math.min(
        20,
        Math.max(
          0,
          config.get<number>(
            "keepRecentUserTurns",
            DEFAULT_CONTEXT_BUDGET.keepRecentUserTurns
          )
        )
      ),
      pruningEnabled: config.get<boolean>(
        "pruning.enabled",
        DEFAULT_CONTEXT_BUDGET.pruningEnabled
      ),
      keepLastNTurns: Math.min(
        50,
        Math.max(
          1,
          config.get<number>(
            "pruning.keepLastNTurns",
            DEFAULT_CONTEXT_BUDGET.keepLastNTurns
          )
        )
      ),
      softTrimThreshold: Math.min(
        100_000,
        Math.max(
          500,
          config.get<number>(
            "pruning.softTrimThreshold",
            DEFAULT_CONTEXT_BUDGET.softTrimThreshold
          )
        )
      ),
      softTrimHead: Math.min(
        50_000,
        Math.max(
          100,
          config.get<number>(
            "pruning.softTrimHead",
            DEFAULT_CONTEXT_BUDGET.softTrimHead
          )
        )
      ),
      softTrimTail: Math.min(
        50_000,
        Math.max(
          100,
          config.get<number>(
            "pruning.softTrimTail",
            DEFAULT_CONTEXT_BUDGET.softTrimTail
          )
        )
      ),
      hardClearAgeTurns: Math.min(
        200,
        Math.max(
          2,
          config.get<number>(
            "pruning.hardClearAgeTurns",
            DEFAULT_CONTEXT_BUDGET.hardClearAgeTurns
          )
        )
      ),
    };
  }

  /**
   * Tokens outside apiMessages that still fill the model window
   * (live system prompt + tool definitions).
   * Uses Grok tokenize-text when signed in.
   */
  private async estimateContextOverheadTokens(): Promise<{
    count: number;
    source: "api" | "local" | "local-calibrated" | "fallback";
  }> {
    const system = this.sessionSystemPrompt || "";
    // B1: typical coding packs (core+edit ≈ 6 tools) for preflight overhead
    const toolOh = estimateToolDefsOverhead(6);
    // Default: local estimate (Grok Build preflight). Avoid network on every send.
    try {
      const { estimateTokensLocal } = await import("../api/localTokenizer");
      const r = estimateTokensLocal(system);
      return {
        count: r.count + toolOh,
        source: r.source === "local-calibrated" ? "local-calibrated" : "local",
      };
    } catch {
      return {
        count: estimateTokens(system) + toolOh,
        source: "fallback",
      };
    }
  }

  /**
   * Grok Build prepare: tool pruning + optional LLM compact; persist apiMessages.
   */
  private async applyHistoryBudget(
    opts?: {
      forceCompact?: boolean;
      quiet?: boolean;
      pendingUserText?: string;
      userFocus?: string;
    }
  ): Promise<
    import("../context/contextBudget").PrepareHistoryResult & {
      method?: string;
    }
  > {
    const budget = this.loadContextBudgetConfig();
    const vsConfig = vscode.workspace.getConfiguration("grokcode");
    const model = vsConfig.get<string>("model", "grok-4.5");
    const baseUrl = vsConfig.get<string>("baseUrl", "https://api.x.ai/v1");
    const compactModel =
      vsConfig.get<string>("compactModel", "")?.trim() || model;
    const token = await this.tokenStore.getToken();

    const oh = await this.estimateContextOverheadTokens();
    let pending = 0;
    if (opts?.pendingUserText) {
      if (token) {
        const { countTextTokens } = await import("../api/tokenizer");
        const pr = await countTextTokens(opts.pendingUserText, {
          baseUrl,
          token,
          model,
          signal: this.abort?.signal,
        });
        pending = pr.count + 4; // framing
      } else {
        pending = estimateTokens(opts.pendingUserText) + 4;
      }
    }
    const overhead = oh.count + pending;

    if (!token) {
      // Signed out: prune only (no LLM / no Grok tokenizer API)
      const { pruneToolResultsGrokBuild } = await import(
        "../context/grokBuildCompact"
      );
      const { resolveAutocompactThreshold } = await import(
        "../context/contextBudget"
      );
      const pruned = pruneToolResultsGrokBuild(this.messages, budget);
      this.messages = pruned.messages;
      const tokensAfter = estimateMessagesTokens(this.messages);
      const threshold = resolveAutocompactThreshold(budget);
      const result = {
        messages: this.messages,
        tokensBefore: tokensAfter,
        tokensAfter,
        usageBefore: tokensAfter + overhead,
        usageAfter: tokensAfter + overhead,
        threshold,
        contextWindowTokens: budget.contextWindowTokens,
        toolsShrunk: pruned.pruned,
        compacted: false,
        summaryChars: 0,
        method: pruned.pruned > 0 ? "prune" : "none",
        tokenSource: "fallback" as const,
      };
      if (this.session) {
        this.session.apiMessages = [...this.messages];
      }
      if (!opts?.quiet && result.toolsShrunk > 0) {
        this.notify({
          variant: "info",
          title: "Context",
          message: formatBudgetToast(result),
        });
      }
      return result;
    }

    // Toast only after we know outcome (avoid false "Compacting…" when prune alone is enough)
    const result = await prepareApiHistoryGrokBuild({
      baseUrl,
      token,
      model,
      compactModel,
      messages: this.messages,
      config: budget,
      overheadTokens: overhead,
      force: opts?.forceCompact,
      userFocus: opts?.userFocus,
      sessionId: this.session?.id,
      signal: this.abort?.signal,
    });
    this.messages = result.messages;
    if (this.session) {
      this.session.apiMessages = [...this.messages];
      this.session.systemPrompt = this.sessionSystemPrompt;
      // Persist prune-only too — otherwise tool stubs are lost until next full save
      if (this.turns.length > 0 || result.compacted || result.toolsShrunk > 0) {
        await this.sessions.save(this.session);
      }
    }
    if (result.compacted || (!opts?.quiet && result.toolsShrunk > 0)) {
      this.notify({
        variant: "info",
        title: "Context",
        message: formatBudgetToast(result),
      });
    }
    // Refresh topbar estimate. Only full compact may drop the high-water mark —
    // soft tool pruning must not (it was causing 2.7K → 1.6K after every turn).
    this.tokenTracker.recomputeFromMessages(
      [
        ...(this.sessionSystemPrompt
          ? [{ role: "system" as const, content: this.sessionSystemPrompt }]
          : []),
        ...this.messages,
      ],
      { allowDrop: Boolean(result.compacted) }
    );
    this.postContextStatus();
    return result;
  }

  /**
   * Manual compact — Grok Build `/compact [focus]`. UI turns unchanged.
   */
  async compactHistory(opts?: {
    fromSlash?: boolean;
    focus?: string;
  }): Promise<void> {
    if (this.abort) {
      this.notify({
        variant: "warning",
        title: "Agent running",
        message: "Stop the agent before compacting history",
      });
      return;
    }
    await this.ensureSession();
    if (this.messages.length === 0) {
      this.notify({
        variant: "info",
        title: "Nothing to compact",
        message: "History is empty",
      });
      return;
    }
    const before = estimateMessagesTokens(this.messages);
    this.post({ type: "status", busy: true });
    const compactToast = this.notify({
      variant: "loading",
      title: "Compacting…",
      message: "Grok Build context compact",
      durationMs: 0,
    });
    // Dedicated abort for long LLM compact (Stop / cancel)
    this.abort = new AbortController();
    try {
      const result = await this.applyHistoryBudget({
        forceCompact: true,
        quiet: true,
        userFocus: opts?.focus,
      });
      if (!result.compacted && result.toolsShrunk === 0) {
        this.notifyUpdate(compactToast, {
          variant: "info",
          title: "Already compact",
          message:
            `~${result.usageAfter.toLocaleString()} tok · threshold ${result.threshold.toLocaleString()}` +
            ` / window ${result.contextWindowTokens.toLocaleString()}`,
          durationMs: 4200,
        });
        return;
      }
      const how = result.method ? ` (${result.method})` : "";
      const msg = result.compacted
        ? `Compacted${how} ~${before.toLocaleString()} → ~${result.tokensAfter.toLocaleString()} history tok` +
          ` · usage ~${result.usageAfter.toLocaleString()}` +
          ` / threshold ${result.threshold.toLocaleString()}` +
          ` (${Math.round((result.threshold / result.contextWindowTokens) * 100)}% of window)`
        : `Pruned ${result.toolsShrunk} tool result(s) · ~${result.usageAfter.toLocaleString()} tok`;
      this.notifyUpdate(compactToast, {
        variant: "success",
        title: "Context updated",
        message: msg,
        durationMs: 5200,
      });
      if (opts?.fromSlash) {
        const focusNote = opts.focus ? ` focus: ${opts.focus}` : "";
        this.post({
          type: "userMessage",
          id: `sys-compact-${Date.now()}`,
          text: `/compact${focusNote} → ${msg}`,
        });
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        this.notifyUpdate(compactToast, {
          variant: "warning",
          title: "Compact cancelled",
          message: "Stopped",
          durationMs: 3000,
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.notifyUpdate(compactToast, {
        variant: "error",
        title: "Compact failed",
        message,
        durationMs: 5500,
      });
    } finally {
      this.abort = undefined;
      this.post({ type: "status", busy: false });
    }
  }

  private postSystemNotice(
    text: string,
    kind: "info" | "success" | "warning" = "info"
  ): void {
    this.post({
      type: "systemNotice",
      id: `sys-${++this.msgSeq}`,
      text,
      kind,
    });
  }

  private subagentStatusTimer?: ReturnType<typeof setTimeout>;
  private lastSubagentStatusJson = "";
  private subagentRegistryUnsub?: () => void;

  /** Throttled push of subagent list to webview dock. */
  private postSubagentStatus(force = false): void {
    const flush = () => {
      this.subagentStatusTimer = undefined;
      const list = getSubagentRegistry().list(this.session?.id);
      // Active first, then recent finished (keep dock useful after parallel batch)
      const running = list.filter((r) => r.status === "running");
      const queued = list.filter((r) => r.status === "queued");
      const active = [...running, ...queued];
      const recent = list
        .filter(
          (r) =>
            r.status === "completed" ||
            r.status === "failed" ||
            r.status === "cancelled"
        )
        .slice(0, 6);
      const shown = [...active, ...recent].slice(0, 16);
      const cfg = vscode.workspace.getConfiguration("grokcode");
      const maxConcurrent = Math.max(
        1,
        Math.min(12, Number(cfg.get("subagents.maxConcurrent", 4)) || 4)
      );
      const payload = {
        type: "subagentStatus" as const,
        agents: shown.map((r) => ({
          id: r.id,
          type: r.type,
          description: r.description,
          status: r.status,
          summary: r.resultSummary,
          steps: r.steps,
          lastTool: r.lastTool,
          liveText: r.liveText ? r.liveText.slice(-400) : undefined,
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          model: r.model,
          error: r.error,
        })),
        activeCount: active.length,
        runningCount: running.length,
        queuedCount: queued.length,
        maxConcurrent,
      };
      const json = JSON.stringify(payload);
      if (!force && json === this.lastSubagentStatusJson) {
        return;
      }
      this.lastSubagentStatusJson = json;
      this.post(payload);
    };

    if (force) {
      if (this.subagentStatusTimer) {
        clearTimeout(this.subagentStatusTimer);
        this.subagentStatusTimer = undefined;
      }
      flush();
      return;
    }
    if (this.subagentStatusTimer) {
      return;
    }
    this.subagentStatusTimer = setTimeout(flush, 200);
  }

  private ensureSubagentRegistryWatch(): void {
    if (this.subagentRegistryUnsub) {
      return;
    }
    this.subagentRegistryUnsub = getSubagentRegistry().onChange(() => {
      this.postSubagentStatus();
    });
  }

  private postSlashCatalog(): void {
    const root = this.context.workspaceRoot();
    const skills = getSkillsCached(root);
    const skillCmds = skillsToSlashEntries(skills).map((s) => ({
      name: s.name,
      description: `Skill · ${s.description}`,
      argsHint: s.argsHint,
      aliases: undefined as string[] | undefined,
    }));
    // Built-ins first; skills fill the rest (skip name collisions with built-ins)
    const builtinNames = new Set(
      SLASH_COMMANDS.flatMap((c) => [
        c.name,
        ...(c.aliases || []).map((a) => a.toLowerCase()),
      ])
    );
    const commands = [
      ...SLASH_COMMANDS.map((c) => ({
        name: c.name,
        description: c.description,
        argsHint: c.argsHint,
        aliases: c.aliases ? [...c.aliases] : undefined,
      })),
      ...skillCmds.filter((s) => !builtinNames.has(s.name)),
    ];
    this.post({ type: "slashCatalog", commands });
  }

  private getWorkspaceSkills(): SkillInfo[] {
    return getSkillsCached(this.context.workspaceRoot());
  }

  /**
   * Handle pure slash lines from the composer (`/cmd args`).
   * Returns true if consumed (do not send to the model).
   * Skill slash commands return false so the send path can activate the skill.
   */
  private async handleSlash(
    text: string,
    clientId?: string
  ): Promise<boolean> {
    const parsed = parseSlashCommand(text);
    if (!parsed) {
      // Skill slash is handled in handleSend (needs model turn)
      return false;
    }
    if (clientId) {
      this.post({ type: "userMessageClear", clientId });
    }
    this.post({ type: "status", busy: false });

    switch (parsed.name) {
      case "help": {
        const skillLines = this.getWorkspaceSkills()
          .filter((s) => s.userInvocable)
          .slice(0, 30)
          .map((s) => `/${s.name} — ${s.description.slice(0, 80)}`);
        const help =
          formatSlashHelp() +
          (skillLines.length
            ? "\n\nSkills (also in / menu):\n" + skillLines.join("\n")
            : "\n\nNo skills found. Add ~/.grok/skills/<name>/SKILL.md or .grok/skills/.");
        this.postSystemNotice(help, "info");
        return true;
      }
      case "plugins": {
        const sub = parsed.args.trim().toLowerCase();
        if (sub === "reload") {
          await this.reloadPluginsAndIntegrations();
          this.postSystemNotice("Plugins reloaded", "success");
          return true;
        }
        this.postPluginsStatus();
        this.post({ type: "openPlugins" });
        const plugs = discoverPlugins(this.context.workspaceRoot());
        if (!plugs.length) {
          this.postSystemNotice(
            "No plugins discovered.\n" +
              "• Install: Settings → Plugins, or local path under ~/.grok/plugins/\n" +
              "• Project: .grok/plugins/<name>/\n" +
              "• Marketplace: /marketplace (uses Grok Build cache)",
            "info"
          );
          return true;
        }
        const lines = plugs.map(
          (p) =>
            `${p.enabled ? "●" : "○"} ${p.name} v${p.version} [${p.scope}]` +
            `${p.trusted ? "" : " untrusted"}` +
            ` — skills:${p.components.skills.length} agents:${p.components.agents.length} hooks:${p.components.hooks} mcp:${p.components.mcpServers.length}`
        );
        this.postSystemNotice(
          `Plugins (${plugs.length}):\n` + lines.join("\n"),
          "info"
        );
        return true;
      }
      case "marketplace": {
        const list = listMarketplacePlugins();
        if (!list.length) {
          this.postSystemNotice(
            "Marketplace cache empty.\n" +
              "Run Grok Build once, or clone xai-org/plugin-marketplace into ~/.grok/marketplace-cache/",
            "info"
          );
          return true;
        }
        const lines = list.slice(0, 40).map(
          (m) =>
            `${m.installed ? "✓" : "·"} ${m.name}` +
            (m.category ? ` [${m.category}]` : "") +
            ` — ${(m.description || "").slice(0, 80)}`
        );
        this.postSystemNotice(
          `Marketplace (${list.length}):\n` +
            lines.join("\n") +
            (list.length > 40 ? `\n…+${list.length - 40} more` : "") +
            "\n\nInstall via Settings → Plugins → Marketplace",
          "info"
        );
        return true;
      }
      case "skills": {
        invalidateSkillsCache();
        this.postSlashCatalog();
        const skills = this.getWorkspaceSkills();
        const q = parsed.args.trim().toLowerCase();
        if (q) {
          const s = findSkill(skills, q);
          if (!s) {
            this.postSystemNotice(`Skill not found: ${q}`, "warning");
            return true;
          }
          this.postSystemNotice(
            [
              `Skill /${s.name} (${s.source})`,
              s.description,
              s.whenToUse ? `When: ${s.whenToUse}` : "",
              `Path: ${s.skillPath}`,
              s.disableModelInvocation ? "Slash-only (no auto-invoke)" : "",
              "",
              "Run: /" + s.name + (s.argsHint ? " " + s.argsHint : ""),
            ]
              .filter(Boolean)
              .join("\n"),
            "info"
          );
          return true;
        }
        if (!skills.length) {
          this.postSystemNotice(
            "No skills discovered.\n" +
              "• Project: .grok/skills/<name>/SKILL.md\n" +
              "• User: ~/.grok/skills/<name>/SKILL.md\n" +
              "• Claude: .claude/skills/ or ~/.claude/skills/",
            "info"
          );
          return true;
        }
        const lines = skills.map(
          (s) =>
            `/${s.name} [${s.source}]${s.disableModelInvocation ? " slash-only" : ""} — ${s.description.slice(0, 90)}`
        );
        this.postSystemNotice(
          `Skills (${skills.length}):\n` + lines.join("\n"),
          "info"
        );
        return true;
      }
      case "init": {
        await this.scaffoldProjectInstructions();
        return true;
      }
      case "act":
        this.setPlanMode(false);
        return true;
      case "hooks": {
        const sub = parsed.args.trim().toLowerCase();
        if (sub === "open" || sub === "edit" || sub === "config") {
          const p = ensureHooksFile();
          const doc = await vscode.workspace.openTextDocument(
            vscode.Uri.file(p)
          );
          await vscode.window.showTextDocument(doc);
          this.postSystemNotice(`Opened hooks config:\n${p}`, "info");
          return true;
        }
        const cfg = loadHooksConfig();
        const paths = hooksConfigPaths();
        const n =
          (cfg.pre_tool?.length || 0) +
          (cfg.post_edit?.length || 0) +
          (cfg.on_stop?.length || 0);
        this.postSystemNotice(
          [
            `Hooks: ${n} configured`,
            `  pre_tool: ${cfg.pre_tool?.length || 0}`,
            `  post_edit: ${cfg.post_edit?.length || 0}`,
            `  on_stop: ${cfg.on_stop?.length || 0}`,
            `Global: ${paths.global}`,
            paths.local ? `Local: ${paths.local}` : "",
            "",
            "Edit: /hooks open",
          ]
            .filter(Boolean)
            .join("\n"),
          "info"
        );
        return true;
      }
      case "agents": {
        const root = this.context.workspaceRoot();
        const types = discoverAgentTypes(root);
        const personas = discoverPersonas(root);
        const live = getSubagentRegistry().list(this.session?.id);
        const lines = [
          "Agent types:",
          ...types.map(
            (t) =>
              `  ${t.name} [${t.source}/${t.defaultCapability}] — ${t.description}`
          ),
          "",
          "Personas:",
          ...personas.map(
            (p) => `  ${p.name} [${p.source}] — ${p.description}`
          ),
          "",
          live.length
            ? "Session subagents:\n" +
              live
                .slice(0, 15)
                .map(
                  (r) =>
                    `  ${r.id} [${r.status}] ${r.type} — ${r.description}`
                )
                .join("\n")
            : "Session subagents: (none yet)",
          "",
          "Tools: spawn_subagent · spawn_subagents · wait_subagents · get_subagent_output · cancel_subagent · list_subagents · subagent_scratchpad",
          "Custom: .grok/agents/*.md · ~/.grok/agents/ · .grok/personas/",
          "Setting: grokcode.subagents.enabled",
        ];
        this.postSystemNotice(lines.join("\n"), "info");
        this.postSubagentStatus();
        return true;
      }
      case "diff": {
        const { base, question } = this.splitRefAndQuestion(parsed.args);
        this.post({ type: "status", busy: true });
        try {
          const pack = await buildDiffContext(base);
          if (!pack.ok) {
            this.postSystemNotice(pack.summary || "Diff failed", "warning");
            this.post({ type: "status", busy: false });
            return true;
          }
          this.pendingBranchContext = pack.text;
          this.postSystemNotice(
            `Loaded ${pack.summary} into next turn context (~${Math.round(pack.text.length / 4)} tok est.)`,
            "success"
          );
          const q =
            question ||
            "Review the loaded git diff. Summarize risks and suggest fixes.";
          void this.handleSend(q, undefined, undefined);
        } catch (e) {
          this.postSystemNotice(
            e instanceof Error ? e.message : String(e),
            "warning"
          );
          this.post({ type: "status", busy: false });
        }
        return true;
      }
      case "pr": {
        const { base, question } = this.splitRefAndQuestion(parsed.args);
        this.post({ type: "status", busy: true });
        try {
          const pack = await buildPrContext(base);
          if (!pack.ok) {
            this.postSystemNotice(pack.summary || "PR context failed", "warning");
            this.post({ type: "status", busy: false });
            return true;
          }
          this.pendingBranchContext = pack.text;
          this.postSystemNotice(
            `Loaded ${pack.summary} (~${Math.round(pack.text.length / 4)} tok est.)`,
            "success"
          );
          const q =
            question ||
            "Review this branch/PR like a code reviewer: bugs, risks, missing tests, and suggested fixes.";
          void this.handleSend(q, undefined, undefined);
        } catch (e) {
          this.postSystemNotice(
            e instanceof Error ? e.message : String(e),
            "warning"
          );
          this.post({ type: "status", busy: false });
        }
        return true;
      }
      case "plan": {
        const a = parsed.args.trim();
        const lower = a.toLowerCase();
        if (
          !a ||
          lower === "on" ||
          lower === "true" ||
          lower === "1" ||
          lower === "enable"
        ) {
          this.setPlanMode(true);
          return true;
        }
        if (
          lower === "off" ||
          lower === "false" ||
          lower === "0" ||
          lower === "disable" ||
          lower === "act"
        ) {
          this.setPlanMode(false);
          return true;
        }
        // /plan <description> — enable and let handleSend continue as skill-like
        // Return false with side-effect: enable plan mode; re-send needs different path
        this.setPlanMode(true, { quiet: true });
        this.postSystemNotice(
          `Plan mode ON · task: ${a.slice(0, 120)}`,
          "info"
        );
        // Rewrite: not a pure slash consume — inject as next message body via fill + auto?
        // Simpler: return false isn't right because /plan foo still matches parseSlashCommand.
        // Handle as: enable plan mode, then send `a` as user text by recursive send.
        if (clientId) {
          // already cleared above
        }
        void this.handleSend(a, undefined, undefined);
        return true;
      }
      case "compact":
        await this.compactHistory({
          fromSlash: true,
          focus: parsed.args || undefined,
        });
        return true;
      case "clear":
        await this.newChat();
        this.postSystemNotice("New chat started", "success");
        return true;
      case "rewind": {
        const a = parsed.args.toLowerCase();
        if (!a || a === "1" || a === "last") {
          await this.rewindLastUserTurns(1, { restoreFiles: true, confirm: false });
        } else if (a === "all" || a === "*") {
          await this.rewindAll({ restoreFiles: true, confirm: true });
        } else {
          const n = Number(a);
          if (!Number.isFinite(n) || n < 1) {
            this.postSystemNotice(
              "Usage: /rewind · /rewind 2 · /rewind all",
              "warning"
            );
          } else {
            await this.rewindLastUserTurns(Math.floor(n), {
              restoreFiles: true,
              confirm: Math.floor(n) > 1,
            });
          }
        }
        return true;
      }
      case "undo":
        await this.undoLastEdits();
        return true;
      case "model": {
        const id = parsed.args.trim();
        const config = vscode.workspace.getConfiguration("grokcode");
        if (!id) {
          const cur = config.get<string>("model", "grok-4.5");
          const list = listModelsForConfig(cur)
            .map((m) => `  ${m.id === cur ? "•" : " "} ${m.id} — ${m.name}`)
            .join("\n");
          this.postSystemNotice(`Model: ${cur}\n${list}\n\nSet: /model <id>`, "info");
          return true;
        }
        const known = listModelsForConfig(id).some(
          (m) => m.id.toLowerCase() === id.toLowerCase()
        );
        const resolved =
          listModelsForConfig(id).find(
            (m) => m.id.toLowerCase() === id.toLowerCase()
          )?.id || id;
        await config.update("model", resolved, vscode.ConfigurationTarget.Global);
        this.notify({
          variant: known ? "success" : "warning",
          title: "Model",
          message: known
            ? `Switched to ${resolved}`
            : `Set to ${resolved} (not in catalog — ok if API accepts it)`,
        });
        await this.pushState();
        this.postSystemNotice(`/model → ${resolved}`, "success");
        return true;
      }
      case "effort": {
        const v = parsed.args.trim().toLowerCase();
        const config = vscode.workspace.getConfiguration("grokcode");
        if (!v) {
          const cur = config.get<string>("reasoningEffort", "medium");
          this.postSystemNotice(
            `Effort: ${cur}\nSet: /effort low|medium|high`,
            "info"
          );
          return true;
        }
        if (!EFFORT_OPTIONS.includes(v as (typeof EFFORT_OPTIONS)[number])) {
          this.postSystemNotice("Usage: /effort low|medium|high", "warning");
          return true;
        }
        await config.update(
          "reasoningEffort",
          v,
          vscode.ConfigurationTarget.Global
        );
        await this.pushState();
        this.postSystemNotice(`/effort → ${v}`, "success");
        return true;
      }
      case "mcp": {
        const sub = parsed.args.trim().toLowerCase();
        if (sub === "reload" || sub === "restart") {
          try {
            await getMcpManager().reload();
            this.postMcpStatus();
            const states = getMcpManager().listStates();
            const ready = states.filter((s) => s.status === "ready");
            const tools = ready.reduce((n, s) => n + s.toolCount, 0);
            this.postSystemNotice(
              `MCP reloaded · ${ready.length} server(s) · ${tools} tool(s)`,
              "success"
            );
          } catch (e) {
            this.postSystemNotice(
              `MCP reload failed: ${e instanceof Error ? e.message : String(e)}`,
              "warning"
            );
          }
          return true;
        }
        this.postMcpStatus();
        const states = getMcpManager().listStates();
        if (!states.length) {
          this.postSystemNotice(
            "MCP: no servers in ~/.grok/grokcode/mcp.json\n/mcp reload after edits",
            "info"
          );
        } else {
          const lines = states.map(
            (s) =>
              `  ${s.name}: ${s.status}` +
              (s.toolCount ? ` (${s.toolCount} tools)` : "") +
              (s.error ? ` — ${s.error}` : "")
          );
          this.postSystemNotice(`MCP servers:\n${lines.join("\n")}`, "info");
        }
        return true;
      }
      case "permissions":
        this.post({ type: "openPermissions" });
        this.postSystemNotice("Opened permissions", "info");
        return true;
      case "usage": {
        const model = vscode.workspace
          .getConfiguration("grokcode")
          .get<string>("model", "grok-4.5");
        const window = getModelContextTokens(model);
        const hist = estimateMessagesTokens(this.messages);
        const est = this.tokenTracker.getEstimated();
        const last = this.tokenTracker.getLastModelPromptTokens();
        const userN = countUserTurns(this.turns);
        const lines = [
          `Model: ${model} · window ~${window.toLocaleString()} tok`,
          `UI turns: ${this.turns.length} (${userN} user)`,
          `API history messages: ${this.messages.length} · ~${hist.toLocaleString()} tok`,
          `Session estimate: ~${est.toLocaleString()} tok` +
            (last ? ` · last prompt_tokens ${last.toLocaleString()}` : ""),
          `Checkpoints: ${this.checkpoints.stackSize()}`,
        ];
        this.postSystemNotice(lines.join("\n"), "info");
        return true;
      }
      case "login":
        await this.loginWithBrowser();
        return true;
      case "logout":
        await this.signOut();
        this.postSystemNotice("Signed out", "info");
        return true;
      default:
        return false;
    }
  }

  postPermissionMode(): void {
    const mode = loadPermissions().permissionMode || "manual";
    this.post({ type: "permissionMode", mode });
  }

  /**
   * Claude Code–style message actions on any turn index.
   */
  async handleMessageAction(
    action: "fork" | "rewindCode" | "forkAndRewind",
    turnIndex: number
  ): Promise<void> {
    if (this.abort) {
      this.notify({
        variant: "warning",
        title: "Agent running",
        message: "Stop the agent before forking or rewinding",
      });
      return;
    }
    if (!Number.isFinite(turnIndex) || turnIndex < 0 || turnIndex >= this.turns.length) {
      this.notify({
        variant: "warning",
        title: "Invalid message",
        message: "Cannot act on this turn",
      });
      return;
    }

    if (action === "rewindCode") {
      await this.rewindCodeToTurn(turnIndex);
      return;
    }
    if (action === "fork") {
      await this.forkConversationAt(turnIndex, { restoreFiles: false });
      return;
    }
    if (action === "forkAndRewind") {
      // Restore files first (workspace is shared), then fork history
      await this.rewindCodeToTurn(turnIndex, { quiet: true });
      await this.forkConversationAt(turnIndex, { restoreFiles: false });
      this.postSystemNotice(
        "Forked conversation and rewound agent file edits to this point",
        "success"
      );
    }
  }

  /**
   * Restore agent file edits to the state after this message, keep full chat.
   */
  async rewindCodeToTurn(
    turnIndex: number,
    opts?: { quiet?: boolean }
  ): Promise<void> {
    const turn = this.turns[turnIndex];
    if (!turn) {
      return;
    }
    // User turn: undo that turn's agent edits and all later
    // Assistant turn: keep this reply's edits; undo later user-turns' edits
    let fileResult;
    if (turn.role === "user") {
      fileResult = this.checkpoints.undoFromUserTurn(turnIndex);
    } else {
      // Find previous user turn
      let userIdx = turnIndex;
      for (let i = turnIndex; i >= 0; i--) {
        if (this.turns[i]?.role === "user") {
          userIdx = i;
          break;
        }
      }
      fileResult = this.checkpoints.undoAfterUserTurn(userIdx);
    }
    this.postCheckpointState();
    if (!opts?.quiet) {
      const bits = [
        `${fileResult.checkpointsUndone} checkpoint(s)`,
        fileResult.restored.length
          ? `${fileResult.restored.length} restored`
          : "",
        fileResult.removed.length
          ? `${fileResult.removed.length} deleted`
          : "",
      ].filter(Boolean);
      this.notify({
        variant: fileResult.checkpointsUndone ? "success" : "info",
        title: "Code rewound",
        message: bits.join(" · ") || "No agent file edits after this point",
      });
      this.postSystemNotice(
        `Code rewound · ${bits.join(" · ") || "nothing to restore"}`,
        fileResult.checkpointsUndone ? "success" : "info"
      );
    }
  }

  /**
   * New session with turns [0..turnIndex] inclusive; optionally files already rewound.
   */
  async forkConversationAt(
    turnIndex: number,
    opts?: { restoreFiles?: boolean }
  ): Promise<void> {
    await this.persistCurrentIfNeeded();
    const keptTurns = this.turns.slice(0, turnIndex + 1).map((t) => ({
      ...t,
      images: t.images?.map((img) => ({ ...img })),
      tools: t.tools ? [...t.tools] : undefined,
      timeline: t.timeline ? [...t.timeline] : undefined,
    }));
    const keepUsers = countUserTurns(keptTurns);
    const keptApi = truncateApiMessagesToUserTurns(
      this.messages,
      keepUsers
    ) as ChatMessage[];

    const baseTitle =
      this.session?.title && this.session.title !== "Untitled"
        ? this.session.title
        : "Chat";
    const fork = await this.sessions.create(`${baseTitle} (fork)`);
    fork.turns = keptTurns;
    fork.apiMessages = keptApi;
    fork.systemPrompt = this.sessionSystemPrompt;
    await this.sessions.save(fork);

    // Switch to fork
    this.session = fork;
    this.messages = [...keptApi];
    this.turns = [...keptTurns];
    this.sessionSystemPrompt = fork.systemPrompt;
    await this.sessions.setActiveId(fork.id);

    // Checkpoints for later turns should not apply to fork history UX —
    // if restoreFiles, already done by caller. Drop later checkpoints when
    // forking without code rewind so stack matches truncated history loosely.
    if (opts?.restoreFiles) {
      // already restored
    } else {
      // Keep stack as-is (files unchanged). Later undo still works for later cps.
    }

    this.post({
      type: "sessionLoaded",
      sessionId: fork.id,
      title: fork.title,
      turns: fork.turns,
    });
    this.postSessionState(true);
    await this.postHistory(true);
    this.postCheckpointState();
    this.refreshTokenEstimateForLoadedSession();
    this.postContextStatus(true);

    this.notify({
      variant: "success",
      title: "Forked conversation",
      message: `New session with ${keptTurns.length} turn(s) · files unchanged`,
    });
  }

  /**
   * Drop turns from turnIndex onward (UI + API history).
   * Optionally undo file checkpoints for removed assistant turns.
   */
  async rewindToTurnIndex(
    turnIndex: number,
    opts?: { restoreFiles?: boolean; confirm?: boolean; quiet?: boolean }
  ): Promise<void> {
    if (this.abort) {
      this.notify({
        variant: "warning",
        title: "Agent running",
        message: "Stop the agent before rewinding",
      });
      return;
    }
    if (!Number.isFinite(turnIndex) || turnIndex < 0) {
      return;
    }
    if (turnIndex >= this.turns.length) {
      this.notify({
        variant: "info",
        title: "Nothing to rewind",
        message: "Already at end of conversation",
      });
      return;
    }

    const removed = this.turns.slice(turnIndex);
    const removedUsers = removed.filter((t) => t.role === "user").length;
    const removedAssistants = removed.filter(
      (t) => t.role === "assistant"
    ).length;
    const previewRaw =
      removed.find((t) => t.role === "user")?.content ||
      removed[0]?.content ||
      "";
    const preview = previewRaw.replace(/\s+/g, " ").slice(0, 100);

    if (opts?.confirm !== false) {
      const action = await this.notifyChoice({
        variant: "warning",
        title: "Rewind to here?",
        message:
          `This prompt and everything after will be removed` +
          ` (${removedUsers} user · ${removedAssistants} assistant).` +
          (opts?.restoreFiles !== false
            ? `\nAgent file edits after this point will be fully restored.`
            : "") +
          (preview
            ? `\n\n“${preview}${previewRaw.length > 100 ? "…" : ""}”`
            : "") +
          `\n\nManual edits and terminal side-effects are not reverted.`,
        actions: [
          { id: "rewind", label: "Rewind", primary: true },
          { id: "cancel", label: "Cancel" },
        ],
      });
      if (action !== "rewind") {
        return;
      }
    }

    // Restore agent file edits first (before mutating turn lists)
    let filesRestored = 0;
    let filesRemoved = 0;
    let cpUndone = 0;
    if (opts?.restoreFiles !== false) {
      const fileResult =
        turnIndex <= 0
          ? this.checkpoints.undoAll()
          : this.checkpoints.undoFromUserTurn(
              turnIndex,
              removedAssistants
            );
      filesRestored = fileResult.restored.length;
      filesRemoved = fileResult.removed.length;
      cpUndone = fileResult.checkpointsUndone;
    } else {
      this.checkpoints.abandonTurn();
    }
    this.postCheckpointState();

    const kept = this.turns.slice(0, turnIndex);
    const keepUsers = countUserTurns(kept);
    this.turns = kept;
    this.messages = truncateApiMessagesToUserTurns(
      this.messages,
      keepUsers
    ) as ChatMessage[];

    if (this.session) {
      this.session.turns = [...this.turns];
      this.session.apiMessages = [...this.messages];
      await this.sessions.save(this.session);
      this.postSessionState();
      await this.postHistory();
    }

    this.post({
      type: "conversationRewound",
      turns: this.turns,
      sessionId: this.session?.id,
      title: this.session?.title,
    });

    if (!opts?.quiet) {
      const bits = [
        `kept ${this.turns.length} turn(s)`,
        `removed ${removedUsers} prompt(s)`,
      ];
      if (cpUndone > 0 || filesRestored || filesRemoved) {
        bits.push(
          `${cpUndone} checkpoint(s)` +
            (filesRestored ? ` · ${filesRestored} restored` : "") +
            (filesRemoved ? ` · ${filesRemoved} deleted` : "")
        );
      } else if (opts?.restoreFiles !== false) {
        bits.push("no file changes to restore");
      }
      this.postSystemNotice(`Rewound · ${bits.join(" · ")}`, "success");
      this.notify({
        variant: "success",
        title: "Rewound",
        message: bits.join(" · "),
      });
    }
  }

  /** Drop the last N user turns (and their following assistant turns). */
  async rewindLastUserTurns(
    n: number,
    opts?: { restoreFiles?: boolean; confirm?: boolean }
  ): Promise<void> {
    if (n < 1) {
      return;
    }
    let users = 0;
    let cut = this.turns.length;
    for (let i = this.turns.length - 1; i >= 0; i--) {
      if (this.turns[i]?.role === "user") {
        users += 1;
        cut = i;
        if (users >= n) {
          break;
        }
      }
    }
    if (users === 0) {
      this.notify({
        variant: "info",
        title: "Nothing to rewind",
        message: "No user turns yet",
      });
      return;
    }
    await this.rewindToTurnIndex(cut, {
      restoreFiles: opts?.restoreFiles,
      confirm: opts?.confirm,
    });
  }

  async rewindAll(opts?: {
    restoreFiles?: boolean;
    confirm?: boolean;
  }): Promise<void> {
    if (this.turns.length === 0 && this.messages.length === 0) {
      this.notify({
        variant: "info",
        title: "Already empty",
        message: "Conversation has no turns",
      });
      return;
    }
    await this.rewindToTurnIndex(0, {
      restoreFiles: opts?.restoreFiles,
      confirm: opts?.confirm !== false,
    });
  }

  /**
   * Undo file writes from the last agent turn (checkpoint).
   */
  async undoLastEdits(): Promise<void> {
    if (this.abort) {
      this.notify({
        variant: "warning",
        title: "Agent running",
        message: "Stop the agent before undoing edits",
      });
      return;
    }
    if (!this.checkpoints.canUndo()) {
      this.notify({
        variant: "info",
        title: "Nothing to undo",
        message: "No agent edit checkpoints left",
      });
      this.postCheckpointState();
      return;
    }
    const peek = this.checkpoints.peek();
    const n = peek?.files.length ?? 0;
    const files = peek?.files.map((f) => f.rel).join(", ") || "";
    const action = await this.notifyChoice({
      variant: "warning",
      title: "Undo last edits?",
      message:
        `${n} file${n === 1 ? "" : "s"}` + (files ? `: ${files}` : ""),
      actions: [
        { id: "undo", label: "Undo", primary: true },
        { id: "cancel", label: "Cancel" },
      ],
    });
    if (action !== "undo") {
      return;
    }
    const result = this.checkpoints.undoLast();
    this.postCheckpointState();
    const parts: string[] = [];
    if (result.restored.length) {
      parts.push(`restored: ${result.restored.join(", ")}`);
    }
    if (result.removed.length) {
      parts.push(`removed new: ${result.removed.join(", ")}`);
    }
    if (result.errors.length) {
      parts.push(`errors: ${result.errors.join("; ")}`);
    }
    const message = parts.length
      ? parts.join(" · ")
      : "No file changes";
    this.notify({
      variant: result.ok ? "success" : "error",
      title: "Undo complete",
      message,
    });
  }

  private rejectAllConfirms(): void {
    for (const [id, p] of this.pendingConfirms) {
      p.resolve(false);
      this.post({ type: "toolConfirmClear", requestId: id });
    }
    this.pendingConfirms.clear();
  }

  private async onMessage(msg: WebviewToHost): Promise<void> {
    switch (msg.type) {
      case "ready":
        // Webview document is fresh — must re-send all UI state even if payload unchanged
        this.invalidateUiPayloadCache();
        this.oauthReadyAt = Date.now();
        await this.ensureSession();
        this.postSlashCatalog();
        this.postSkillsStatus();
        await this.pushState();
        if (this.turns.length > 0 && this.session) {
          this.post({
            type: "sessionLoaded",
            sessionId: this.session.id,
            title: this.session.title,
            turns: this.turns,
          });
        }
        // Resume notices after webview can display them
        this.flushResumeNotice();
        this.postSubagentStatus(true);
        break;
      case "saveToken":
        await this.tokenStore.setToken(msg.token);
        await this.pushState();
        break;
      case "oauthLogin":
        // Guard against accidental activation when the webview first focuses
        if (Date.now() - this.oauthReadyAt < 800) {
          console.log(
            "[GrokCode] Ignoring oauthLogin during webview bootstrap"
          );
          break;
        }
        await this.loginWithBrowser();
        break;
      case "deviceLogin":
        if (Date.now() - this.oauthReadyAt < 800) {
          console.log(
            "[GrokCode] Ignoring deviceLogin during webview bootstrap"
          );
          break;
        }
        await this.loginWithDeviceCode();
        break;
      case "deviceLoginCancel":
        this.cancelOAuth();
        this.post({
          type: "deviceLoginStatus",
          message: "Cancelled",
          done: true,
          ok: false,
        });
        break;
      case "toastAction": {
        const waiter = this.toastActionWaiters.get(msg.toastId);
        if (waiter) {
          this.toastActionWaiters.delete(msg.toastId);
          waiter.resolve(msg.actionId);
        }
        this.notifyDismiss(msg.toastId);
        break;
      }
      case "mcpReload":
        await vscode.commands.executeCommand("grokcode.mcpReload");
        break;
      case "mcpOpenConfig":
        await vscode.commands.executeCommand("grokcode.mcpOpenConfig");
        break;
      case "mcpRefreshStatus":
        this.postMcpStatus();
        break;
      case "skillsRefresh":
        this.postSkillsStatus();
        break;
      case "pluginsRefresh":
        this.postPluginsStatus();
        break;
      case "pluginsReload":
        await this.reloadPluginsAndIntegrations();
        this.notify({
          variant: "success",
          title: "Plugins",
          message: "Reloaded plugins, skills, and MCP",
        });
        break;
      case "pluginsOpenFolder": {
        const dir = userPluginsDir();
        try {
          fs.mkdirSync(dir, { recursive: true });
          await vscode.commands.executeCommand(
            "revealFileInOS",
            vscode.Uri.file(dir)
          );
        } catch (e) {
          this.notify({
            variant: "error",
            title: "Open plugins folder",
            message: e instanceof Error ? e.message : String(e),
          });
        }
        break;
      }
      case "pluginsSetEnabled": {
        setPluginEnabled(String(msg.name || ""), Boolean(msg.enabled));
        await this.reloadPluginsAndIntegrations();
        break;
      }
      case "pluginsSetTrusted": {
        setPluginTrusted(String(msg.name || ""), Boolean(msg.trusted));
        await this.reloadPluginsAndIntegrations();
        break;
      }
      case "pluginsInstall": {
        this.notify({
          variant: "loading",
          title: "Installing plugin",
          message: String(msg.source || "").slice(0, 80),
          id: "plugin-install",
          durationMs: 0,
        });
        try {
          const r = await installPlugin(String(msg.source || ""), {
            trust: msg.trust !== false,
          });
          this.notifyUpdate("plugin-install", {
            variant: r.ok ? "success" : "error",
            title: r.ok ? "Plugin installed" : "Install failed",
            message: r.message,
            durationMs: 5000,
          });
          if (r.ok) {
            await this.reloadPluginsAndIntegrations();
          }
        } catch (e) {
          this.notifyUpdate("plugin-install", {
            variant: "error",
            title: "Install failed",
            message: e instanceof Error ? e.message : String(e),
            durationMs: 6000,
          });
        }
        break;
      }
      case "pluginsUninstall": {
        const r = uninstallPlugin(String(msg.name || ""));
        this.notify({
          variant: r.ok ? "success" : "error",
          title: "Uninstall",
          message: r.message,
        });
        await this.reloadPluginsAndIntegrations();
        break;
      }
      case "pluginsInstallMarketplace": {
        this.notify({
          variant: "loading",
          title: "Installing from marketplace",
          message: String(msg.name || ""),
          id: "plugin-mkt-install",
          durationMs: 0,
        });
        try {
          const r = await installMarketplacePlugin({
            name: String(msg.name || ""),
            source: (msg.source || {}) as {
              source?: string;
              type?: string;
              url?: string;
              sha?: string;
              path?: string;
            },
            marketplaceRoot: msg.marketplaceRoot,
            trust: true,
          });
          this.notifyUpdate("plugin-mkt-install", {
            variant: r.ok ? "success" : "error",
            title: r.ok ? "Installed" : "Install failed",
            message: r.message,
            durationMs: 5000,
          });
          if (r.ok) {
            await this.reloadPluginsAndIntegrations();
          }
        } catch (e) {
          this.notifyUpdate("plugin-mkt-install", {
            variant: "error",
            title: "Install failed",
            message: e instanceof Error ? e.message : String(e),
            durationMs: 6000,
          });
        }
        break;
      }
      case "pluginsRefreshMarketplace": {
        const r = await refreshMarketplaceCaches();
        this.notify({
          variant: r.ok ? "success" : "warning",
          title: "Marketplace",
          message: r.message,
        });
        this.postPluginsStatus();
        break;
      }
      case "setPlanMode":
        this.setPlanMode(Boolean(msg.active));
        break;
      case "planReviewResult": {
        const pending = this.pendingPlanReviews.get(msg.requestId);
        if (pending) {
          this.pendingPlanReviews.delete(msg.requestId);
          pending.resolve({
            action: msg.action,
            feedback: msg.feedback,
          });
        }
        this.post({ type: "planReviewClear", requestId: msg.requestId });
        break;
      }
      case "askUserResult": {
        const pending = this.pendingAskUsers.get(msg.requestId);
        if (pending) {
          this.pendingAskUsers.delete(msg.requestId);
          pending.resolve({
            selectedIds: msg.selectedIds,
            freeText: msg.freeText,
            cancelled: msg.cancelled,
          });
        }
        this.post({ type: "askUserClear", requestId: msg.requestId });
        break;
      }
      case "skillsOpenFolder": {
        const root = this.context.workspaceRoot();
        const dir = root
          ? path.join(root, ".grok", "skills")
          : path.join(os.homedir(), ".grok", "skills");
        try {
          fs.mkdirSync(dir, { recursive: true });
          await vscode.commands.executeCommand(
            "revealFileInOS",
            vscode.Uri.file(dir)
          );
        } catch (e) {
          this.notify({
            variant: "error",
            title: "Open skills folder",
            message: e instanceof Error ? e.message : String(e),
          });
        }
        break;
      }
      case "skillsOpenPath": {
        const p = String(msg.path || "").trim();
        if (!p || !fs.existsSync(p)) {
          this.notify({
            variant: "warning",
            title: "Skill not found",
            message: p || "(empty path)",
          });
          break;
        }
        try {
          const doc = await vscode.workspace.openTextDocument(
            vscode.Uri.file(p)
          );
          await vscode.window.showTextDocument(doc, { preview: true });
        } catch (e) {
          this.notify({
            variant: "error",
            title: "Open skill",
            message: e instanceof Error ? e.message : String(e),
          });
        }
        break;
      }
      case "signOut":
      case "switchAccount":
        // Sign out only — show login screen. User must click "Sign in with Grok".
        await this.signOut();
        break;
      case "setProxy":
        await vscode.commands.executeCommand("grokcode.setProxy");
        break;
      case "openConfigFolder":
        await vscode.commands.executeCommand("grokcode.openConfigFolder");
        break;
      case "send":
        await this.handleSend(msg.text, msg.images, msg.clientId);
        break;
      case "mentionQuery": {
        const items = await searchMentions(msg.query || "", 14);
        this.post({
          type: "mentionResults",
          requestId: msg.requestId,
          items,
        });
        break;
      }
      case "pinMention": {
        if (msg.kind === "special" && msg.special) {
          this.context.addSpecial(msg.special);
        } else if (msg.path) {
          const uri = vscode.Uri.file(msg.path);
          if (msg.kind === "folder") {
            this.context.addFolder(uri);
          } else {
            this.context.addFile(uri);
          }
        } else if (msg.insert) {
          this.context.pinPathMention(msg.insert);
        }
        this.postChips();
        break;
      }
      case "cancel":
        this.abort?.abort();
        this.abort = undefined;
        getSubagentRegistry().cancelAll(this.session?.id);
        this.rejectAllConfirms();
        this.rejectAllPlanReviews();
        this.rejectAllAskUsers();
        this.postSubagentStatus(true);
        this.post({ type: "status", busy: false });
        break;
      case "cancelSubagent": {
        const id = String(msg.id || "").trim();
        if (id) {
          const { cancelSubagent } = await import("../subagents/runner");
          cancelSubagent(id);
          this.postSubagentStatus(true);
        }
        break;
      }
      case "cancelAllSubagents": {
        const n = getSubagentRegistry().cancelAll(this.session?.id);
        this.postSubagentStatus(true);
        if (n > 0) {
          this.notify({
            variant: "info",
            title: "Subagents",
            message: `Cancelled ${n} worker(s)`,
          });
        }
        break;
      }
      case "newChat":
        await this.newChat();
        break;
      case "compactHistory":
        await this.compactHistory();
        break;
      case "undoLastEdits":
        await this.undoLastEdits();
        break;
      case "rewindToTurn":
        await this.rewindToTurnIndex(Number(msg.turnIndex), {
          restoreFiles: msg.restoreFiles !== false,
          confirm: true,
        });
        break;
      case "rewindLast":
        await this.rewindLastUserTurns(
          Math.max(1, Math.floor(Number(msg.userTurns) || 1)),
          {
            restoreFiles: msg.restoreFiles !== false,
            confirm: (Number(msg.userTurns) || 1) > 1,
          }
        );
        break;
      case "removeChip":
        this.context.removeChip(msg.id);
        this.postChips();
        break;
      case "toggleChip":
        this.context.toggleChip(msg.id);
        this.postChips();
        break;
      case "pickFiles": {
        if (
          vscode.workspace
            .getConfiguration("grokcode")
            .get<boolean>("doNotLinkFiles", false)
        ) {
          this.notify({
            variant: "warning",
            title: "File linking off",
            message: "“Do not link files” is enabled in settings",
          });
          break;
        }
        // Let the webview click settle so the native dialog gets focus (esp. Windows)
        await new Promise((r) => setTimeout(r, 40));
        const uris = await vscode.window.showOpenDialog({
          canSelectMany: true,
          canSelectFiles: true,
          canSelectFolders: true,
          openLabel: "Add to GrokCode",
          title: "Add files or folders to GrokCode context",
          defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
        });
        if (!uris?.length) {
          break;
        }
        const result = await this.attachUrisFromPicker(uris);
        this.postChips(true);
        if (result.images.length) {
          this.post({
            type: "imagesPicked",
            images: result.images,
          });
        }
        const bits: string[] = [];
        if (result.files > 0) {
          bits.push(`${result.files} path(s)`);
        }
        if (result.docs > 0) {
          bits.push(`${result.docs} document(s)`);
        }
        if (result.images.length > 0) {
          bits.push(`${result.images.length} image(s)`);
        }
        if (result.skipped > 0) {
          bits.push(`${result.skipped} skipped`);
        }
        this.notify({
          variant:
            bits.length > 0 && result.skipped < uris.length
              ? "success"
              : "warning",
          title: bits.length > 0 ? "Attached" : "Nothing attached",
          message:
            bits.length > 0 ? bits.join(", ") : "No usable files selected",
        });
        break;
      }
      case "setModel": {
        const model = msg.model.trim();
        if (!model) {
          return;
        }
        await vscode.workspace
          .getConfiguration("grokcode")
          .update("model", model, vscode.ConfigurationTarget.Global);
        await this.pushState();
        break;
      }
      case "setEffort": {
        const effort = msg.effort.trim();
        await vscode.workspace
          .getConfiguration("grokcode")
          .update(
            "reasoningEffort",
            effort,
            vscode.ConfigurationTarget.Global
          );
        await this.pushState();
        break;
      }
      case "setDoNotLinkFiles": {
        await vscode.workspace
          .getConfiguration("grokcode")
          .update(
            "doNotLinkFiles",
            Boolean(msg.value),
            vscode.ConfigurationTarget.Global
          );
        if (msg.value) {
          this.context.clear();
        }
        await this.pushState();
        break;
      }
      case "setPermission": {
        const key = msg.key;
        const boolKeys: Array<keyof PermissionsConfig> = [
          "toolsEnabled",
          "allowRead",
          "allowWrite",
          "confirmWrite",
          "allowTerminal",
          "confirmTerminal",
          "terminalBlockDefaults",
        ];
        const listKeys: Array<keyof PermissionsConfig> = [
          "allowedTools",
          "allowedShell",
          "allowedMcp",
        ];
        const patch: Partial<PermissionsConfig> = {};
        if (key === "maxSteps") {
          patch.maxSteps = Math.max(1, Math.min(192, Number(msg.value) || 192));
        } else if (listKeys.includes(key)) {
          const raw = Array.isArray(msg.value) ? msg.value : [];
          const list = raw
            .map((s) => String(s).trim())
            .filter(Boolean)
            .slice(0, 200);
          if (key === "allowedTools") {
            patch.allowedTools = list;
          } else if (key === "allowedShell") {
            patch.allowedShell = list;
          } else if (key === "allowedMcp") {
            patch.allowedMcp = list;
          }
        } else if (boolKeys.includes(key)) {
          (patch as Record<string, boolean>)[key] = Boolean(msg.value);
        } else {
          break;
        }
        const next = savePermissions(patch);
        this.post({ type: "permissions", permissions: next });
        this.postPermissionMode();
        break;
      }
      case "toolConfirmResult": {
        const pending = this.pendingConfirms.get(msg.requestId);
        if (!pending) {
          break;
        }
        this.pendingConfirms.delete(msg.requestId);
        if (msg.always && msg.allowed) {
          const pat = (pending.alwaysPattern || "").trim();
          const list = pending.alwaysList;
          const cur = loadPermissions();
          if (list === "shell" && pat) {
            const allowedShell = [...(cur.allowedShell || [])];
            if (!allowedShell.includes(pat)) {
              allowedShell.push(pat);
            }
            savePermissions({ allowedShell });
          } else if (list === "mcp" && pat) {
            const allowedMcp = [...(cur.allowedMcp || [])];
            if (!allowedMcp.includes(pat)) {
              allowedMcp.push(pat);
            }
            savePermissions({ allowedMcp });
          } else if (pat) {
            const allowedTools = [...(cur.allowedTools || [])];
            if (!allowedTools.includes(pat)) {
              allowedTools.push(pat);
            }
            savePermissions({ allowedTools });
          } else if (pending.kind === "terminal") {
            // Legacy fallback
            savePermissions({ confirmTerminal: false });
          } else {
            savePermissions({
              permissionMode: "acceptEdits",
              confirmWrite: false,
            });
          }
          this.post({
            type: "permissions",
            permissions: loadPermissions(),
          });
          this.postPermissionMode();
        }
        pending.resolve(Boolean(msg.allowed));
        break;
      }
      case "messageAction": {
        await this.handleMessageAction(
          msg.action,
          Number(msg.turnIndex)
        );
        break;
      }
      case "setPermissionMode": {
        const mode = normalizePermissionMode(msg.mode);
        const next = savePermissions({ permissionMode: mode });
        // Sync plan mode toggle with permission mode
        if (mode === "plan") {
          this.setPlanMode(true, { quiet: true });
        } else if (this.planMode) {
          this.setPlanMode(false, { quiet: true });
        }
        this.post({ type: "permissions", permissions: next });
        this.postPermissionMode();
        this.notify({
          variant: "success",
          title: "Permission mode",
          message: PERMISSION_MODE_INFO.find((m) => m.id === mode)?.label || mode,
        });
        break;
      }
      case "applyCode": {
        const result = await applyCode({
          mode: msg.mode,
          content: msg.content || "",
          path: msg.path,
        });
        this.post({
          type: "applyResult",
          ok: result.ok,
          message: result.message,
          path: result.path,
        });
        this.notify({
          variant: result.ok ? "success" : "error",
          title: result.ok ? "Applied" : "Apply failed",
          message: result.message,
        });
        break;
      }
      case "previewDiff": {
        const filePath = (msg.path || "").trim();
        if (!filePath) {
          this.post({
            type: "applyResult",
            ok: false,
            message: "No path for diff",
          });
          break;
        }
        try {
          const info = readForDiff(filePath);
          await openNativeDiff({
            relPath: info.rel || filePath,
            absPath: info.exists ? info.abs : undefined,
            original: info.content,
            proposed: msg.content || "",
            languageId: languageIdFromPath(filePath),
          });
          // Compact in-chat hunk (same as tool cards)
          const { simpleUnifiedDiff } = await import(
            "../editor/codeActions"
          );
          const unified = info.exists
            ? simpleUnifiedDiff(info.content, msg.content || "")
            : simpleUnifiedDiff("", msg.content || "");
          this.post({
            type: "diffPreview",
            path: info.rel || filePath,
            diff: unified || "(no differences)",
            exists: info.exists,
          });
        } catch (e) {
          this.post({
            type: "applyResult",
            ok: false,
            message: e instanceof Error ? e.message : String(e),
          });
        }
        break;
      }
      case "openPath": {
        const result = await openWorkspacePath({
          path: msg.path,
          line: msg.line,
          column: msg.column,
        });
        if (!result.ok) {
          this.notify({
            variant: "warning",
            title: "Open path",
            message: result.message,
          });
        }
        break;
      }
      case "loadProfile": {
        await this.pushProfile();
        break;
      }
      case "listHistory":
        await this.postHistory();
        break;
      case "openSession":
        await this.openSession(msg.id);
        break;
      case "deleteSession":
        await this.sessions.delete(msg.id);
        if (this.session?.id === msg.id) {
          await this.newChat();
        } else {
          await this.postHistory();
        }
        break;
      case "renameSession": {
        await this.sessions.rename(msg.id, msg.title);
        if (this.session?.id === msg.id) {
          this.session.title = msg.title.trim() || "Untitled";
          this.postSessionState();
        }
        await this.postHistory();
        break;
      }
    }
  }

  private async openSession(id: string): Promise<void> {
    this.abort?.abort();
    this.abort = undefined;
    // Save previous session runtime before switch
    await this.persistCurrentIfNeeded();

    const session = this.sessions.get(id);
    if (!session) {
      this.post({ type: "error", message: "Session not found" });
      return;
    }

    this.session = session;
    this.messages = [...session.apiMessages];
    this.turns = [...session.turns];
    this.sessionSystemPrompt = session.systemPrompt;
    await this.sessions.setActiveId(session.id);
    this.context.clear();
    this.agentStep = 0;
    this.agentMaxSteps = loadPermissions().maxSteps;
    // Peak is per-session — reset and recompute so topbar matches this chat
    this.refreshTokenEstimateForLoadedSession();

    // Restore checkpoints / plan / interrupted-run for this session
    await this.restoreSessionRuntime(session.id);

    this.post({
      type: "sessionLoaded",
      sessionId: session.id,
      title: session.title,
      turns: session.turns,
    });
    this.postSessionState();
    this.postContextStatus(true);
    this.postChips();
    this.post({ type: "status", busy: false });
    this.post({ type: "planModeState", active: this.planMode });
    await this.postHistory();
  }

  /**
   * Rebuild context-usage topbar for the currently loaded session.
   * Always replaces the previous session's high-water mark.
   */
  private refreshTokenEstimateForLoadedSession(): void {
    const model = vscode.workspace
      .getConfiguration("grokcode")
      .get<string>("model", "grok-4.5");
    this.tokenTracker.setModel(model);
    this.tokenTracker.reset();
    const perms = loadPermissions();
    // Rough tool-schema overhead when tools are enabled (matches live turns)
    const oh =
      perms.toolsEnabled !== false
        ? estimateToolDefsOverhead(Math.min(16, Math.max(4, 8)))
        : 0;
    this.tokenTracker.setToolOverhead(oh);
    const msgs: ChatMessage[] = [
      ...(this.sessionSystemPrompt
        ? [{ role: "system" as const, content: this.sessionSystemPrompt }]
        : []),
      ...this.messages,
    ];
    this.tokenTracker.loadSessionMessages(msgs);
  }

  private async handleSend(
    text: string,
    images?: ImageAttachment[],
    clientId?: string
  ): Promise<void> {
    const trimmed = text.trim();
    const imageList = (images || []).filter((img) => img?.dataUrl);
    if (!trimmed && !imageList.length) {
      return;
    }

    // Built-in slash commands (entire line is `/cmd …`) — not sent to the model
    let activeSkill: SkillInfo | undefined;
    let skillArgs = "";
    let sendText = trimmed;
    if (!imageList.length && trimmed.startsWith("/")) {
      const handled = await this.handleSlash(trimmed, clientId);
      if (handled) {
        return;
      }
      // Skill slash: /review-pr args → activate skill + model turn
      const skillHit = parseSkillSlash(trimmed, this.getWorkspaceSkills());
      if (skillHit) {
        activeSkill = skillHit.skill;
        skillArgs = skillHit.args;
        sendText =
          skillArgs ||
          `Execute skill /${activeSkill.name} and follow its instructions.`;
      }
    }

    // Auto-match skill from natural language (when not slash-only)
    if (!activeSkill && sendText && !imageList.length) {
      const auto = matchSkillForPrompt(sendText, this.getWorkspaceSkills());
      if (auto) {
        activeSkill = auto;
        skillArgs = "";
      }
    }

    const token = await this.tokenStore.getToken();
    if (!token) {
      if (clientId) {
        this.post({ type: "userMessageClear", clientId });
      }
      this.post({ type: "status", busy: false });
      this.post({ type: "authState", signedIn: false });
      return;
    }

    const userId = `u-${++this.msgSeq}`;
    const assistantId = `a-${++this.msgSeq}`;
    // UI shows original slash when skill-invoked; API gets actionable text
    const apiUserText = activeSkill
      ? skillArgs
        ? `/${activeSkill.name} ${skillArgs}`
        : sendText
      : sendText;
    const userContent = buildUserMessageContent(apiUserText, imageList);
    const displayText =
      (activeSkill
        ? `/${activeSkill.name}${skillArgs ? " " + skillArgs : ""}`
        : trimmed) ||
      (imageList.length
        ? `Analyze ${imageList.length} image${imageList.length === 1 ? "" : "s"}`
        : "");

    const uiImages = imageList.slice(0, IMAGE_LIMITS.maxImages).map((img) => ({
      name: img.name,
      dataUrl: img.dataUrl,
    }));

    await this.ensureSession();

    // Pin @file / @folder / @git / @problems from the typed message
    if (sendText) {
      this.context.applyTextMentions(sendText);
    }
    if (activeSkill) {
      this.postSystemNotice(
        `Skill /${activeSkill.name} (${activeSkill.source})` +
          (skillArgs ? `\nArgs: ${skillArgs}` : " · auto/slash activated"),
        "info"
      );
    }

    // Abort controller early so compact LLM call can be cancelled with Stop
    if (this.abort) {
      this.abort.abort();
    }
    this.rejectAllConfirms();
    this.abort = new AbortController();
    this.lastAssistantReasoning = "";

    this.turns.push({
      role: "user",
      content: displayText,
      images: uiImages.length
        ? uiImages.map((img) => ({
            name: img.name,
            dataUrl: img.dataUrl,
          }))
        : undefined,
    });
    const userTurnIndex = this.turns.length - 1;

    // Persist user turn immediately so reload restores the prompt even mid-run
    if (this.session) {
      this.session.turns = [...this.turns];
      this.session.apiMessages = [...this.messages];
      this.session.systemPrompt = this.sessionSystemPrompt;
      await this.sessions.save(this.session);
    }
    this.persistSessionRuntime({
      agentRunning: true,
      runLabel: displayText.slice(0, 120),
    });

    // Confirm / reconcile optimistic bubble immediately (before heavy prep)
    this.post({
      type: "userMessage",
      id: userId,
      text: displayText,
      images: uiImages.length ? uiImages : undefined,
      clientId,
      turnIndex: userTurnIndex,
    });
    this.post({ type: "status", busy: true });

    // Live system + history budget (may take time — UI already shows user msg)
    // Project GROK.md + skills catalog always; active skill body for this turn
    const systemPrompt = await this.buildClaudeStyleSystemPrompt({
      activeSkill,
      skillArgs: skillArgs || undefined,
    });
    await this.applyHistoryBudget({
      quiet: false,
      pendingUserText: sendText,
    });

    this.post({ type: "assistantStart", id: assistantId });

    const config = vscode.workspace.getConfiguration("grokcode");
    const model = config.get<string>("model", "grok-4.5");
    const baseUrl = config.get<string>("baseUrl", "https://api.x.ai/v1");
    const reasoningEffort = config.get<string>("reasoningEffort", "medium");
    const perms = loadPermissions();
    const modeFlags = flagsForPermissionMode(perms.permissionMode || "manual");
    // Plan permission mode forces plan mode for this turn (and persists toggle)
    if (modeFlags.planMode && !this.planMode) {
      this.setPlanMode(true, { quiet: true });
    }
    const effectivePlanMode = this.planMode || modeFlags.planMode;
    this.tokenTracker.setModel(model);
    this.agentMaxSteps = perms.maxSteps;
    this.agentStep = 0;

    // B1: intent-selected tool packs (core+edit default; git/terminal/web on demand)
    const webEnabled =
      config.get<boolean>("webSearch.enabled", true) !== false;
    const subEnabled =
      config.get<boolean>("subagents.enabled", true) !== false;
    const toolSel = selectTools({
      userText: sendText || trimmed,
      allowRead: perms.allowRead,
      allowWrite: effectivePlanMode ? false : perms.allowWrite,
      allowTerminal: effectivePlanMode ? false : perms.allowTerminal,
      allowWeb: webEnabled,
      planMode: effectivePlanMode,
      allowSubagents: subEnabled && !effectivePlanMode,
    });
    // MCP tools from connected servers
    const mcpEnabled =
      config.get<boolean>("mcp.enabled", true) !== false;
    const mcpTools =
      perms.toolsEnabled && mcpEnabled
        ? getMcpManager().getToolDefinitions()
        : [];

    // API prompt_tokens includes tool schemas — local message counts do not.
    // Match them so preflight ≈ first usage and the bar does not thrash.
    const toolCount =
      perms.toolsEnabled && toolSel.tools?.length
        ? toolSel.tools.length + mcpTools.length
        : 0;
    this.tokenTracker.setToolOverhead(
      toolCount > 0 ? estimateToolDefsOverhead(toolCount) : 0
    );

    const history: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      ...this.messages,
      { role: "user", content: userContent },
    ];
    // Preflight (local + tool overhead) until first usage arrives
    this.tokenTracker.recomputeFromMessages(history);
    this.postContextStatus(true);

    // Track last tool id for attach confirm to the right card
    let lastToolId = "";
    /** Collect tools for session restore */
    const sessionTools: import("../sessions/sessionStore").SessionToolEvent[] =
      [];

    this.checkpoints.beginTurn("agent", {
      afterUserTurnIndex: userTurnIndex,
    });
    try {
      let authToken = token;
      const makeConfirm =
        (prefix: string) =>
        async (req: import("../tools/confirm").ConfirmRequest) => {
          const requestId = `cf-${++this.confirmSeq}`;
          return new Promise<boolean>((resolve) => {
            this.pendingConfirms.set(requestId, {
              resolve,
              kind: req.kind,
              alwaysPattern: req.alwaysPattern,
              alwaysList: req.alwaysList,
            });
            this.post({
              type: "toolConfirm",
              requestId,
              messageId: assistantId,
              toolId: lastToolId,
              kind: req.kind as "write" | "edit" | "terminal" | "mcp" | "tool",
              tool: req.tool,
              title: req.title,
              target: req.target,
              detail: prefix + req.detail,
              offerAlways: req.offerAlways !== false,
            });
            this.abort?.signal.addEventListener(
              "abort",
              () => {
                if (this.pendingConfirms.has(requestId)) {
                  this.pendingConfirms.delete(requestId);
                  resolve(false);
                }
              },
              { once: true }
            );
          });
        };

      const makeSubagentHost = (): SubagentHostContext => ({
        baseUrl,
        token: authToken,
        model,
        reasoningEffort: reasoningEffort || undefined,
        signal: this.abort?.signal,
        sessionId: this.session?.id,
        depth: 0,
        allowRead: perms.allowRead,
        allowWrite: effectivePlanMode ? false : perms.allowWrite,
        allowTerminal: effectivePlanMode ? false : perms.allowTerminal,
        confirmWrite: modeFlags.confirmWrite,
        confirmTerminal: modeFlags.confirmTerminal,
        onAskUser: (req) => this.waitAskUser(req),
        onBeforeWrite: (info) => {
          this.checkpoints.recordBeforeWrite(
            info.abs,
            info.rel,
            info.previousContent
          );
          this.persistSessionRuntime({ agentRunning: true });
        },
        confirm: makeConfirm("[subagent] "),
        onSubagentEvent: (ev) => {
          this.postSubagentStatus();
          if (ev.phase === "start") {
            this.post({
              type: "toolStart",
              messageId: assistantId,
              toolId: `sa-${ev.id}`,
              name: "subagent",
              args: { id: ev.id, description: ev.summary },
            });
          } else if (ev.phase === "done") {
            this.post({
              type: "toolResult",
              messageId: assistantId,
              toolId: `sa-${ev.id}`,
              name: "subagent",
              ok: ev.status === "completed",
              summary: ev.summary || ev.status || "done",
            });
          }
        },
      });

      const runLoop = () =>
        runAgentLoop({
        baseUrl,
        token: authToken,
        model,
        messages: history,
        reasoningEffort: reasoningEffort || undefined,
        signal: this.abort!.signal,
        maxSteps: perms.maxSteps,
        toolsEnabled: perms.toolsEnabled,
        confirmMcp: modeFlags.confirmMcp,
        allowedTools: perms.allowedTools,
        allowedShell: perms.allowedShell,
        allowedMcp: perms.allowedMcp,
        allowRead: perms.allowRead,
        allowWrite: effectivePlanMode ? false : perms.allowWrite,
        allowTerminal: effectivePlanMode ? false : perms.allowTerminal,
        planMode: effectivePlanMode,
        sessionId: this.session?.id,
        agentDepth: 0,
        subagentHost:
          subEnabled && !effectivePlanMode ? makeSubagentHost() : undefined,
        onExitPlanMode: (info) => this.waitPlanReview(info),
        onPlanModeChange: (active) => {
          // Use setPlanMode so permission-mode chip stays in sync on approve/quit
          this.setPlanMode(active, { quiet: true });
        },
        onAskUser: (req) => this.waitAskUser(req),
        userTextForTools: sendText || trimmed,
        tools: perms.toolsEnabled ? toolSel.tools : undefined,
        allowWeb: webEnabled,
        extraTools: mcpTools,
        callMcpTool: (n, a) => getMcpManager().callTool(n, a),
        confirmWrite: modeFlags.confirmWrite,
        confirmTerminal: modeFlags.confirmTerminal,
        onBeforeWrite: (info) => {
          this.checkpoints.recordBeforeWrite(
            info.abs,
            info.rel,
            info.previousContent
          );
          // Persist after each write so reload mid-run keeps undo baselines
          this.persistSessionRuntime({
            agentRunning: true,
            runLabel: displayText.slice(0, 120),
          });
        },
        confirm: makeConfirm(""),
        onDelta: (delta) => {
          this.post({ type: "assistantDelta", id: assistantId, text: delta });
        },
        onReasoning: (delta) => {
          this.lastAssistantReasoning += delta;
          this.post({
            type: "assistantReasoning",
            id: assistantId,
            text: delta,
          });
        },
        onStep: (step, maxSteps) => {
          this.agentStep = step;
          this.agentMaxSteps = maxSteps;
          this.postContextStatus();
        },
        onPhase: (phase) => {
          if (typeof phase.step === "number" && phase.step > 0) {
            this.agentStep = phase.step;
            this.postContextStatus();
          }
          this.post({
            type: "assistantPhase",
            id: assistantId,
            phase: phase.type,
            step: phase.step,
          });
        },
        onUsage: (usage) => {
          // Ground truth from Grok — calibrate local estimator (Grok Build pattern)
          if (usage.promptTokens > 0) {
            this.tokenTracker.onModelUsage(
              usage.promptTokens,
              this.tokenTracker.getEstimated()
            );
            this.postContextStatus();
          }
        },
        onTool: (ev) => {
          if (ev.status === "running") {
            lastToolId = ev.id;
            this.post({
              type: "toolStart",
              messageId: assistantId,
              toolId: ev.id,
              name: ev.name,
              args: ev.args,
            });
          } else {
            sessionTools.push({
              id: ev.id,
              name: ev.name,
              args: ev.args,
              status: ev.status === "ok" ? "ok" : "error",
              summary: ev.summary,
              diff: ev.diff,
              preview: ev.preview,
            });
            this.post({
              type: "toolResult",
              messageId: assistantId,
              toolId: ev.id,
              name: ev.name,
              ok: ev.status === "ok",
              summary: ev.summary || "",
              diff: ev.diff,
              preview: ev.preview,
            });
          }
        },
      });

      let result;
      try {
        result = await runLoop();
      } catch (firstErr) {
        // OAuth access token expired mid-session — refresh once and retry
        if (
          firstErr instanceof XaiClientError &&
          firstErr.status === 401
        ) {
          const refreshed = await this.tokenStore.forceRefresh();
          if (refreshed) {
            authToken = refreshed;
            result = await runLoop();
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }

      this.lastAssistantReasoning =
        result.reasoning || this.lastAssistantReasoning;

      if (result.steps > 0) {
        this.agentStep = result.steps;
      }
      // API usage raises the peak (never lowers mid-turn display)
      if (result.lastUsage?.promptTokens) {
        this.tokenTracker.onModelUsage(
          result.lastUsage.promptTokens,
          this.tokenTracker.getEstimated()
        );
      }

      // User + agent transcript; then apply token budget (no hard message cap)
      this.messages.push({ role: "user", content: userContent });
      this.messages.push(...result.newMessages);
      // quiet: tool-only shrink silent; compact still toasts
      const budgetResult = await this.applyHistoryBudget({ quiet: true });
      // Raise peak if local grew; drop only after real compact (not soft prune)
      this.tokenTracker.recomputeFromMessages(
        [
          { role: "system", content: this.sessionSystemPrompt || "" },
          ...this.messages,
        ],
        { allowDrop: Boolean(budgetResult.compacted) }
      );
      this.postContextStatus(true);

      const timeline = result.timeline.map((item) => {
        if (item.kind === "thinking") {
          return { kind: "thinking" as const, text: item.text };
        }
        if (item.kind === "content") {
          return { kind: "content" as const, text: item.text };
        }
        return {
          kind: "tool" as const,
          tool: {
            id: item.id,
            name: item.name,
            args: item.args,
            status: item.status,
            summary: item.summary,
            diff: item.diff,
            preview: item.preview,
          },
        };
      });

      this.turns.push({
        role: "assistant",
        content: result.finalText,
        reasoning: this.lastAssistantReasoning || undefined,
        tools: sessionTools.length ? sessionTools : undefined,
        timeline: timeline.length ? timeline : undefined,
      });
      const assistantTurnIndex = this.turns.length - 1;

      if (this.session) {
        this.session.turns = [...this.turns];
        this.session.apiMessages = [...this.messages];
        this.session.systemPrompt = this.sessionSystemPrompt;
        await this.sessions.save(this.session);
        this.postSessionState();
        await this.postHistory();
      }

      this.post({
        type: "assistantDone",
        id: assistantId,
        turnIndex: assistantTurnIndex,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        this.post({ type: "assistantDone", id: assistantId });
        return;
      }
      const message =
        err instanceof XaiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
      this.post({ type: "error", message });
      this.post({ type: "assistantDone", id: assistantId });
    } finally {
      // Stack writes even on abort/error so user can Undo last edits
      this.checkpoints.commitTurn();
      this.postCheckpointState();
      this.postSubagentStatus(true);
      this.abort = undefined;
      // Reset step counter when the agent finishes (idle: 0 / maxSteps)
      this.agentStep = 0;
      this.post({ type: "status", busy: false });
      this.postContextStatus(true);
      // Clear interrupted-run flag; keep checkpoints on disk
      this.persistSessionRuntime({ agentRunning: false, runLabel: undefined });
      if (this.session) {
        this.session.turns = [...this.turns];
        this.session.apiMessages = [...this.messages];
        this.session.systemPrompt = this.sessionSystemPrompt;
        void this.sessions.save(this.session);
      }
    }
  }

  private async pushState(): Promise<void> {
    await this.ensureSession();
    const signedIn = await this.tokenStore.isSignedIn();
    const config = vscode.workspace.getConfiguration("grokcode");
    const model = config.get<string>("model", "grok-4.5");
    const models = listModelsForConfig(model);
    const info = getModelInfo(model);

    // Full resync to webview (cache already cleared on ready; still force critical bits)
    const method = await this.tokenStore.getAuthMethod();
    this.post({ type: "authState", signedIn, method });
    this.postCheckpointState(true);
    this.post({
      type: "config",
      useCtrlEnterToSend: config.get<boolean>("useCtrlEnterToSend", false),
      model,
      reasoningEffort:
        config.get<string>("reasoningEffort", "medium") || "medium",
      efforts: [...EFFORT_OPTIONS],
      models,
      modelLabel: info.name,
      doNotLinkFiles: config.get<boolean>("doNotLinkFiles", false),
      permissions: loadPermissions(),
    });
    this.postSessionState(true);
    this.postChips(true);
    this.postActiveHint(true);
    this.postMcpStatus();
    this.postSkillsStatus();
    this.postPluginsStatus();
    this.post({ type: "planModeState", active: this.planMode });
    this.postPermissionMode();
    this.postSubagentStatus(true);
    // Baseline context for the active session (replace any stale peak)
    this.agentMaxSteps = loadPermissions().maxSteps;
    this.refreshTokenEstimateForLoadedSession();
    this.postContextStatus(true);
    await this.postHistory(true);
  }

  private async pushProfile(): Promise<void> {
    this.post({ type: "profile", profile: null, loading: true });
    const token = await this.tokenStore.getToken();
    if (!token) {
      this.post({ type: "profile", profile: null, loading: false });
      return;
    }
    const baseUrl = vscode.workspace
      .getConfiguration("grokcode")
      .get<string>("baseUrl", "https://api.x.ai/v1");
    try {
      const profile = await loadProfile(token, baseUrl);
      this.post({ type: "profile", profile, loading: false });
    } catch {
      this.post({ type: "profile", profile: null, loading: false });
    }
  }

  private postSessionState(force = false): void {
    if (!this.session) {
      return;
    }
    const payload = {
      sessionId: this.session.id,
      title: this.session.title,
    };
    const json = JSON.stringify(payload);
    if (!force && json === this.lastUiPayload.sessionState) {
      return;
    }
    this.lastUiPayload.sessionState = json;
    this.post({
      type: "sessionState",
      sessionId: payload.sessionId,
      title: payload.title,
    });
    this.postContextStatus(force);
  }

  /**
   * Grok Build–style metrics for the topbar / editor tab:
   * `usedK / maxK` context and `step / maxSteps` agent progress.
   */
  private postContextStatus(force = false): void {
    const config = vscode.workspace.getConfiguration("grokcode");
    const model = config.get<string>("model", "grok-4.5");
    const maxTokens = getModelContextTokens(model);
    const usedTokens = Math.max(0, this.tokenTracker.getEstimated());
    const maxSteps = Math.max(1, this.agentMaxSteps || loadPermissions().maxSteps);
    const step = Math.max(0, Math.min(this.agentStep, maxSteps));
    const usedLabel = formatTokenCount(usedTokens);
    const maxLabel = formatTokenCount(maxTokens);
    const busy = Boolean(this.abort);
    const payload = {
      type: "contextStatus" as const,
      usedTokens,
      maxTokens,
      usedLabel,
      maxLabel,
      step,
      maxSteps,
      busy,
    };
    const json = JSON.stringify(payload);
    if (!force && json === this.lastContextStatusJson) {
      return;
    }
    this.lastContextStatusJson = json;
    this.post(payload);

    // Mirror into the VS Code editor tab title (where the screenshot arrow points
    // when the panel is in the editor area).
    if (this.panel) {
      const task = `${step} / ${maxSteps}`;
      this.panel.title = `${usedLabel} / ${maxLabel} · ${task}`;
    }
  }

  private async postHistory(force = false): Promise<void> {
    const payload = {
      sessions: this.sessions.list(),
      activeId: this.session?.id ?? this.sessions.getActiveId(),
    };
    const json = JSON.stringify(payload);
    if (!force && json === this.lastUiPayload.history) {
      return;
    }
    this.lastUiPayload.history = json;
    this.post({
      type: "historyList",
      sessions: payload.sessions,
      activeId: payload.activeId,
    });
  }

  private postActiveHint(force = false): void {
    const config = vscode.workspace.getConfiguration("grokcode");
    const hint = config.get<boolean>("doNotLinkFiles", false)
      ? ""
      : this.context.describeActiveHint() || "";
    if (!force && hint === this.lastUiPayload.activeHint) {
      return;
    }
    this.lastUiPayload.activeHint = hint;
    this.post({
      type: "activeHint",
      hint: hint || undefined,
    });
  }

  /**
   * Push context chips only when the list actually changed.
   * File-switch storms used to wipe the whole chip row (and reflow composer).
   */
  private postChips(force = false): void {
    const chips = this.context.listViewChips();
    const json = JSON.stringify(chips);
    if (!force && json === this.lastUiPayload.chips) {
      return;
    }
    this.lastUiPayload.chips = json;
    this.post({
      type: "chips",
      chips,
    });
  }

  private postCheckpointState(force = false): void {
    const peek = this.checkpoints.peek();
    const payload = {
      canUndo: this.checkpoints.canUndo(),
      stackSize: this.checkpoints.stackSize(),
      files: peek?.files.map((f) => f.rel),
    };
    const json = JSON.stringify(payload);
    if (!force && json === this.lastUiPayload.checkpoint) {
      return;
    }
    this.lastUiPayload.checkpoint = json;
    this.post({
      type: "checkpointState",
      canUndo: payload.canUndo,
      stackSize: payload.stackSize,
      files: payload.files,
    });
  }

  /**
   * Broadcast to all live UIs: editor panel (primary) + sidebar view.
   */
  private post(msg: HostToWebview): void {
    if (this.panel && !this.panelDisposed) {
      void this.panel.webview.postMessage(msg);
    }
    if (this.view) {
      void this.view.webview.postMessage(msg);
    }
  }

  private getHtml(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "webview.css")
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "webview.js")
    );
    const hljsUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        "media",
        "vendor",
        "highlight.min.js"
      )
    );
    const iconUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "icon.svg")
    );
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
    ].join("; ");

    const gearSvg = `<svg class="gear-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true" focusable="false">
      <path stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"/>
      <path stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/>
    </svg>`;
    const chevronSvg = `<svg class="settings-row-chevron-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const backSvg = `<svg class="back-btn-icon" width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>GrokCode</title>
</head>
<body>
  <div id="app">
    <section id="login" class="panel hidden">
      <div class="welcome-center">
        <div class="brand-row">
          <img class="brand-mark" src="${iconUri}" alt="" width="16" height="16" />
          <span class="brand-title">GrokCode</span>
        </div>
        <div class="mascot">
          <img class="welcome-logo" src="${iconUri}" alt="GrokCode" width="64" height="64" />
        </div>
        <p class="welcome-line">Sign in to start coding with Grok</p>
        <div class="login-box">
          <button id="oauthLoginBtn" class="btn primary btn-block" type="button">Sign in with Grok</button>
          <button id="deviceLoginBtn" class="btn btn-block btn-secondary" type="button">Show device code</button>
          <div id="deviceLoginPanel" class="device-login-panel hidden">
            <p class="device-login-hint">Approve sign-in in the browser. If asked for a code, use:</p>
            <div class="device-login-code" id="deviceUserCode">————</div>
            <a class="device-login-link" id="deviceVerifyLink" href="#" target="_blank" rel="noopener">Open accounts.x.ai</a>
            <p class="device-login-status" id="deviceLoginStatus">Waiting for approval…</p>
            <p class="device-login-hint">When you approve, this finishes automatically (no extra callback).</p>
            <button id="deviceLoginCancelBtn" class="btn btn-block btn-ghost" type="button">Cancel</button>
          </div>
          <details class="login-advanced">
            <summary>Advanced — paste token / API key</summary>
            <label class="field">
              <span>Token</span>
              <input id="tokenInput" type="password" placeholder="xai-… or session JWT" autocomplete="off" spellcheck="false" />
            </label>
            <button id="saveTokenBtn" class="btn btn-block" type="button">Save token</button>
          </details>
          <p class="hint">OAuth uses the same session as Grok Build (~/.grok/auth.json)</p>
        </div>
      </div>
    </section>

    <section id="chat" class="panel hidden">
      <header class="topbar">
        <div class="topbar-left">
          <div class="session-title" id="sessionTitle" title="Session title">Untitled</div>
          <div class="topbar-metrics" id="topbarMetrics" aria-label="Context and agent steps">
            <span class="metric-ctx" id="metricContext" title="">0 / —</span>
            <span class="metric-sep" aria-hidden="true">·</span>
            <span class="metric-tasks" id="metricTasks" title="">0 / 0</span>
          </div>
        </div>
        <div class="topbar-actions">
          <div class="history-wrap">
            <button id="historyBtn" class="icon-btn" title="History" type="button" aria-label="History" aria-haspopup="true" aria-expanded="false">
              <svg class="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.5V8l2.5 1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
            </button>
            <div id="historyPopover" class="history-popover hidden" role="dialog" aria-label="Chat history">
              <div class="history-pop-head">
                <span>History</span>
              </div>
              <div id="historyList" class="history-list"></div>
              <div id="historyEmpty" class="history-empty hidden">No chats yet</div>
            </div>
          </div>
          <button id="undoEditsBtn" class="icon-btn" title="Undo last agent edits" type="button" aria-label="Undo last agent edits" disabled>
            <svg class="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M6.5 11.5L3 8l3.5-3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 8h6.2a3.8 3.8 0 1 1 0 7.6H8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
          <button id="newChatBtn" class="icon-btn" title="New chat" type="button" aria-label="New chat">
            <svg class="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </div>
      </header>

      <!-- Settings sheet -->
      <div id="settingsSheet" class="sheet hidden" role="dialog" aria-label="Settings">
        <div class="sheet-card sheet-card--wide" id="settingsCard">
          <!-- Root settings -->
          <div id="settingsRoot" class="sheet-view">
            <div class="sheet-header">
              <span class="sheet-title">Settings</span>
              <button type="button" class="settings-close" id="settingsCloseBtn" aria-label="Close">×</button>
            </div>

            <div class="settings-body">
              <section class="settings-cat">
                <h3 class="settings-cat-title">Account</h3>
                <button type="button" class="settings-row" id="profileBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Profile</span>
                    <span class="settings-row-sub">Name, plan &amp; limits</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
                <button type="button" class="settings-row" id="switchAccountBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Switch account</span>
                    <span class="settings-row-sub">Sign out and return to the login screen</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Model</h3>
                <button type="button" class="settings-row" id="switchModelBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Switch model</span>
                    <span class="settings-row-sub" id="settingsModelSub">—</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
                <div class="settings-row settings-row--static effort-settings-row">
                  <span class="settings-row-label">Effort level</span>
                  <div class="effort-row-control">
                    <span class="effort-value" id="effortValue">Medium</span>
                    <div class="effort-slider" id="effortSlider" role="slider" aria-label="Effort level" aria-valuemin="0" aria-valuemax="2" aria-valuenow="1" tabindex="0" title="Drag to change effort">
                      <div class="effort-track">
                        <div class="effort-fill" id="effortFill"></div>
                        <div class="effort-ticks" id="effortTicks"></div>
                        <div class="effort-thumb" id="effortThumb"></div>
                      </div>
                    </div>
                  </div>
                </div>
                <button type="button" class="settings-row" id="editPermissionsBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Edit permissions</span>
                    <span class="settings-row-sub" id="permissionsSub">Global agent permissions</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Context</h3>
                <label class="settings-row settings-toggle-row" for="doNotLinkFilesToggle">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Do not link files</span>
                    <span class="settings-row-sub">Never attach workspace files as context</span>
                  </div>
                  <input type="checkbox" id="doNotLinkFilesToggle" class="settings-switch-input" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Skills</h3>
                <button type="button" class="settings-row" id="openSkillsBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Skills</span>
                    <span class="settings-row-sub" id="skillsStatusSub">Loading…</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Plugins</h3>
                <button type="button" class="settings-row" id="openPluginsBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Plugins</span>
                    <span class="settings-row-sub" id="pluginsStatusSub">Grok Build–compatible</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">MCP</h3>
                <div class="settings-row settings-row--static">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Servers</span>
                    <span class="settings-row-sub" id="mcpStatusSub">Loading…</span>
                  </div>
                </div>
                <div id="mcpServerList" class="mcp-server-list"></div>
                <button type="button" class="settings-row" id="mcpReloadBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Reload MCP servers</span>
                    <span class="settings-row-sub">Reconnect from mcp.json</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
                <button type="button" class="settings-row" id="mcpOpenConfigBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Edit MCP config</span>
                    <span class="settings-row-sub">~/.grok/grokcode/mcp.json</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Network</h3>
                <button type="button" class="settings-row" id="setProxyBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">HTTPS proxy</span>
                    <span class="settings-row-sub">~/.grok/grokcode/proxy.json — global for GrokCode</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
                <button type="button" class="settings-row" id="openConfigFolderBtn">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Open config folder</span>
                    <span class="settings-row-sub">proxy · auth · permissions · mcp</span>
                  </div>
                  <span class="settings-row-chevron">${chevronSvg}</span>
                </button>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">About</h3>
                <div class="settings-about">GrokCode · MCP · /help · /compact · /rewind · tool packs</div>
              </section>
            </div>
          </div>

          <!-- Model picker sub-view -->
          <div id="settingsModelView" class="sheet-view hidden">
            <div class="sheet-header">
              <button type="button" class="back-btn" id="modelBackBtn" aria-label="Back">
                ${backSvg}
              </button>
              <span class="sheet-title">Switch model</span>
              <button type="button" class="settings-close" id="modelViewCloseBtn" aria-label="Close">×</button>
            </div>
            <div id="modelPickerList" class="model-picker-list" role="listbox" aria-label="Models"></div>
          </div>

          <!-- Plugins sub-view (Grok Build–compatible) -->
          <div id="settingsPluginsView" class="sheet-view sheet-view--plugins hidden">
            <div class="sheet-header">
              <button type="button" class="back-btn" id="pluginsBackBtn" aria-label="Back">
                ${backSvg}
              </button>
              <span class="sheet-title">Plugins</span>
              <button type="button" class="settings-close" id="pluginsViewCloseBtn" aria-label="Close">×</button>
            </div>
            <div class="settings-body plugins-body">
              <div class="plugins-tabs" role="tablist">
                <button type="button" class="plugins-tab active" data-plugins-tab="installed" role="tab">Installed</button>
                <button type="button" class="plugins-tab" data-plugins-tab="marketplace" role="tab">Marketplace</button>
              </div>
              <div class="plugins-search-wrap">
                <input
                  type="search"
                  id="pluginsSearchInput"
                  class="plugins-search-input"
                  placeholder="Search by name…"
                  autocomplete="off"
                  spellcheck="false"
                  aria-label="Search plugins by name"
                />
              </div>
              <div id="pluginsInstalledPane" class="plugins-pane">
                <div class="skills-section-label" id="pluginsInstalledLabel">Installed</div>
                <div id="pluginsList" class="plugins-list" role="list"></div>
              </div>
              <div id="pluginsMarketplacePane" class="plugins-pane hidden">
                <div class="skills-section-label" id="pluginsMarketplaceLabel">Marketplace catalog</div>
                <div id="marketplaceList" class="plugins-list" role="list"></div>
              </div>
              <div class="skills-footer plugins-footer">
                <button type="button" class="skills-action" id="pluginsReloadBtn" data-plugins-footer="installed">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Reload plugins</span>
                    <span class="skills-action-sub">Rescan dirs + refresh skills/MCP</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <button type="button" class="skills-action" id="pluginsInstallPathBtn" data-plugins-footer="installed">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Install from path / git</span>
                    <span class="skills-action-sub">Local folder, GitHub user/repo, or URL</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <button type="button" class="skills-action" id="pluginsOpenFolderBtn" data-plugins-footer="installed">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Open plugins folder</span>
                    <span class="skills-action-sub">~/.grok/plugins</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <button type="button" class="skills-action" id="pluginsRefreshMarketBtn" data-plugins-footer="marketplace">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Refresh marketplace cache</span>
                    <span class="skills-action-sub">git pull in ~/.grok/marketplace-cache</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <p class="skills-hint" data-plugins-footer="installed">
                  Plugins bundle <code>skills/</code>, <code>agents/</code>, <code>hooks/</code>, <code>.mcp.json</code>.
                  Project plugins in <code>.grok/plugins/</code> need Trust for hooks/MCP.
                </p>
                <p class="skills-hint" data-plugins-footer="marketplace">
                  Browse the official catalog. Install clones the plugin into <code>~/.grok/plugins/</code>.
                </p>
              </div>
            </div>
          </div>

          <!-- Skills sub-view -->
          <div id="settingsSkillsView" class="sheet-view sheet-view--skills hidden">
            <div class="sheet-header">
              <button type="button" class="back-btn" id="skillsBackBtn" aria-label="Back">
                ${backSvg}
              </button>
              <span class="sheet-title">Skills</span>
              <button type="button" class="settings-close" id="skillsViewCloseBtn" aria-label="Close">×</button>
            </div>
            <div class="settings-body skills-body">
              <div class="skills-section-label" id="skillsSectionLabel">Installed</div>
              <div id="skillsList" class="skills-list" role="list"></div>
              <div class="skills-footer">
                <button type="button" class="skills-action" id="skillsReloadBtn">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Reload skills</span>
                    <span class="skills-action-sub">Rescan project + ~/.grok/skills</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <button type="button" class="skills-action" id="skillsOpenFolderBtn">
                  <div class="skills-action-text">
                    <span class="skills-action-label">Open skills folder</span>
                    <span class="skills-action-sub">.grok/skills or ~/.grok/skills</span>
                  </div>
                  <span class="skills-action-chevron" aria-hidden="true">${chevronSvg}</span>
                </button>
                <div class="skills-usage" id="skillsUsage" aria-live="polite">
                  <div class="skills-usage-title">Token usage</div>
                  <div class="skills-usage-line" id="skillsUsageAlways">—</div>
                  <div class="skills-usage-line" id="skillsUsageActive">—</div>
                  <div class="skills-usage-line skills-usage-line--muted" id="skillsUsageHint">—</div>
                </div>
                <p class="skills-hint">
                  Add <code>SKILL.md</code> in
                  <code>.grok/skills/&lt;name&gt;/</code> or
                  <code>~/.grok/skills/&lt;name&gt;/</code>
                </p>
              </div>
            </div>
          </div>

          <!-- Permissions sub-view (global) -->
          <div id="settingsPermissionsView" class="sheet-view hidden">
            <div class="sheet-header">
              <button type="button" class="back-btn" id="permissionsBackBtn" aria-label="Back">
                ${backSvg}
              </button>
              <span class="sheet-title">Edit permissions</span>
              <button type="button" class="settings-close" id="permissionsViewCloseBtn" aria-label="Close">×</button>
            </div>
            <div class="settings-body permissions-body">
              <section class="settings-cat">
                <h3 class="settings-cat-title">Agent</h3>
                <label class="settings-row settings-toggle-row" for="permToolsEnabled">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Enable agent tools</span>
                    <span class="settings-row-sub">Allow the model to call tools</span>
                  </div>
                  <input type="checkbox" id="permToolsEnabled" class="settings-switch-input" data-perm="toolsEnabled" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Filesystem</h3>
                <label class="settings-row settings-toggle-row" for="permAllowRead">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Read files</span>
                    <span class="settings-row-sub">read_file, grep, list_dir</span>
                  </div>
                  <input type="checkbox" id="permAllowRead" class="settings-switch-input" data-perm="allowRead" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
                <label class="settings-row settings-toggle-row" for="permAllowWrite">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Write files</span>
                    <span class="settings-row-sub">write_file, str_replace</span>
                  </div>
                  <input type="checkbox" id="permAllowWrite" class="settings-switch-input" data-perm="allowWrite" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
                <label class="settings-row settings-toggle-row" for="permConfirmWrite">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Confirm before write</span>
                    <span class="settings-row-sub">Ask Allow / Deny for each edit</span>
                  </div>
                  <input type="checkbox" id="permConfirmWrite" class="settings-switch-input" data-perm="confirmWrite" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Terminal</h3>
                <label class="settings-row settings-toggle-row" for="permAllowTerminal">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Run terminal</span>
                    <span class="settings-row-sub">run_terminal in workspace</span>
                  </div>
                  <input type="checkbox" id="permAllowTerminal" class="settings-switch-input" data-perm="allowTerminal" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
                <label class="settings-row settings-toggle-row" for="permConfirmTerminal">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Confirm before terminal</span>
                    <span class="settings-row-sub">Ask before each command</span>
                  </div>
                  <input type="checkbox" id="permConfirmTerminal" class="settings-switch-input" data-perm="confirmTerminal" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
                <label class="settings-row settings-toggle-row" for="permTerminalBlockDefaults">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Block system-wipe commands</span>
                    <span class="settings-row-sub" id="permTerminalBlockSub">Regex filter: rm -rf /, format, diskpart…</span>
                  </div>
                  <input type="checkbox" id="permTerminalBlockDefaults" class="settings-switch-input" data-perm="terminalBlockDefaults" />
                  <span class="settings-switch" aria-hidden="true"></span>
                </label>
                <p class="permissions-hint permissions-hint--inline">Extra patterns: <code class="permissions-path">terminalBlockPatterns</code> in permissions.json (JS regex, case-insensitive).</p>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Limits</h3>
                <div class="settings-row settings-row--static permissions-steps-row">
                  <div class="settings-row-text">
                    <span class="settings-row-label">Max tool steps</span>
                    <span class="settings-row-sub">Per user message (1–192)</span>
                  </div>
                  <div class="permissions-stepper" role="group" aria-label="Max tool steps">
                    <button type="button" class="permissions-stepper-btn" id="permStepsDec" aria-label="Decrease">−</button>
                    <input type="number" id="permMaxSteps" class="permissions-steps-input" min="1" max="192" step="1" value="192" inputmode="numeric" />
                    <button type="button" class="permissions-stepper-btn" id="permStepsInc" aria-label="Increase">+</button>
                  </div>
                </div>
              </section>

              <section class="settings-cat">
                <h3 class="settings-cat-title">Allowlists</h3>
                <p class="permissions-hint permissions-hint--inline">
                  One pattern per line. Supports exact names, <code>prefix*</code>, or <code>/regex/</code>.
                  Matching tools / shell / MCP skip confirm in Manual &amp; Accept-edits modes.
                </p>
                <label class="perm-allow-label" for="permAllowedTools">Tools (always allow)</label>
                <textarea id="permAllowedTools" class="perm-allow-textarea" rows="3" spellcheck="false" placeholder="read_file&#10;git_*&#10;mcp__github__*"></textarea>
                <label class="perm-allow-label" for="permAllowedShell">Shell (always allow)</label>
                <textarea id="permAllowedShell" class="perm-allow-textarea" rows="2" spellcheck="false" placeholder="npm test&#10;git status"></textarea>
                <label class="perm-allow-label" for="permAllowedMcp">MCP tools (always allow)</label>
                <textarea id="permAllowedMcp" class="perm-allow-textarea" rows="2" spellcheck="false" placeholder="mcp__context7__*"></textarea>
              </section>

              <p class="permissions-hint">Global for GrokCode (<code class="permissions-path">~/.grok/grokcode/permissions.json</code>). Applies to every workspace.</p>
            </div>
          </div>

          <!-- Profile sub-view -->
          <div id="settingsProfileView" class="sheet-view hidden">
            <div class="sheet-header">
              <button type="button" class="back-btn" id="profileBackBtn" aria-label="Back">
                ${backSvg}
              </button>
              <span class="sheet-title">Profile</span>
              <button type="button" class="settings-close" id="profileViewCloseBtn" aria-label="Close">×</button>
            </div>
            <div id="profileBody" class="profile-body">
              <div class="profile-loading" id="profileLoading">Loading profile…</div>
              <div class="profile-content hidden" id="profileContent">
                <div class="profile-hero">
                  <div class="profile-avatar" id="profileAvatar">G</div>
                  <div class="profile-hero-text">
                    <div class="profile-name-row">
                      <div class="profile-name" id="profileName">—</div>
                      <span class="profile-plan-badge hidden" id="profilePlan"></span>
                    </div>
                    <div class="profile-handle" id="profileHandle">—</div>
                  </div>
                </div>
                <div class="profile-usage-section">
                  <div class="profile-usage-title">Usage limits</div>
                  <div id="profileUsage" class="profile-usage"></div>
                  <div id="profileUsageEmpty" class="profile-usage-empty hidden">Usage data unavailable. Set proxy via “GrokCode: Set Proxy” (~/.grok/grokcode/proxy.json).</div>
                </div>
                <div class="profile-limits" id="profileLimits"></div>
                <div class="profile-source" id="profileSource"></div>
              </div>
              <div class="profile-empty hidden" id="profileEmpty">Sign in to view profile.</div>
            </div>
          </div>
        </div>
      </div>

      <div class="chat-main">
        <div id="emptyState" class="welcome-center empty-state">
          <div class="brand-row">
            <img class="brand-mark" src="${iconUri}" alt="" width="16" height="16" />
            <span class="brand-title">GrokCode</span>
          </div>
          <div class="mascot">
            <img class="welcome-logo" src="${iconUri}" alt="GrokCode" width="64" height="64" />
          </div>
          <p class="welcome-line">You've come to the absolutely right place!</p>
          <p class="welcome-sub" id="modelLabel"></p>
        </div>
        <div id="messagesHost" class="scroll-host">
          <div id="messages" class="messages"></div>
        </div>
        <!-- Sticky bottom status while a prompt is running (Claude Code–style) -->
        <div id="grokWaitDock" class="grok-wait-dock hidden" aria-live="polite" hidden></div>
        <!-- Active / recent subagents dock -->
        <div id="subagentDock" class="subagent-dock hidden" aria-live="polite" hidden></div>
      </div>

      <div class="composer-dock">
        <div class="composer">
          <div class="composer-input-wrap">
            <div id="mentionPopup" class="mention-popup hidden" role="listbox" aria-label="Mention suggestions"></div>
            <div id="imageAttachments" class="image-attachments" aria-label="Image attachments"></div>
            <div id="planModeBanner" class="plan-mode-banner hidden" role="status">
              <span class="plan-mode-banner-dot"></span>
              <span class="plan-mode-banner-text">Plan mode — explore &amp; plan only · no project edits until you Approve</span>
            </div>
            <textarea id="input" rows="1" placeholder="Ask Grok…  @file  /plan  /help  Ctrl+V image"></textarea>
          </div>
          <div class="composer-bar">
            <div class="composer-left">
              <button id="addFileBtn" class="icon-btn" title="Add file to context" type="button" aria-label="Add file">
                <svg class="icon-svg" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 4v10M4 9h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
              </button>
              <button id="settingsBtn" class="icon-btn" title="Settings" type="button" aria-label="Settings">
                ${gearSvg}
              </button>
              <div class="perm-mode-wrap">
                <button id="permModeBtn" class="perm-mode-chip" type="button" title="Permission mode" aria-haspopup="listbox" aria-expanded="false">
                  Manual
                </button>
                <div id="permModeMenu" class="perm-mode-menu hidden" role="listbox" aria-label="Permission modes">
                  <button type="button" class="perm-mode-item" data-mode="manual" role="option">
                    <span class="perm-mode-item-label">Manual</span>
                    <span class="perm-mode-item-sub">Ask before edits, shell, MCP</span>
                  </button>
                  <button type="button" class="perm-mode-item" data-mode="plan" role="option">
                    <span class="perm-mode-item-label">Plan</span>
                    <span class="perm-mode-item-sub">Explore &amp; plan only</span>
                  </button>
                  <button type="button" class="perm-mode-item" data-mode="acceptEdits" role="option">
                    <span class="perm-mode-item-label">Accept edits</span>
                    <span class="perm-mode-item-sub">Auto file edits · ask shell/MCP</span>
                  </button>
                  <button type="button" class="perm-mode-item" data-mode="bypass" role="option">
                    <span class="perm-mode-item-label">Bypass</span>
                    <span class="perm-mode-item-sub">No confirms (trusted only)</span>
                  </button>
                </div>
              </div>
              <button id="planModeBtn" class="plan-mode-chip hidden" type="button" title="Toggle Plan mode" aria-pressed="false" aria-hidden="true">
                Plan
              </button>
              <span class="model-chip" id="modelChip" title="Current model">—</span>
            </div>
            <div class="composer-right">
              <button id="cancelBtn" class="icon-btn stop-btn hidden" title="Stop" type="button" aria-label="Stop">
                <svg class="icon-svg" width="14" height="14" viewBox="0 0 14 14"><rect x="3" y="3" width="8" height="8" rx="1.5" fill="currentColor"/></svg>
              </button>
              <button id="sendBtn" class="send-btn" title="Send" type="button" aria-label="Send">
                <svg class="icon-svg" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 12V4M8 4L4 8M8 4l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
          <!-- Attached context — below toolbar (+, settings, model, send) -->
          <div id="chips" class="chips"></div>
          <div id="activeHint" class="active-hint"></div>
        </div>
      </div>
    </section>

    <!-- Ask user question modal -->
    <div id="askUserOverlay" class="ask-user-overlay hidden" role="dialog" aria-label="Question">
      <div class="ask-user-card">
        <div class="ask-user-header">
          <div class="ask-user-title">Question</div>
          <button type="button" class="settings-close" id="askUserCloseBtn" aria-label="Cancel">×</button>
        </div>
        <div class="ask-user-question" id="askUserQuestion"></div>
        <div class="ask-user-options" id="askUserOptions"></div>
        <div class="ask-user-free-wrap" id="askUserFreeWrap">
          <textarea id="askUserFreeText" class="ask-user-free" rows="2" placeholder="Or type your answer…"></textarea>
        </div>
        <div class="ask-user-actions">
          <button type="button" class="plan-review-btn plan-review-btn--quit" id="askUserCancelBtn">Cancel</button>
          <button type="button" class="plan-review-btn plan-review-btn--approve" id="askUserSubmitBtn">Submit</button>
        </div>
      </div>
    </div>

    <!-- Plan review modal (exit_plan_mode) -->
    <div id="planReviewOverlay" class="plan-review-overlay hidden" role="dialog" aria-label="Review plan">
      <div class="plan-review-card">
        <div class="plan-review-header">
          <div class="plan-review-title">Review plan</div>
          <button type="button" class="settings-close" id="planReviewCloseBtn" aria-label="Close">×</button>
        </div>
        <div class="plan-review-summary" id="planReviewSummary"></div>
        <div class="plan-review-body md-doc" id="planReviewBody"></div>
        <div class="plan-review-feedback-wrap">
          <textarea id="planReviewFeedback" class="plan-review-feedback" rows="2" placeholder="Optional notes / request changes…"></textarea>
        </div>
        <div class="plan-review-actions">
          <button type="button" class="plan-review-btn plan-review-btn--quit" id="planReviewQuitBtn">Quit plan</button>
          <button type="button" class="plan-review-btn plan-review-btn--revise" id="planReviewReviseBtn">Request changes</button>
          <button type="button" class="plan-review-btn plan-review-btn--approve" id="planReviewApproveBtn">Approve &amp; build</button>
        </div>
      </div>
    </div>

    <!-- In-app notification stack (top-right) -->
    <div id="toastStack" class="toast-stack" aria-live="polite" aria-relevant="additions"></div>
  </div>
  <script src="${hljsUri}"></script>
  <script src="${scriptUri}"></script>
</body>
</html>`;
  }
}
