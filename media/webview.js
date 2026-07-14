(function () {
  const vscode = acquireVsCodeApi();

  const loginEl = document.getElementById("login");
  const chatEl = document.getElementById("chat");
  const tokenInput = document.getElementById("tokenInput");
  const saveTokenBtn = document.getElementById("saveTokenBtn");
  const oauthLoginBtn = document.getElementById("oauthLoginBtn");
  const deviceLoginBtn = document.getElementById("deviceLoginBtn");
  const deviceLoginPanel = document.getElementById("deviceLoginPanel");
  const deviceUserCode = document.getElementById("deviceUserCode");
  const deviceVerifyLink = document.getElementById("deviceVerifyLink");
  const deviceLoginStatus = document.getElementById("deviceLoginStatus");
  const deviceLoginCancelBtn = document.getElementById("deviceLoginCancelBtn");
  const toastStack = document.getElementById("toastStack");
  const mcpStatusSub = document.getElementById("mcpStatusSub");
  const mcpServerList = document.getElementById("mcpServerList");
  const mcpReloadBtn = document.getElementById("mcpReloadBtn");
  const mcpOpenConfigBtn = document.getElementById("mcpOpenConfigBtn");
  const openSkillsBtn = document.getElementById("openSkillsBtn");
  const skillsStatusSub = document.getElementById("skillsStatusSub");
  const settingsSkillsView = document.getElementById("settingsSkillsView");
  const skillsBackBtn = document.getElementById("skillsBackBtn");
  const skillsViewCloseBtn = document.getElementById("skillsViewCloseBtn");
  const skillsList = document.getElementById("skillsList");
  const skillsUsageAlways = document.getElementById("skillsUsageAlways");
  const skillsUsageActive = document.getElementById("skillsUsageActive");
  const skillsUsageHint = document.getElementById("skillsUsageHint");
  const skillsReloadBtn = document.getElementById("skillsReloadBtn");
  const skillsOpenFolderBtn = document.getElementById("skillsOpenFolderBtn");
  const openPluginsBtn = document.getElementById("openPluginsBtn");
  const pluginsStatusSub = document.getElementById("pluginsStatusSub");
  const settingsPluginsView = document.getElementById("settingsPluginsView");
  const pluginsBackBtn = document.getElementById("pluginsBackBtn");
  const pluginsViewCloseBtn = document.getElementById("pluginsViewCloseBtn");
  const pluginsList = document.getElementById("pluginsList");
  const marketplaceList = document.getElementById("marketplaceList");
  const pluginsInstalledLabel = document.getElementById("pluginsInstalledLabel");
  const pluginsInstalledPane = document.getElementById("pluginsInstalledPane");
  const pluginsMarketplacePane = document.getElementById(
    "pluginsMarketplacePane"
  );
  const pluginsReloadBtn = document.getElementById("pluginsReloadBtn");
  const pluginsInstallPathBtn = document.getElementById("pluginsInstallPathBtn");
  const pluginsOpenFolderBtn = document.getElementById("pluginsOpenFolderBtn");
  const pluginsRefreshMarketBtn = document.getElementById(
    "pluginsRefreshMarketBtn"
  );
  /** @type {Array<any>} */
  let pluginsCache = [];
  /** @type {Array<any>} */
  let marketplaceCache = [];
  let pluginsSearchQuery = "";
  let pluginsActiveTab = "installed";
  const messagesEl = document.getElementById("messages");
  const messagesHost = document.getElementById("messagesHost");
  const grokWaitDock = document.getElementById("grokWaitDock");
  const subagentDock = document.getElementById("subagentDock");
  const emptyState = document.getElementById("emptyState");
  const inputEl = document.getElementById("input");
  const sendBtn = document.getElementById("sendBtn");
  const cancelBtn = document.getElementById("cancelBtn");
  const newChatBtn = document.getElementById("newChatBtn");
  const undoEditsBtn = document.getElementById("undoEditsBtn");
  const addFileBtn = document.getElementById("addFileBtn");
  const mentionPopup = document.getElementById("mentionPopup");
  const imageAttachmentsEl = document.getElementById("imageAttachments");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsSheet = document.getElementById("settingsSheet");
  const settingsRoot = document.getElementById("settingsRoot");
  const settingsModelView = document.getElementById("settingsModelView");
  const settingsProfileView = document.getElementById("settingsProfileView");
  const settingsCloseBtn = document.getElementById("settingsCloseBtn");
  const modelViewCloseBtn = document.getElementById("modelViewCloseBtn");
  const modelBackBtn = document.getElementById("modelBackBtn");
  const profileBtn = document.getElementById("profileBtn");
  const profileBackBtn = document.getElementById("profileBackBtn");
  const profileViewCloseBtn = document.getElementById("profileViewCloseBtn");
  const profileLoading = document.getElementById("profileLoading");
  const profileContent = document.getElementById("profileContent");
  const profileEmpty = document.getElementById("profileEmpty");
  const profileAvatar = document.getElementById("profileAvatar");
  const profileName = document.getElementById("profileName");
  const profileHandle = document.getElementById("profileHandle");
  const profilePlan = document.getElementById("profilePlan");
  const profileLimits = document.getElementById("profileLimits");
  const profileUsage = document.getElementById("profileUsage");
  const profileUsageEmpty = document.getElementById("profileUsageEmpty");
  const profileSource = document.getElementById("profileSource");
  const switchModelBtn = document.getElementById("switchModelBtn");
  const switchAccountBtn = document.getElementById("switchAccountBtn");
  const settingsModelSub = document.getElementById("settingsModelSub");
  const modelPickerList = document.getElementById("modelPickerList");
  const doNotLinkFilesToggle = document.getElementById("doNotLinkFilesToggle");
  const settingsPermissionsView = document.getElementById(
    "settingsPermissionsView"
  );
  const editPermissionsBtn = document.getElementById("editPermissionsBtn");
  const permissionsBackBtn = document.getElementById("permissionsBackBtn");
  const permissionsViewCloseBtn = document.getElementById(
    "permissionsViewCloseBtn"
  );
  const permissionsSub = document.getElementById("permissionsSub");
  const permMaxSteps = document.getElementById("permMaxSteps");
  const effortSlider = document.getElementById("effortSlider");
  const effortFill = document.getElementById("effortFill");
  const effortThumb = document.getElementById("effortThumb");
  const effortTicks = document.getElementById("effortTicks");
  const effortValue = document.getElementById("effortValue");
  const modelChip = document.getElementById("modelChip");
  const planModeBtn = document.getElementById("planModeBtn");
  const planModeBanner = document.getElementById("planModeBanner");
  const planReviewOverlay = document.getElementById("planReviewOverlay");
  const planReviewBody = document.getElementById("planReviewBody");
  const planReviewSummary = document.getElementById("planReviewSummary");
  const planReviewFeedback = document.getElementById("planReviewFeedback");
  const planReviewApproveBtn = document.getElementById("planReviewApproveBtn");
  const planReviewReviseBtn = document.getElementById("planReviewReviseBtn");
  const planReviewQuitBtn = document.getElementById("planReviewQuitBtn");
  const planReviewCloseBtn = document.getElementById("planReviewCloseBtn");
  const askUserOverlay = document.getElementById("askUserOverlay");
  const askUserQuestion = document.getElementById("askUserQuestion");
  const askUserOptions = document.getElementById("askUserOptions");
  const askUserFreeWrap = document.getElementById("askUserFreeWrap");
  const askUserFreeText = document.getElementById("askUserFreeText");
  const askUserSubmitBtn = document.getElementById("askUserSubmitBtn");
  const askUserCancelBtn = document.getElementById("askUserCancelBtn");
  const askUserCloseBtn = document.getElementById("askUserCloseBtn");
  const historyBtn = document.getElementById("historyBtn");
  const historyPopover = document.getElementById("historyPopover");
  const historyList = document.getElementById("historyList");
  const historyEmpty = document.getElementById("historyEmpty");
  const chipsEl = document.getElementById("chips");
  const activeHintEl = document.getElementById("activeHint");
  const modelLabel = document.getElementById("modelLabel");
  const sessionTitle = document.getElementById("sessionTitle");
  const topbarMetrics = document.getElementById("topbarMetrics");
  const metricContext = document.getElementById("metricContext");
  const metricTasks = document.getElementById("metricTasks");

  let useCtrlEnter = false;
  let busy = false;
  let hasMessages = false;
  let planModeActive = false;
  let planReviewRequestId = "";
  let askUserRequestId = "";
  /** @type {string[]} */
  let askUserSelected = [];
  let askUserAllowFree = true;
  let currentModel = "";
  let currentEffort = "medium";
  let currentModelLabel = "";
  /** @type {Array<{id:string,name:string,description:string,context:string}>} */
  let models = [];
  let efforts = ["low", "medium", "high"];
  /** @type {Array<{id:string,title:string,updatedAt:number,createdAt:number,preview:string}>} */
  let historySessions = [];
  let activeSessionId = "";
  /** Last historyList payload JSON — skip full list rebuild when unchanged */
  let lastHistoryJson = "";
  /** Last permissions JSON applied to settings toggles */
  let lastPermissionsJson = "";
  /** Last config fingerprint for model picker / effort */
  let lastConfigKey = "";
  let lastSessionTitle = "";
  let lastContextStatusKey = "";

  function applyContextStatus(msg) {
    if (!msg || msg.type !== "contextStatus") {
      return;
    }
    const used = msg.usedLabel || "0";
    const max = msg.maxLabel || "—";
    const step = typeof msg.step === "number" ? msg.step : 0;
    const maxSteps =
      typeof msg.maxSteps === "number" && msg.maxSteps > 0 ? msg.maxSteps : 0;
    const usedTok = typeof msg.usedTokens === "number" ? msg.usedTokens : 0;
    const maxTok = typeof msg.maxTokens === "number" ? msg.maxTokens : 0;
    const key =
      used +
      "/" +
      max +
      "|" +
      step +
      "/" +
      maxSteps +
      "|" +
      msg.busy +
      "|" +
      usedTok +
      "|" +
      maxTok;
    if (key === lastContextStatusKey) {
      return;
    }
    lastContextStatusKey = key;
    const pct =
      maxTok > 0 ? Math.min(100, Math.round((usedTok / maxTok) * 100)) : 0;
    if (metricContext) {
      metricContext.textContent = used + " / " + max;
      metricContext.title =
        "Context window usage (high-water mark)\n" +
        "Used ≈ " +
        used +
        " of " +
        max +
        " model limit" +
        (maxTok > 0 ? " (" + pct + "%)" : "") +
        ".\n" +
        "Includes system prompt, history, tool results, and tool schemas.\n" +
        "Shows the peak fill this session — does not drop after soft prune or a smaller final step.\n" +
        "Resets downward only after /compact or a full auto-compact.\n" +
        "Exact: " +
        usedTok.toLocaleString() +
        (maxTok > 0 ? " / " + maxTok.toLocaleString() : "") +
        " tokens.";
    }
    if (metricTasks) {
      metricTasks.textContent = step + " / " + maxSteps;
      metricTasks.title =
        "Agent tool-call rounds (this turn)\n" +
        "Current step " +
        step +
        " of " +
        maxSteps +
        " max rounds per user message.\n" +
        "Each round is one model reply that may call tools (read/edit/terminal…).\n" +
        "Resets to 0 when the agent finishes. At " +
        maxSteps +
        "/" +
        maxSteps +
        " the turn stops — send “continue” for more.\n" +
        "Change limit in Settings → Permissions → Max tool steps." +
        (msg.busy ? "\nStatus: agent running." : "\nStatus: idle.");
    }
    if (topbarMetrics) {
      topbarMetrics.classList.toggle("is-busy", Boolean(msg.busy));
    }
  }
  let lastActiveHint = "";
  let lastCheckpointKey = "";
  let lastSignedIn = null;

  const MAX_PENDING_IMAGES = 4;
  /** @type {Array<{id:string,name?:string,dataUrl:string,mime?:string}>} */
  let pendingImages = [];
  let mentionRequestId = 0;
  let mentionActiveIndex = 0;
  /** @type {Array<{id:string,kind:string,label:string,description:string,insert:string,path?:string,special?:string}>} */
  let mentionItems = [];
  let mentionQuery = "";
  let mentionStart = -1;
  let mentionTimer = null;
  /** @type {Array<{name:string,description:string,argsHint?:string,aliases?:string[]}>} */
  let slashCatalog = [];
  let slashActiveIndex = 0;
  /** @type {Array<{name:string,description:string,argsHint?:string,insert:string}>} */
  let slashItems = [];
  let slashMode = false;
  const PREVIEW_LEN = 48;

  /** @type {Map<string, any>} */
  const assistantBodies = new Map();
  /** @type {WeakMap<Element, { update: () => void, destroy: () => void }>} */
  const scrollbarBindings = new WeakMap();

  /**
   * Stick chat viewport to bottom while streaming, unless the user scrolled up.
   * Re-sticks when they scroll back near the bottom or send a new message.
   */
  let stickToBottom = true;
  let programmaticScroll = false;
  const NEAR_BOTTOM_PX = 80;

  function isNearBottom(el, threshold) {
    const node = el || messagesEl;
    if (!node) {
      return true;
    }
    const pad = threshold == null ? NEAR_BOTTOM_PX : threshold;
    return node.scrollHeight - node.scrollTop - node.clientHeight <= pad;
  }

  function updateStickFromUserScroll() {
    if (programmaticScroll || !messagesEl) {
      return;
    }
    stickToBottom = isNearBottom(messagesEl);
  }

  const EFFORT_META = {
    low: "Fast",
    medium: "Balanced",
    high: "Deep",
  };

  function attachCustomScrollbar(scrollEl, hostEl) {
    if (!scrollEl || !hostEl) {
      return null;
    }
    const existing = scrollbarBindings.get(scrollEl);
    if (existing) {
      existing.update();
      return existing;
    }

    if (getComputedStyle(hostEl).position === "static") {
      hostEl.style.position = "relative";
    }

    const rail = document.createElement("div");
    rail.className = "custom-scroll-rail";
    rail.hidden = true;
    rail.setAttribute("aria-hidden", "true");
    const thumb = document.createElement("div");
    thumb.className = "custom-scroll-thumb";
    rail.appendChild(thumb);
    hostEl.appendChild(rail);

    let dragging = false;
    let dragStartY = 0;
    let dragStartScroll = 0;

    function update() {
      const view = scrollEl.clientHeight;
      const total = scrollEl.scrollHeight;
      const OVERFLOW_EPS = 8;
      const maxScroll = total - view;
      const hasOverflow = view > 0 && maxScroll > OVERFLOW_EPS;

      let show = hasOverflow;
      if (show && scrollEl instanceof HTMLTextAreaElement) {
        const maxH =
          parseFloat(getComputedStyle(scrollEl).maxHeight) || 140;
        const atCap = view >= maxH - 2;
        show = atCap && hasOverflow;
      }

      if (!show) {
        rail.classList.remove("visible");
        rail.hidden = true;
        return;
      }

      rail.hidden = false;
      rail.classList.add("visible");
      const railH = rail.clientHeight || view;
      const thumbH = Math.max(16, Math.round((view / total) * railH));
      const maxThumbTop = Math.max(0, railH - thumbH);
      const top =
        maxScroll > 0
          ? Math.round((scrollEl.scrollTop / maxScroll) * maxThumbTop)
          : 0;

      thumb.style.height = thumbH + "px";
      thumb.style.top = top + "px";
    }

    function onScroll() {
      update();
    }

    function onPointerDown(e) {
      e.preventDefault();
      dragging = true;
      dragStartY = e.clientY;
      dragStartScroll = scrollEl.scrollTop;
      thumb.setPointerCapture(e.pointerId);
    }

    function onPointerMove(e) {
      if (!dragging) {
        return;
      }
      const view = scrollEl.clientHeight;
      const total = scrollEl.scrollHeight;
      const maxScroll = total - view;
      const railH = rail.clientHeight || view;
      const thumbH = Math.max(16, Math.round((view / total) * railH));
      const maxThumbTop = Math.max(0, railH - thumbH);
      if (maxThumbTop <= 0 || maxScroll <= 0) {
        return;
      }
      const dy = e.clientY - dragStartY;
      scrollEl.scrollTop =
        dragStartScroll + (dy / maxThumbTop) * maxScroll;
    }

    function onPointerUp(e) {
      if (!dragging) {
        return;
      }
      dragging = false;
      try {
        thumb.releasePointerCapture(e.pointerId);
      } catch (_) {
        /* ignore */
      }
    }

    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    thumb.addEventListener("pointerdown", onPointerDown);
    thumb.addEventListener("pointermove", onPointerMove);
    thumb.addEventListener("pointerup", onPointerUp);
    thumb.addEventListener("pointercancel", onPointerUp);

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => update())
        : null;
    if (ro) {
      ro.observe(scrollEl);
      ro.observe(hostEl);
    }

    const binding = {
      update,
      destroy() {
        scrollEl.removeEventListener("scroll", onScroll);
        thumb.removeEventListener("pointerdown", onPointerDown);
        thumb.removeEventListener("pointermove", onPointerMove);
        thumb.removeEventListener("pointerup", onPointerUp);
        thumb.removeEventListener("pointercancel", onPointerUp);
        if (ro) {
          ro.disconnect();
        }
        rail.remove();
        scrollbarBindings.delete(scrollEl);
      },
    };

    scrollbarBindings.set(scrollEl, binding);
    requestAnimationFrame(update);
    return binding;
  }

  function refreshScrollbar(scrollEl) {
    const b = scrollEl && scrollbarBindings.get(scrollEl);
    if (b) {
      b.update();
    }
  }

  function setSignedIn(signedIn) {
    if (lastSignedIn === signedIn) {
      return;
    }
    lastSignedIn = signedIn;
    loginEl.classList.toggle("hidden", signedIn);
    chatEl.classList.toggle("hidden", !signedIn);
    // Do NOT focus the OAuth button on show — VS Code view focus can
    // synthesize a click/activation and open the browser unsolicited.
    if (signedIn && inputEl) {
      inputEl.focus();
    }
  }

  function setBusy(value) {
    const next = Boolean(value);
    if (busy === next) {
      if (!next) {
        hideGrokWaiting();
      }
      return;
    }
    busy = next;
    sendBtn.disabled = next;
    inputEl.disabled = next;
    cancelBtn.classList.toggle("hidden", !next);
    if (!next) {
      hideGrokWaiting();
    }
  }

  /* ——— Bottom dock wait status while prompt runs (Claude Code–style) ——— */
  const GROK_WAIT_PHRASES = [
    "Grooking",
    "Musking",
    "Launching",
    "Rocketing",
    "Starbasing",
    "Neuralinking",
    "Optimus-ing",
    "Cybertrucking",
    "Falconing",
    "Marsbound",
    "Tokenizing",
    "Reasoning thrusters",
    "Warming GPUs",
    "Aligning sats",
    "Ignition sequence",
    "Plotting trajectory",
    "Compiling vibes",
    "Summoning Grok",
    "Uncensoring thoughts",
    "Charging the flamethrower",
  ];

  let grokWaitActive = false;
  let grokWaitPhraseTimer = null;
  let grokWaitClockTimer = null;
  let grokWaitPhraseIdx = 0;
  let grokWaitStartedAt = 0;
  let grokWaitOrder = GROK_WAIT_PHRASES.slice();

  function shufflePhrases(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function formatWaitElapsed(ms) {
    const sec = Math.max(0, ms / 1000);
    // 0.0s → 0.5s → 1.0s → 1.5s …
    const stepped = Math.floor(sec * 2) / 2;
    return stepped.toFixed(1) + "s";
  }

  function showGrokWaiting() {
    if (!grokWaitDock) {
      return;
    }
    hideGrokWaiting(true);
    markHasMessages();
    grokWaitActive = true;
    grokWaitStartedAt = Date.now();
    grokWaitOrder = shufflePhrases(GROK_WAIT_PHRASES);
    grokWaitPhraseIdx = 0;

    grokWaitDock.innerHTML =
      '<div class="thinking-block grok-wait-dock-inner">' +
      '<div class="thinking-card grok-waiting-card">' +
      '<div class="thinking-toggle grok-waiting-toggle">' +
      '<span class="grok-wait-star" aria-hidden="true">' +
      '<svg width="12" height="12" viewBox="0 0 16 16" fill="none">' +
      '<path d="M8 1.6l1.7 3.6 4 .5-2.9 2.7.8 3.9L8 10.5 4.4 12.7l.8-3.9L2.3 5.7l4-.5L8 1.6z" ' +
      'stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" fill="none"/>' +
      "</svg>" +
      "</span>" +
      '<span class="thinking-summary">' +
      '<span class="thinking-title grok-waiting-phrase"></span>' +
      '<span class="thinking-dots" aria-hidden="true"></span>' +
      '<span class="grok-waiting-timer" data-wait-timer>0.0s</span>' +
      "</span>" +
      "</div></div></div>";

    grokWaitDock.classList.remove("hidden");
    grokWaitDock.hidden = false;
    grokWaitDock.classList.remove("is-leaving");

    const phraseEl = grokWaitDock.querySelector(".grok-waiting-phrase");
    const timerEl = grokWaitDock.querySelector("[data-wait-timer]");

    function setPhrase(text, animate) {
      if (!phraseEl) {
        return;
      }
      const clean = String(text || "").replace(/…\s*$|\.\.\.\s*$/g, "");
      if (animate) {
        phraseEl.classList.add("is-swap");
        window.setTimeout(() => {
          if (phraseEl) {
            phraseEl.textContent = clean;
            phraseEl.classList.remove("is-swap");
          }
        }, 160);
      } else {
        phraseEl.textContent = clean;
      }
    }

    function tickClock() {
      if (!grokWaitActive || !timerEl) {
        return;
      }
      timerEl.textContent = formatWaitElapsed(Date.now() - grokWaitStartedAt);
    }

    setPhrase(grokWaitOrder[0], false);
    tickClock();

    // Phrase rotation
    grokWaitPhraseTimer = window.setInterval(() => {
      if (!grokWaitActive) {
        return;
      }
      grokWaitPhraseIdx = (grokWaitPhraseIdx + 1) % grokWaitOrder.length;
      setPhrase(grokWaitOrder[grokWaitPhraseIdx], true);
    }, 1800);

    // Elapsed timer — update every 100ms so 0.5s steps feel live
    grokWaitClockTimer = window.setInterval(tickClock, 100);
  }

  /* ——— Active subagents dock ——— */
  let subagentDockCollapsed = false;
  let lastSubagentDockKey = "";
  let subagentIdleHideTimer = null;

  function escapeAttr(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function subagentStatusLabel(status) {
    if (status === "running") {
      return "run";
    }
    if (status === "queued") {
      return "queue";
    }
    if (status === "completed") {
      return "done";
    }
    if (status === "failed") {
      return "fail";
    }
    if (status === "cancelled") {
      return "stop";
    }
    return status || "?";
  }

  function hideSubagentDock() {
    if (!subagentDock) {
      return;
    }
    subagentDock.classList.add("hidden");
    subagentDock.hidden = true;
    subagentDock.innerHTML = "";
    lastSubagentDockKey = "";
  }

  function renderSubagentDock(msg) {
    if (!subagentDock) {
      return;
    }
    const agents = Array.isArray(msg.agents) ? msg.agents : [];
    const runningCount =
      typeof msg.runningCount === "number"
        ? msg.runningCount
        : agents.filter(function (a) {
            return a.status === "running";
          }).length;
    const queuedCount =
      typeof msg.queuedCount === "number"
        ? msg.queuedCount
        : agents.filter(function (a) {
            return a.status === "queued";
          }).length;
    const activeCount =
      typeof msg.activeCount === "number"
        ? msg.activeCount
        : runningCount + queuedCount;
    const maxC =
      typeof msg.maxConcurrent === "number" ? msg.maxConcurrent : 4;

    if (!agents.length) {
      hideSubagentDock();
      return;
    }

    // After all finish, keep recent rows visible briefly then collapse dock
    if (subagentIdleHideTimer) {
      clearTimeout(subagentIdleHideTimer);
      subagentIdleHideTimer = null;
    }
    if (activeCount === 0) {
      subagentIdleHideTimer = setTimeout(function () {
        hideSubagentDock();
      }, 12_000);
    }

    const key = JSON.stringify({
      agents: agents.map(function (a) {
        return {
          id: a.id,
          status: a.status,
          steps: a.steps,
          lastTool: a.lastTool,
          summary: a.summary,
          live: a.liveText ? a.liveText.slice(-80) : "",
        };
      }),
      runningCount: runningCount,
      queuedCount: queuedCount,
      collapsed: subagentDockCollapsed,
    });
    if (key === lastSubagentDockKey) {
      return;
    }
    lastSubagentDockKey = key;

    subagentDock.classList.remove("hidden");
    subagentDock.hidden = false;
    subagentDock.classList.toggle("is-collapsed", subagentDockCollapsed);

    const hasActive = activeCount > 0;
    // Title: prefer "N running" (what the user cares about); mention queue if any
    let titleMain;
    if (!hasActive) {
      titleMain = "<strong>Subagents</strong> · recent";
    } else if (queuedCount > 0) {
      titleMain =
        "<strong>" +
        runningCount +
        "</strong> running · " +
        queuedCount +
        " queued";
    } else {
      titleMain =
        "<strong>" +
        runningCount +
        "</strong> running subagent" +
        (runningCount === 1 ? "" : "s");
    }
    // Concurrency chip: running / max (not active/max — queued is separate)
    const titleMeta = hasActive
      ? runningCount + "/" + maxC
      : String(agents.length);

    let listHtml = "";
    agents.forEach(function (a) {
      const st = a.status || "unknown";
      const canCancel = st === "running" || st === "queued";
      const desc = escapeHtml(a.description || a.type || a.id);
      const type = escapeHtml(a.type || "");
      const subBits = [];
      if (type) {
        subBits.push(type);
      }
      if (a.lastTool && (st === "running" || st === "queued")) {
        subBits.push(escapeHtml(String(a.lastTool).slice(0, 80)));
      } else if (a.summary) {
        subBits.push(escapeHtml(String(a.summary).slice(0, 100)));
      } else if (a.error) {
        subBits.push(escapeHtml(String(a.error).slice(0, 100)));
      }
      const live =
        a.liveText && (st === "running" || st === "queued")
          ? String(a.liveText).trim().slice(-220)
          : "";
      listHtml +=
        '<div class="subagent-row" data-id="' +
        escapeAttr(a.id) +
        '">' +
        '<span class="subagent-row-badge is-' +
        escapeAttr(st) +
        '">' +
        escapeHtml(subagentStatusLabel(st)) +
        "</span>" +
        '<div class="subagent-row-main">' +
        '<div class="subagent-row-desc" title="' +
        escapeAttr(a.description || "") +
        '">' +
        desc +
        "</div>" +
        (subBits.length
          ? '<div class="subagent-row-sub">' + subBits.join(" · ") + "</div>"
          : "") +
        "</div>" +
        '<div class="subagent-row-side">' +
        (typeof a.steps === "number"
          ? '<span class="subagent-row-steps">' + a.steps + " steps</span>"
          : "") +
        (canCancel
          ? '<button type="button" class="subagent-row-cancel" data-cancel-id="' +
            escapeAttr(a.id) +
            '" title="Cancel this subagent">Cancel</button>'
          : "") +
        "</div>" +
        (live
          ? '<pre class="subagent-row-live">' + escapeHtml(live) + "</pre>"
          : "") +
        "</div>";
    });

    subagentDock.innerHTML =
      '<div class="subagent-dock-card">' +
      '<div class="subagent-dock-head-row">' +
      '<button type="button" class="subagent-dock-head" id="subagentDockToggle" aria-expanded="' +
      (subagentDockCollapsed ? "false" : "true") +
      '">' +
      '<span class="subagent-dock-pulse' +
      (hasActive ? "" : " is-idle") +
      '" aria-hidden="true"></span>' +
      '<span class="subagent-dock-title">' +
      titleMain +
      "</span>" +
      '<span class="subagent-dock-meta">' +
      escapeHtml(titleMeta) +
      "</span>" +
      '<svg class="subagent-dock-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
      '<path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>" +
      "</button>" +
      (hasActive
        ? '<div class="subagent-dock-actions">' +
          '<button type="button" class="subagent-dock-btn is-danger" id="subagentCancelAll" title="Cancel all running subagents">Cancel all</button>' +
          "</div>"
        : "") +
      "</div>" +
      '<div class="subagent-dock-list">' +
      listHtml +
      "</div>" +
      "</div>";

    const toggle = document.getElementById("subagentDockToggle");
    if (toggle) {
      toggle.addEventListener("click", function (e) {
        e.preventDefault();
        subagentDockCollapsed = !subagentDockCollapsed;
        subagentDock.classList.toggle("is-collapsed", subagentDockCollapsed);
        toggle.setAttribute(
          "aria-expanded",
          subagentDockCollapsed ? "false" : "true"
        );
        lastSubagentDockKey = "";
      });
    }
    const cancelAll = document.getElementById("subagentCancelAll");
    if (cancelAll) {
      cancelAll.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        vscode.postMessage({ type: "cancelAllSubagents" });
      });
    }
    subagentDock.querySelectorAll("[data-cancel-id]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute("data-cancel-id");
        if (id) {
          vscode.postMessage({ type: "cancelSubagent", id: id });
        }
      });
    });
  }

  function hideGrokWaiting(immediate) {
    if (grokWaitPhraseTimer) {
      window.clearInterval(grokWaitPhraseTimer);
      grokWaitPhraseTimer = null;
    }
    if (grokWaitClockTimer) {
      window.clearInterval(grokWaitClockTimer);
      grokWaitClockTimer = null;
    }
    grokWaitActive = false;
    if (!grokWaitDock) {
      return;
    }
    if (immediate) {
      grokWaitDock.classList.add("hidden");
      grokWaitDock.hidden = true;
      grokWaitDock.innerHTML = "";
      grokWaitDock.classList.remove("is-leaving");
      return;
    }
    if (grokWaitDock.classList.contains("hidden") || grokWaitDock.hidden) {
      return;
    }
    grokWaitDock.classList.add("is-leaving");
    window.setTimeout(() => {
      if (!grokWaitActive && grokWaitDock) {
        grokWaitDock.classList.add("hidden");
        grokWaitDock.hidden = true;
        grokWaitDock.innerHTML = "";
        grokWaitDock.classList.remove("is-leaving");
      }
    }, 180);
  }

  /* ——— In-app toast notifications (top-right) ——— */
  const toastTimers = new Map();
  let toastLocalSeq = 0;

  function toastIconHtml(variant) {
    if (variant === "loading") {
      return '<span class="toast-spinner" aria-hidden="true"></span>';
    }
    if (variant === "success") {
      return "✓";
    }
    if (variant === "error") {
      return "!";
    }
    if (variant === "warning") {
      return "⚠";
    }
    return "i";
  }

  function defaultToastDuration(variant, hasActions) {
    if (hasActions || variant === "loading") {
      return 0;
    }
    if (variant === "error") {
      return 6500;
    }
    if (variant === "warning") {
      return 5200;
    }
    return 4200;
  }

  function showToast(msg) {
    if (!toastStack || !msg || !msg.message) {
      return;
    }
    let variant = msg.variant;
    if (!variant && msg.ok !== undefined) {
      variant = msg.ok ? "success" : "error";
    }
    if (!variant) {
      variant = "info";
    }
    const id = msg.id || "local-" + ++toastLocalSeq;
    // Replace existing with same id
    const existing = toastStack.querySelector('[data-toast-id="' + id + '"]');
    if (existing) {
      existing.remove();
      clearToastTimer(id);
    }

    const hasActions = Array.isArray(msg.actions) && msg.actions.length > 0;
    let duration =
      typeof msg.durationMs === "number"
        ? msg.durationMs
        : defaultToastDuration(variant, hasActions);

    const card = document.createElement("div");
    card.className = "toast-card " + variant;
    card.dataset.toastId = id;
    card.setAttribute("role", "status");

    const icon = document.createElement("div");
    icon.className = "toast-icon";
    icon.innerHTML = toastIconHtml(variant);
    card.appendChild(icon);

    const body = document.createElement("div");
    body.className = "toast-body";
    if (msg.title) {
      const t = document.createElement("div");
      t.className = "toast-title";
      t.textContent = msg.title;
      body.appendChild(t);
    }
    const m = document.createElement("p");
    m.className = "toast-message";
    m.textContent = msg.message;
    body.appendChild(m);
    card.appendChild(body);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Dismiss");
    close.textContent = "×";
    close.addEventListener("click", () => {
      dismissToast(id);
      // Cancel pending choice waiters on host if any
      vscode.postMessage({
        type: "toastAction",
        toastId: id,
        actionId: "dismiss",
      });
    });
    card.appendChild(close);

    if (hasActions) {
      const actions = document.createElement("div");
      actions.className = "toast-actions";
      for (const a of msg.actions) {
        if (!a || !a.id) {
          continue;
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className =
          "toast-action" + (a.primary ? " is-primary" : "");
        btn.textContent = a.label || a.id;
        btn.addEventListener("click", () => {
          vscode.postMessage({
            type: "toastAction",
            toastId: id,
            actionId: a.id,
          });
        });
        actions.appendChild(btn);
      }
      card.appendChild(actions);
    }

    if (duration > 0) {
      const bar = document.createElement("div");
      bar.className = "toast-progress";
      const fill = document.createElement("i");
      fill.style.animationDuration = duration + "ms";
      bar.appendChild(fill);
      card.appendChild(bar);
      const t = window.setTimeout(() => dismissToast(id), duration);
      toastTimers.set(id, t);
    }

    toastStack.appendChild(card);
    // Cap stack height
    while (toastStack.children.length > 5) {
      const oldest = toastStack.firstElementChild;
      if (oldest && oldest.dataset.toastId) {
        dismissToast(oldest.dataset.toastId);
      } else {
        break;
      }
    }
  }

  function updateToast(msg) {
    if (!toastStack || !msg || !msg.id) {
      return;
    }
    const card = toastStack.querySelector(
      '[data-toast-id="' + msg.id + '"]'
    );
    if (!card) {
      // Recreate if missing
      showToast(msg);
      return;
    }
    if (msg.variant) {
      card.className = "toast-card " + msg.variant;
      const icon = card.querySelector(".toast-icon");
      if (icon) {
        icon.innerHTML = toastIconHtml(msg.variant);
      }
    }
    if (msg.title !== undefined) {
      let titleEl = card.querySelector(".toast-title");
      if (msg.title) {
        if (!titleEl) {
          titleEl = document.createElement("div");
          titleEl.className = "toast-title";
          const body = card.querySelector(".toast-body");
          if (body) {
            body.insertBefore(titleEl, body.firstChild);
          }
        }
        titleEl.textContent = msg.title;
      } else if (titleEl) {
        titleEl.remove();
      }
    }
    if (msg.message !== undefined) {
      const m = card.querySelector(".toast-message");
      if (m) {
        m.textContent = msg.message;
      }
    }
    if (typeof msg.durationMs === "number") {
      clearToastTimer(msg.id);
      const oldBar = card.querySelector(".toast-progress");
      if (oldBar) {
        oldBar.remove();
      }
      if (msg.durationMs > 0) {
        const bar = document.createElement("div");
        bar.className = "toast-progress";
        const fill = document.createElement("i");
        fill.style.animationDuration = msg.durationMs + "ms";
        bar.appendChild(fill);
        card.appendChild(bar);
        const t = window.setTimeout(
          () => dismissToast(msg.id),
          msg.durationMs
        );
        toastTimers.set(msg.id, t);
      }
    }
  }

  function clearToastTimer(id) {
    const t = toastTimers.get(id);
    if (t) {
      window.clearTimeout(t);
      toastTimers.delete(id);
    }
  }

  function dismissToast(id) {
    if (!toastStack || !id) {
      return;
    }
    clearToastTimer(id);
    const card = toastStack.querySelector('[data-toast-id="' + id + '"]');
    if (!card) {
      return;
    }
    card.classList.add("is-leaving");
    window.setTimeout(() => {
      if (card.parentNode) {
        card.remove();
      }
    }, 220);
  }

  function renderMcpStatus(msg) {
    const servers = Array.isArray(msg.servers) ? msg.servers : [];
    const enabled = msg.enabled !== false;
    const ready = servers.filter((s) => s.status === "ready");
    const tools = ready.reduce((n, s) => n + (s.toolCount || 0), 0);
    if (mcpStatusSub) {
      if (!enabled) {
        mcpStatusSub.textContent = "MCP disabled";
      } else if (!servers.length) {
        mcpStatusSub.textContent = "No servers in mcp.json";
      } else {
        mcpStatusSub.textContent =
          ready.length +
          "/" +
          servers.length +
          " ready · " +
          tools +
          " tool(s)";
      }
    }
    if (!mcpServerList) {
      return;
    }
    mcpServerList.innerHTML = "";
    for (const s of servers) {
      const row = document.createElement("div");
      row.className = "mcp-server-row";
      const left = document.createElement("div");
      const name = document.createElement("div");
      name.className = "mcp-server-name";
      name.textContent = s.name;
      const meta = document.createElement("div");
      meta.className = "mcp-server-meta";
      meta.textContent =
        (s.transport || "stdio") +
        (s.toolCount ? " · " + s.toolCount + " tools" : "") +
        (s.error ? " · " + s.error : "");
      left.appendChild(name);
      left.appendChild(meta);
      const badge = document.createElement("span");
      badge.className = "mcp-server-badge " + (s.status || "");
      badge.textContent = s.status || "?";
      row.appendChild(left);
      row.appendChild(badge);
      mcpServerList.appendChild(row);
    }
  }

  function formatTok(n) {
    const v = Number(n) || 0;
    if (v >= 10000) {
      return Math.round(v / 1000) + "k";
    }
    return String(v);
  }

  function skillSourceLabel(src) {
    if (!src) {
      return "?";
    }
    if (String(src).indexOf("project") === 0) {
      return "project";
    }
    if (src === "plugin") {
      return "plugin";
    }
    if (src === "bundled") {
      return "bundled";
    }
    if (String(src).indexOf("claude") >= 0) {
      return "claude";
    }
    return "user";
  }

  function renderSkillsStatus(msg) {
    const report = msg && msg.report ? msg.report : msg || {};
    const skills = Array.isArray(report.skills) ? report.skills : [];
    const count = report.count != null ? report.count : skills.length;
    const catalogBlock = report.catalogBlockTokens || 0;
    const maxBody = report.maxBodyTokens || 0;
    const bodySum = report.bodyTokens || 0;

    if (skillsStatusSub) {
      if (!count) {
        skillsStatusSub.textContent = "No skills found";
      } else {
        skillsStatusSub.textContent =
          count +
          " skill" +
          (count === 1 ? "" : "s") +
          " · catalog ~" +
          formatTok(catalogBlock) +
          " tok · max body ~" +
          formatTok(maxBody) +
          " tok";
      }
    }

    // Footer token usage — plain language (no purple banner)
    if (skillsUsageAlways) {
      if (!count) {
        skillsUsageAlways.innerHTML =
          "Always in context: <strong>0 tok</strong> (no catalog yet)";
      } else {
        skillsUsageAlways.innerHTML =
          "Always in context: <strong>~" +
          formatTok(catalogBlock) +
          " tok</strong> — short catalog of all " +
          count +
          " skill" +
          (count === 1 ? "" : "s");
      }
    }
    if (skillsUsageActive) {
      if (!count) {
        skillsUsageActive.innerHTML =
          "When a skill runs: <strong>+0 tok</strong>";
      } else {
        skillsUsageActive.innerHTML =
          "When one skill runs: <strong>+~" +
          formatTok(maxBody) +
          " tok</strong> max (full instructions for that skill)";
      }
    }
    if (skillsUsageHint) {
      if (!count) {
        skillsUsageHint.textContent =
          "Bodies are not loaded until you use /skill-name or auto-match.";
      } else {
        skillsUsageHint.textContent =
          "Bodies stay offline until activated. Sum of all bodies if every skill ran at once: ~" +
          formatTok(bodySum) +
          " tok (they never all load together).";
      }
    }

    const sectionLabel = document.getElementById("skillsSectionLabel");
    if (sectionLabel) {
      sectionLabel.textContent =
        count > 0
          ? "Installed · " + count + " skill" + (count === 1 ? "" : "s")
          : "Installed";
    }

    if (!skillsList) {
      return;
    }
    skillsList.innerHTML = "";
    // Sort by body tokens desc so heavy skills are obvious
    const sorted = skills.slice().sort(function (a, b) {
      return (b.bodyTokens || 0) - (a.bodyTokens || 0);
    });
    for (const s of sorted) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "skill-row";
      row.setAttribute("role", "listitem");
      row.title = s.skillPath || s.name;

      const left = document.createElement("div");
      left.className = "skill-row-main";
      const name = document.createElement("div");
      name.className = "skill-row-name";
      name.textContent = "/" + s.name;
      const desc = document.createElement("div");
      desc.className = "skill-row-desc";
      desc.textContent = s.description || "(no description)";
      const meta = document.createElement("div");
      meta.className = "skill-row-meta";
      // Compact path: basename of parent folder + SKILL.md, not full home path
      let pathBit = "";
      if (s.skillPath) {
        const norm = String(s.skillPath).replace(/\\/g, "/");
        const parts = norm.split("/").filter(Boolean);
        if (parts.length >= 2) {
          pathBit =
            parts[parts.length - 2] + "/" + parts[parts.length - 1];
        } else {
          pathBit = parts[parts.length - 1] || norm;
        }
      }
      const flags = [];
      if (s.disableModelInvocation) {
        flags.push("slash-only");
      }
      if (s.userInvocable === false) {
        flags.push("model-only");
      }
      meta.textContent =
        skillSourceLabel(s.source) +
        (flags.length ? " · " + flags.join(" · ") : "") +
        (pathBit ? " · " + pathBit : "");
      left.appendChild(name);
      if (s.description) {
        left.appendChild(desc);
      }
      left.appendChild(meta);

      const tok = document.createElement("div");
      tok.className = "skill-row-tokens";
      tok.innerHTML =
        '<span class="skill-tok skill-tok--body" title="Full body when activated">~' +
        formatTok(s.bodyTokens) +
        " body</span>" +
        '<span class="skill-tok skill-tok--cat" title="Catalog line always in system">~' +
        formatTok(s.catalogTokens) +
        " cat</span>";

      row.appendChild(left);
      row.appendChild(tok);
      row.addEventListener("click", function () {
        if (s.skillPath) {
          vscode.postMessage({ type: "skillsOpenPath", path: s.skillPath });
        }
      });
      skillsList.appendChild(row);
    }
  }

  function hideAllSettingsSubviews() {
    settingsRoot.classList.add("hidden");
    settingsModelView.classList.add("hidden");
    if (settingsProfileView) {
      settingsProfileView.classList.add("hidden");
    }
    if (settingsPermissionsView) {
      settingsPermissionsView.classList.add("hidden");
    }
    if (settingsSkillsView) {
      settingsSkillsView.classList.add("hidden");
    }
    if (settingsPluginsView) {
      settingsPluginsView.classList.add("hidden");
    }
  }

  function showSkillsView() {
    hideAllSettingsSubviews();
    if (settingsSkillsView) {
      settingsSkillsView.classList.remove("hidden");
    }
    vscode.postMessage({ type: "skillsRefresh" });
  }

  function showPluginsView(tab) {
    hideAllSettingsSubviews();
    if (settingsPluginsView) {
      settingsPluginsView.classList.remove("hidden");
    }
    setPluginsTab(tab || "installed");
    vscode.postMessage({ type: "pluginsRefresh" });
  }

  function setPluginsTab(tab) {
    const t = tab === "marketplace" ? "marketplace" : "installed";
    pluginsActiveTab = t;
    document.querySelectorAll(".plugins-tab").forEach(function (btn) {
      btn.classList.toggle(
        "active",
        btn.getAttribute("data-plugins-tab") === t
      );
    });
    if (pluginsInstalledPane) {
      pluginsInstalledPane.classList.toggle("hidden", t !== "installed");
    }
    if (pluginsMarketplacePane) {
      pluginsMarketplacePane.classList.toggle("hidden", t !== "marketplace");
    }
    // Footer actions: hide Reload / Open folder on Marketplace
    document.querySelectorAll("[data-plugins-footer]").forEach(function (el) {
      const scope = el.getAttribute("data-plugins-footer") || "";
      el.classList.toggle("hidden", scope !== t && scope !== "both");
    });
    const searchEl = document.getElementById("pluginsSearchInput");
    if (searchEl) {
      searchEl.placeholder =
        t === "marketplace"
          ? "Search marketplace by name…"
          : "Search installed by name…";
    }
    paintPluginsLists();
  }

  function pluginMatchesQuery(name, extra, q) {
    if (!q) {
      return true;
    }
    const n = String(name || "").toLowerCase();
    if (n.indexOf(q) >= 0) {
      return true;
    }
    const e = String(extra || "").toLowerCase();
    return e.indexOf(q) >= 0;
  }

  function renderPluginsStatus(msg) {
    pluginsCache = Array.isArray(msg.plugins) ? msg.plugins : [];
    marketplaceCache = Array.isArray(msg.marketplace) ? msg.marketplace : [];
    const enabled = pluginsCache.filter(function (p) {
      return p.enabled;
    }).length;
    if (pluginsStatusSub) {
      pluginsStatusSub.textContent = pluginsCache.length
        ? pluginsCache.length +
          " plugin" +
          (pluginsCache.length === 1 ? "" : "s") +
          " · " +
          enabled +
          " on"
        : "None installed";
    }
    paintPluginsLists();
  }

  function paintPluginsLists() {
    const q = String(pluginsSearchQuery || "")
      .trim()
      .toLowerCase();
    const installedFiltered = pluginsCache.filter(function (p) {
      return pluginMatchesQuery(p.name, p.description, q);
    });
    const marketFiltered = marketplaceCache.filter(function (m) {
      return pluginMatchesQuery(
        m.name,
        (m.description || "") + " " + (m.category || ""),
        q
      );
    });

    if (pluginsInstalledLabel) {
      pluginsInstalledLabel.textContent = q
        ? "Installed · " +
          installedFiltered.length +
          " / " +
          pluginsCache.length
        : "Installed · " + pluginsCache.length;
    }
    const marketLabel = document.getElementById("pluginsMarketplaceLabel");
    if (marketLabel) {
      marketLabel.textContent = q
        ? "Marketplace · " +
          marketFiltered.length +
          " / " +
          marketplaceCache.length
        : "Marketplace catalog";
    }

    if (pluginsList) {
      pluginsList.innerHTML = "";
      if (!pluginsCache.length) {
        const empty = document.createElement("div");
        empty.className = "plugins-empty";
        empty.textContent =
          "No plugins yet. Install from Marketplace or a local path.";
        pluginsList.appendChild(empty);
      } else if (!installedFiltered.length) {
        const empty = document.createElement("div");
        empty.className = "plugins-empty";
        empty.textContent = 'No installed plugins match “' + q + '”.';
        pluginsList.appendChild(empty);
      }
      installedFiltered.forEach(function (p) {
        const row = document.createElement("div");
        row.className =
          "plugin-row" +
          (p.enabled ? " is-enabled" : "") +
          (p.trusted ? " is-trusted" : "");
        row.setAttribute("role", "listitem");

        const main = document.createElement("div");
        main.className = "plugin-row-main";
        const title = document.createElement("div");
        title.className = "plugin-row-title";
        title.textContent = p.name + "  v" + (p.version || "0");
        const desc = document.createElement("div");
        desc.className = "plugin-row-desc";
        desc.textContent = p.description || "(no description)";
        const meta = document.createElement("div");
        meta.className = "plugin-row-meta";
        meta.textContent =
          p.scope +
          " · skills " +
          (p.skills || 0) +
          " · agents " +
          (p.agents || 0) +
          " · hooks " +
          (p.hooks || 0) +
          " · mcp " +
          (p.mcp || 0) +
          (p.trusted ? "" : " · untrusted");
        main.appendChild(title);
        main.appendChild(desc);
        main.appendChild(meta);

        const actions = document.createElement("div");
        actions.className = "plugin-row-actions";
        const en = document.createElement("button");
        en.type = "button";
        en.className = "plugin-chip" + (p.enabled ? " on" : "");
        en.textContent = p.enabled ? "On" : "Off";
        en.title = "Enable / disable";
        en.addEventListener("click", function (e) {
          e.stopPropagation();
          vscode.postMessage({
            type: "pluginsSetEnabled",
            name: p.name,
            enabled: !p.enabled,
          });
        });
        const tr = document.createElement("button");
        tr.type = "button";
        tr.className = "plugin-chip" + (p.trusted ? " trust" : "");
        tr.textContent = p.trusted ? "Trusted" : "Trust";
        tr.title = "Trust hooks & MCP from this plugin";
        tr.addEventListener("click", function (e) {
          e.stopPropagation();
          vscode.postMessage({
            type: "pluginsSetTrusted",
            name: p.name,
            trusted: !p.trusted,
          });
        });
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "plugin-chip danger";
        rm.textContent = "Remove";
        rm.addEventListener("click", function (e) {
          e.stopPropagation();
          if (window.confirm('Uninstall plugin "' + p.name + '"?')) {
            vscode.postMessage({ type: "pluginsUninstall", name: p.name });
          }
        });
        actions.appendChild(en);
        actions.appendChild(tr);
        actions.appendChild(rm);

        row.appendChild(main);
        row.appendChild(actions);
        pluginsList.appendChild(row);
      });
    }
    if (marketplaceList) {
      marketplaceList.innerHTML = "";
      if (!marketplaceCache.length) {
        const empty = document.createElement("div");
        empty.className = "plugins-empty";
        empty.textContent =
          "No marketplace catalog. Run Grok Build once or refresh cache.";
        marketplaceList.appendChild(empty);
      } else if (!marketFiltered.length) {
        const empty = document.createElement("div");
        empty.className = "plugins-empty";
        empty.textContent = 'No marketplace plugins match “' + q + '”.';
        marketplaceList.appendChild(empty);
      }
      marketFiltered.forEach(function (m) {
        const row = document.createElement("div");
        row.className =
          "plugin-row marketplace-row" + (m.installed ? " is-installed" : "");
        const main = document.createElement("div");
        main.className = "plugin-row-main";
        const title = document.createElement("div");
        title.className = "plugin-row-title";
        title.textContent =
          m.name + (m.category ? " · " + m.category : "");
        const desc = document.createElement("div");
        desc.className = "plugin-row-desc";
        desc.textContent = m.description || "";
        const meta = document.createElement("div");
        meta.className = "plugin-row-meta";
        meta.textContent = (m.sourceLabel || "").slice(0, 72);
        main.appendChild(title);
        main.appendChild(desc);
        main.appendChild(meta);
        const actions = document.createElement("div");
        actions.className = "plugin-row-actions";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "plugin-chip" + (m.installed ? " on" : " trust");
        btn.textContent = m.installed ? "Installed" : "Install";
        btn.disabled = Boolean(m.installed);
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          vscode.postMessage({
            type: "pluginsInstallMarketplace",
            name: m.name,
            source: m.source || {},
            marketplaceRoot: m.marketplaceRoot,
          });
        });
        actions.appendChild(btn);
        row.appendChild(main);
        row.appendChild(actions);
        marketplaceList.appendChild(row);
      });
    }
  }

  function applyPlanModeUi(active) {
    planModeActive = Boolean(active);
    if (planModeBtn) {
      planModeBtn.classList.toggle("is-active", planModeActive);
      planModeBtn.setAttribute("aria-pressed", planModeActive ? "true" : "false");
      planModeBtn.textContent = planModeActive ? "Plan" : "Plan";
      planModeBtn.title = planModeActive
        ? "Plan mode ON — click to return to Act mode"
        : "Plan mode OFF — click to plan before edits";
    }
    if (planModeBanner) {
      planModeBanner.classList.toggle("hidden", !planModeActive);
    }
    document.body.classList.toggle("plan-mode-on", planModeActive);
  }

  function showPlanReview(msg) {
    planReviewRequestId = msg.requestId || "";
    if (planReviewSummary) {
      planReviewSummary.textContent = msg.summary
        ? msg.summary
        : msg.planPath
          ? "Plan file: " + msg.planPath
          : "Review the plan below";
    }
    if (planReviewBody) {
      const raw =
        msg.plan && String(msg.plan).trim()
          ? String(msg.plan)
          : "";
      if (!raw) {
        planReviewBody.innerHTML =
          '<p class="md-p plan-review-empty">' +
          "No plan written yet — Approve will leave Plan mode so you can implement, " +
          "or Request changes to keep planning." +
          "</p>";
      } else {
        // Render markdown like chat (headings, lists, code, tables…)
        planReviewBody.innerHTML = renderMarkdown(raw);
        highlightCodeBlocks(planReviewBody);
        if (typeof enhancePathLinks === "function") {
          try {
            enhancePathLinks(planReviewBody);
          } catch (_e) {
            /* ignore */
          }
        }
      }
      planReviewBody.scrollTop = 0;
    }
    if (planReviewFeedback) {
      planReviewFeedback.value = "";
    }
    if (planReviewOverlay) {
      planReviewOverlay.classList.remove("hidden");
    }
  }

  function hidePlanReview() {
    if (planReviewOverlay) {
      planReviewOverlay.classList.add("hidden");
    }
    planReviewRequestId = "";
  }

  function submitPlanReview(action) {
    if (!planReviewRequestId) {
      hidePlanReview();
      return;
    }
    const feedback =
      planReviewFeedback && planReviewFeedback.value
        ? planReviewFeedback.value.trim()
        : "";
    vscode.postMessage({
      type: "planReviewResult",
      requestId: planReviewRequestId,
      action: action,
      feedback: feedback || undefined,
    });
    hidePlanReview();
  }

  function showAskUser(msg) {
    askUserRequestId = msg.requestId || "";
    askUserSelected = [];
    askUserAllowFree = msg.allowFreeText !== false;
    if (askUserQuestion) {
      askUserQuestion.textContent = msg.question || "";
    }
    if (askUserOptions) {
      askUserOptions.innerHTML = "";
      const opts = Array.isArray(msg.options) ? msg.options : [];
      opts.forEach(function (o) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ask-user-option";
        btn.dataset.id = o.id;
        btn.textContent = o.label;
        btn.addEventListener("click", function () {
          const id = o.id;
          // single-select toggle
          askUserSelected = [id];
          askUserOptions.querySelectorAll(".ask-user-option").forEach(function (el) {
            el.classList.toggle("is-selected", el.dataset.id === id);
          });
        });
        askUserOptions.appendChild(btn);
      });
    }
    if (askUserFreeWrap) {
      askUserFreeWrap.classList.toggle("hidden", !askUserAllowFree);
    }
    if (askUserFreeText) {
      askUserFreeText.value = "";
    }
    if (askUserOverlay) {
      askUserOverlay.classList.remove("hidden");
    }
  }

  function hideAskUser() {
    if (askUserOverlay) {
      askUserOverlay.classList.add("hidden");
    }
    askUserRequestId = "";
    askUserSelected = [];
  }

  function submitAskUser(cancelled) {
    if (!askUserRequestId) {
      hideAskUser();
      return;
    }
    const free =
      askUserFreeText && askUserFreeText.value
        ? askUserFreeText.value.trim()
        : "";
    if (!cancelled && !askUserSelected.length && !free) {
      // require something
      if (askUserFreeText) {
        askUserFreeText.focus();
      }
      return;
    }
    vscode.postMessage({
      type: "askUserResult",
      requestId: askUserRequestId,
      selectedIds: cancelled ? undefined : askUserSelected.slice(),
      freeText: cancelled ? undefined : free || undefined,
      cancelled: Boolean(cancelled),
    });
    hideAskUser();
  }

  function updateEmpty() {
    emptyState.classList.toggle("hidden", hasMessages);
    if (messagesHost) {
      messagesHost.style.display = hasMessages ? "" : "none";
    }
    refreshScrollbar(messagesEl);
  }

  function markHasMessages() {
    hasMessages = true;
    updateEmpty();
  }

  function resetMessagesUi() {
    hideGrokWaiting();
    hasMessages = false;
    messagesEl.innerHTML = "";
    assistantBodies.clear();
    pendingImages = [];
    renderPendingImages();
    hideMentions();
    updateEmpty();
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** Named palette for {color:text} markup (also #hex). */
  const COLOR_NAMES = {
    red: "#f87171",
    rose: "#fb7185",
    pink: "#f472b6",
    orange: "#fb923c",
    amber: "#fbbf24",
    yellow: "#facc15",
    lime: "#a3e635",
    green: "#4ade80",
    emerald: "#34d399",
    teal: "#2dd4bf",
    cyan: "#22d3ee",
    sky: "#38bdf8",
    blue: "#60a5fa",
    indigo: "#818cf8",
    violet: "#a78bfa",
    purple: "#c084fc",
    fuchsia: "#e879f9",
    gray: "#9ca3af",
    grey: "#9ca3af",
    muted: "#9a9a9a",
    white: "#f5f5f5",
    accent: "#a78bfa",
    heavy: "#fbbf24",
    success: "#4ade80",
    warn: "#fbbf24",
    warning: "#fbbf24",
    error: "#f87171",
    danger: "#f87171",
    info: "#60a5fa",
  };

  function resolveColorToken(token) {
    const t = String(token || "").trim();
    if (!t) {
      return null;
    }
    if (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$/.test(t)) {
      return t;
    }
    const named = COLOR_NAMES[t.toLowerCase()];
    return named || null;
  }

  /**
   * Colored spans: {red:word}  {orange:SuperGrok Heavy}  {#22c55e:OK}
   * Safe: only known names or #hex; content is HTML-escaped.
   */
  function applyColorMarkup(escapedText) {
    return escapedText.replace(
      /\{((?:#[0-9a-fA-F]{3,8})|[a-zA-Z][\w-]*)\s*:\s*([^}]+)\}/g,
      (full, colorTok, body) => {
        const color = resolveColorToken(colorTok);
        if (!color) {
          return full;
        }
        const cls = colorTok.startsWith("#")
          ? "c c-custom"
          : "c c-" + colorTok.toLowerCase().replace(/[^a-z0-9-]/g, "");
        return (
          `<span class="${cls}" style="color:${color}"` +
          ` data-c="${escapeHtml(colorTok)}">${body}</span>`
        );
      }
    );
  }

  /** Inline markdown: code, colors, bold, italic, links. Input is raw (unescaped). */
  function renderInline(text) {
    let html = escapeHtml(text);
    html = html.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    const codeChunks = [];
    html = html.replace(/<code>[\s\S]*?<\/code>/g, (chunk) => {
      codeChunks.push(chunk);
      return `\u0000CODE${codeChunks.length - 1}\u0000`;
    });
    html = applyColorMarkup(html);
    // Links [text](url)
    html = html.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a class="md-link" href="$2" rel="noreferrer">$1</a>'
    );
    html = html
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/_([^_]+)_/g, "<em>$1</em>");
    html = html.replace(
      /\u0000CODE(\d+)\u0000/g,
      (_, i) => codeChunks[Number(i)]
    );
    return html;
  }

  function isTableSep(line) {
    return /^\s*\|?[\s\-:|]+\|[\s\-:|]+\|?\s*$/.test(line) && /[-:]/.test(line);
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) {
      s = s.slice(1);
    }
    if (s.endsWith("|")) {
      s = s.slice(0, -1);
    }
    return s.split("|").map((c) => c.trim());
  }

  function renderTable(headerLine, bodyLines) {
    const heads = splitTableRow(headerLine);
    let html =
      '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
    for (const h of heads) {
      html += `<th>${renderInline(h)}</th>`;
    }
    html += "</tr></thead><tbody>";
    for (const row of bodyLines) {
      const cells = splitTableRow(row);
      html += "<tr>";
      for (let i = 0; i < heads.length; i++) {
        html += `<td>${renderInline(cells[i] || "")}</td>`;
      }
      html += "</tr>";
    }
    html += "</tbody></table></div>";
    return html;
  }

  /** Normalize fence tags to highlight.js language ids. */
  function normalizeLang(lang) {
    const raw = String(lang || "").trim().toLowerCase();
    if (!raw) {
      return "";
    }
    const aliases = {
      js: "javascript",
      jsx: "javascript",
      mjs: "javascript",
      cjs: "javascript",
      ts: "typescript",
      tsx: "typescript",
      py: "python",
      rb: "ruby",
      rs: "rust",
      sh: "bash",
      shell: "bash",
      zsh: "bash",
      yml: "yaml",
      md: "markdown",
      cs: "csharp",
      "c#": "csharp",
      "c++": "cpp",
      hpp: "cpp",
      h: "c",
      kt: "kotlin",
      dockerfile: "docker",
      ps1: "powershell",
      pwsh: "powershell",
      text: "plaintext",
      txt: "plaintext",
    };
    return aliases[raw] || raw;
  }

  const COPY_ICON =
    '<svg class="md-copy-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/>' +
    '<path d="M5 15V5a2 2 0 0 1 2-2h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
    "</svg>";
  const CHECK_ICON =
    '<svg class="md-copy-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    "</svg>";

  /**
   * Parse fence info: "ts", "typescript src/a.ts", "ts:src/a.ts", "src/a.ts"
   */
  function parseFenceInfo(info) {
    const raw = String(info || "").trim();
    if (!raw) {
      return { lang: "", path: "" };
    }
    // lang:path or lang path
    let m = /^([\w#+.-]+)\s*[:\s]\s*([^\s].*)$/.exec(raw);
    if (m && (m[2].includes("/") || m[2].includes("\\") || m[2].includes("."))) {
      return { lang: m[1], path: m[2].trim() };
    }
    // bare path-like
    if (/[/\\]/.test(raw) || /\.\w{1,8}$/.test(raw)) {
      return { lang: "", path: raw };
    }
    return { lang: raw, path: "" };
  }

  function guessPathFromCode(code) {
    const lines = String(code || "").split(/\r?\n/).slice(0, 5);
    for (const line of lines) {
      const t = line.trim();
      // // path/to/file.ts  or # path
      let m = /^(?:\/\/|#|--)\s*((?:[\w./\\-]+\/)*[\w.-]+\.\w+)\s*$/.exec(t);
      if (m) {
        return m[1];
      }
      // file: path
      m = /^(?:file|path)\s*:\s*(.+)$/i.exec(t);
      if (m) {
        return m[1].trim();
      }
    }
    return "";
  }

  function renderCodeBlock(langInfo, code, opts) {
    const body = code.replace(/\n$/, "");
    const parsed = parseFenceInfo(langInfo);
    const pathGuess = parsed.path || guessPathFromCode(body);
    const norm = normalizeLang(parsed.lang);
    const displayLang = (parsed.lang || norm || "code").trim() || "code";
    const doHighlight = !(opts && opts.plain);
    let highlighted = "";
    if (doHighlight) {
      try {
        if (typeof hljs !== "undefined") {
          if (norm && hljs.getLanguage(norm)) {
            highlighted = hljs.highlight(body, {
              language: norm,
              ignoreIllegals: true,
            }).value;
          } else if (body.length < 12000) {
            highlighted = hljs.highlightAuto(body).value;
          }
        }
      } catch (_e) {
        highlighted = "";
      }
    }
    if (!highlighted) {
      highlighted = escapeHtml(body);
    }
    const langClass = norm
      ? `language-${escapeHtml(norm)}`
      : "language-plaintext";
    const pathAttr = pathGuess
      ? ` data-path="${escapeHtml(pathGuess)}"`
      : "";
    const pathLabel = pathGuess
      ? `<button type="button" class="md-code-path path-link" data-path="${escapeHtml(pathGuess)}" title="Open ${escapeHtml(pathGuess)}">${escapeHtml(pathGuess)}</button>`
      : "";
    const actions =
      `<div class="md-code-actions">` +
      (pathGuess
        ? `<button type="button" class="md-code-btn md-code-apply" data-act="apply" title="Apply to file">Apply</button>` +
          `<button type="button" class="md-code-btn md-code-diff" data-act="diff" title="Preview diff">Diff</button>`
        : "") +
      `<button type="button" class="md-code-btn md-code-insert" data-act="insert" title="Insert at cursor">Insert</button>` +
      `<button type="button" class="md-code-copy" data-act="copy" title="Copy code" aria-label="Copy code">` +
      COPY_ICON +
      `</button>` +
      `</div>`;
    const header =
      `<div class="md-code-header">` +
      `<div class="md-code-meta">` +
      `<span class="md-code-lang">${escapeHtml(displayLang)}</span>` +
      pathLabel +
      `</div>` +
      actions +
      `</div>`;
    return (
      `<div class="md-code"${pathAttr}>` +
      header +
      `<pre class="hljs"><code class="hljs ${langClass}">${highlighted}</code></pre>` +
      `<div class="md-code-diff-panel hidden" data-diff-panel></div>` +
      `</div>`
    );
  }

  async function copyCodeFromBlock(block, btn) {
    const codeEl = block.querySelector("pre code");
    const text = codeEl ? codeEl.textContent || "" : "";
    if (!text) {
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      btn.classList.add("copied");
      btn.setAttribute("title", "Copied!");
      const prev = btn.innerHTML;
      btn.innerHTML = CHECK_ICON;
      window.setTimeout(() => {
        btn.classList.remove("copied");
        btn.setAttribute("title", "Copy code");
        btn.innerHTML = prev.includes("md-copy-icon") ? COPY_ICON : prev;
      }, 1600);
    } catch (_e) {
      btn.setAttribute("title", "Copy failed");
    }
  }

  function getCodeBlockText(block) {
    const codeEl = block.querySelector("pre code");
    return codeEl ? codeEl.textContent || "" : "";
  }

  /**
   * Linkify paths like src/foo.ts:12 or D:\a\b.ts:3:1 in non-code regions.
   */
  function enhancePathLinks(root) {
    if (!root) {
      return;
    }
    // Tool targets already have data-path on path-link buttons
    root.querySelectorAll(".tool-target:not(.path-enhanced)").forEach((el) => {
      el.classList.add("path-enhanced");
      const t = (el.textContent || "").trim();
      // strip leading $ for bash
      const cleaned = t.replace(/^\$\s+/, "");
      const parsed = parsePathRef(cleaned);
      if (parsed) {
        el.classList.add("path-link");
        el.setAttribute("data-path", parsed.path);
        if (parsed.line) {
          el.setAttribute("data-line", String(parsed.line));
        }
        if (parsed.column) {
          el.setAttribute("data-column", String(parsed.column));
        }
        el.setAttribute("title", "Open " + parsed.path);
        el.setAttribute("role", "link");
        el.tabIndex = 0;
      }
    });

    const walk = (node) => {
      if (!node) {
        return;
      }
      if (node.nodeType === 1) {
        const tag = node.tagName;
        if (
          tag === "PRE" ||
          tag === "CODE" ||
          tag === "A" ||
          tag === "BUTTON" ||
          node.classList.contains("path-link") ||
          node.classList.contains("md-code") ||
          node.classList.contains("tool-target")
        ) {
          return;
        }
        Array.from(node.childNodes).forEach(walk);
        return;
      }
      if (node.nodeType !== 3) {
        return;
      }
      const text = node.nodeValue || "";
      // path/to/file.ext or path:12 or path:12:3 (also Windows drive)
      const re =
        /((?:[A-Za-z]:)?(?:[\w.-]+[\\/])+[\w.-]+\.\w{1,12}|\b[\w.-]+\.\w{1,12})(?::(\d{1,6})(?::(\d{1,4}))?)?/g;
      if (!re.test(text)) {
        return;
      }
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        // Avoid matching middle of emails / words
        if (m.index > 0) {
          const prev = text[m.index - 1];
          if (prev && /[\w@]/.test(prev)) {
            continue;
          }
        }
        if (m.index > last) {
          frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        }
        const full = m[0];
        const p = m[1];
        if (
          /^(https?|www|com|org|json|js|ts|tsx|css|md)$/i.test(p) ||
          p.length < 3
        ) {
          frag.appendChild(document.createTextNode(full));
        } else {
          const a = document.createElement("button");
          a.type = "button";
          a.className = "path-link";
          a.textContent = full;
          a.setAttribute("data-path", p.replace(/\\/g, "/"));
          if (m[2]) {
            a.setAttribute("data-line", m[2]);
          }
          if (m[3]) {
            a.setAttribute("data-column", m[3]);
          }
          a.title = "Open " + p;
          frag.appendChild(a);
        }
        last = m.index + full.length;
      }
      if (last < text.length) {
        frag.appendChild(document.createTextNode(text.slice(last)));
      }
      node.parentNode.replaceChild(frag, node);
    };
    walk(root);
  }

  function parsePathRef(text) {
    const t = String(text || "").trim();
    const m =
      /^((?:[A-Za-z]:)?[\w./\\-]+\.\w{1,12}):(\d{1,6})(?::(\d{1,4}))?$/.exec(
        t
      ) || /^((?:[A-Za-z]:)?[\w./\\-]+\.\w{1,12})$/.exec(t);
    if (!m) {
      return null;
    }
    return {
      path: m[1].replace(/\\/g, "/"),
      line: m[2] ? Number(m[2]) : undefined,
      column: m[3] ? Number(m[3]) : undefined,
    };
  }

  // Event delegation — code actions + path links
  if (messagesEl) {
    messagesEl.addEventListener("click", (e) => {
      // Path links
      const pathBtn = e.target.closest(".path-link");
      if (pathBtn && !e.target.closest(".md-code-actions")) {
        e.preventDefault();
        e.stopPropagation();
        const path = pathBtn.getAttribute("data-path");
        if (path) {
          vscode.postMessage({
            type: "openPath",
            path,
            line: pathBtn.getAttribute("data-line")
              ? Number(pathBtn.getAttribute("data-line"))
              : undefined,
            column: pathBtn.getAttribute("data-column")
              ? Number(pathBtn.getAttribute("data-column"))
              : undefined,
          });
        }
        return;
      }

      const actBtn = e.target.closest("[data-act]");
      if (!actBtn || !actBtn.closest(".md-code")) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const block = actBtn.closest(".md-code");
      if (!block) {
        return;
      }
      const act = actBtn.getAttribute("data-act");
      const content = getCodeBlockText(block);
      const filePath = block.getAttribute("data-path") || "";

      if (act === "copy") {
        void copyCodeFromBlock(block, actBtn);
        return;
      }
      if (act === "insert") {
        vscode.postMessage({ type: "applyCode", mode: "insert", content });
        return;
      }
      if (act === "apply") {
        vscode.postMessage({
          type: "applyCode",
          mode: "apply",
          content,
          path: filePath || undefined,
        });
        return;
      }
      if (act === "diff") {
        if (!filePath) {
          return;
        }
        vscode.postMessage({
          type: "previewDiff",
          path: filePath,
          content,
          requestId: "diff-" + Date.now(),
        });
        block._diffRequest = true;
        return;
      }
    });
  }

  /** Re-run highlight on DOM nodes if content was set without pre-highlighting. */
  function highlightCodeBlocks(root) {
    if (typeof hljs === "undefined" || !root) {
      return;
    }
    root.querySelectorAll("pre code.hljs").forEach((block) => {
      // Already tokenized if it has .hljs-keyword etc.
      if (block.querySelector("[class^='hljs-']")) {
        return;
      }
      try {
        hljs.highlightElement(block);
      } catch (_e) {
        // ignore
      }
    });
  }

  /**
   * Block markdown: fences, headings, tables, lists, quotes, paragraphs.
   * @param {string} src
   * @param {{ plainCode?: boolean }} [opts] plainCode=true skips hljs (fast streaming)
   */
  function renderMarkdown(src, opts) {
    const raw = String(src || "").replace(/\r\n/g, "\n");
    const plainCode = Boolean(opts && opts.plainCode);
    // Split by fenced code, keep fences as tokens
    const segments = [];
    const fence = /```([\w-]*)\n?([\s\S]*?)```/g;
    let last = 0;
    let m;
    while ((m = fence.exec(raw)) !== null) {
      if (m.index > last) {
        segments.push({ type: "text", value: raw.slice(last, m.index) });
      }
      segments.push({ type: "code", lang: m[1] || "", value: m[2] });
      last = m.index + m[0].length;
    }
    if (last < raw.length) {
      segments.push({ type: "text", value: raw.slice(last) });
    }

    const out = [];
    for (const seg of segments) {
      if (seg.type === "code") {
        out.push(renderCodeBlock(seg.lang, seg.value, { plain: plainCode }));
      } else {
        out.push(renderBlocks(seg.value));
      }
    }
    return out.join("");
  }

  function renderBlocks(text) {
    const lines = text.split("\n");
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // skip extra blank lines
      if (!trimmed) {
        i += 1;
        continue;
      }

      // Headings
      const hm = /^(#{1,4})\s+(.+)$/.exec(trimmed);
      if (hm) {
        const level = hm[1].length;
        html.push(
          `<h${level} class="md-h md-h${level}">${renderInline(hm[2])}</h${level}>`
        );
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        html.push('<hr class="md-hr"/>');
        i += 1;
        continue;
      }

      // Table: header + separator + rows
      if (
        trimmed.includes("|") &&
        i + 1 < lines.length &&
        isTableSep(lines[i + 1])
      ) {
        const headerLine = lines[i];
        i += 2;
        const body = [];
        while (i < lines.length && lines[i].trim().includes("|")) {
          if (isTableSep(lines[i])) {
            i += 1;
            continue;
          }
          body.push(lines[i]);
          i += 1;
        }
        html.push(renderTable(headerLine, body));
        continue;
      }

      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        const quote = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quote.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        html.push(
          `<blockquote class="md-quote">${renderInline(quote.join(" "))}</blockquote>`
        );
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
          i += 1;
        }
        html.push(
          `<ul class="md-ul">${items
            .map((it) => `<li>${renderInline(it)}</li>`)
            .join("")}</ul>`
        );
        continue;
      }

      // Ordered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
          i += 1;
        }
        html.push(
          `<ol class="md-ol">${items
            .map((it) => `<li>${renderInline(it)}</li>`)
            .join("")}</ol>`
        );
        continue;
      }

      // Paragraph (consume until blank or next block)
      const para = [trimmed];
      i += 1;
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t) {
          break;
        }
        if (
          /^(#{1,4})\s+/.test(t) ||
          /^[-*+]\s+/.test(t) ||
          /^\d+[.)]\s+/.test(t) ||
          /^>\s?/.test(t) ||
          (t.includes("|") &&
            i + 1 < lines.length &&
            isTableSep(lines[i + 1])) ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(t)
        ) {
          break;
        }
        para.push(t);
        i += 1;
      }
      html.push(`<p class="md-p">${renderInline(para.join(" "))}</p>`);
    }

    return html.join("");
  }

  function autoGrow() {
    inputEl.style.height = "0px";
    inputEl.style.overflowY = "hidden";
    const contentH = inputEl.scrollHeight;
    const maxH = 140;
    const next = Math.min(contentH, maxH);
    inputEl.style.height = next + "px";
    inputEl.style.overflowY = contentH > maxH ? "auto" : "hidden";
    refreshScrollbar(inputEl);
  }

  function shortModelName(model) {
    if (!model) {
      return "—";
    }
    return model.replace(/^grok-/, "");
  }

  function updateModelChip() {
    if (!modelChip) {
      return;
    }
    const short = shortModelName(currentModel);
    if (modelChip.textContent !== short) {
      modelChip.textContent = short;
    }
    const title = currentModel
      ? currentModel + " · effort: " + currentEffort
      : "Current model";
    if (modelChip.title !== title) {
      modelChip.title = title;
    }
    if (settingsModelSub) {
      const sub = currentModelLabel || currentModel || "—";
      if (settingsModelSub.textContent !== sub) {
        settingsModelSub.textContent = sub;
      }
    }
    if (modelLabel) {
      const empty = currentModel
        ? (currentModelLabel || currentModel) + " · " + currentEffort
        : "";
      if (modelLabel.textContent !== empty) {
        modelLabel.textContent = empty;
      }
    }
  }

  function effortIndex(value) {
    const idx = efforts.indexOf(value);
    return idx >= 0 ? idx : Math.max(0, Math.floor((efforts.length - 1) / 2));
  }

  function setEffortByIndex(idx, notify) {
    const clamped = Math.max(0, Math.min(efforts.length - 1, idx));
    const value = efforts[clamped] || "medium";
    const changed = value !== currentEffort;
    currentEffort = value;
    renderEffortSlider();
    updateModelChip();
    if (notify && changed) {
      vscode.postMessage({ type: "setEffort", effort: value });
    }
  }

  function ensureEffortTicks() {
    if (!effortTicks) {
      return;
    }
    // Build ticks once — recreating them every render kills CSS transitions
    if (effortTicks.childElementCount === efforts.length) {
      return;
    }
    effortTicks.innerHTML = "";
    for (let i = 0; i < efforts.length; i++) {
      const tick = document.createElement("span");
      tick.className = "effort-tick";
      tick.dataset.index = String(i);
      tick.title = efforts[i];
      tick.style.pointerEvents = "auto";
      tick.style.cursor = "pointer";
      tick.addEventListener("click", (e) => {
        e.stopPropagation();
        setEffortByIndex(i, true);
      });
      effortTicks.appendChild(tick);
    }
  }

  function renderEffortSlider() {
    if (!effortSlider || !effortFill || !effortThumb) {
      return;
    }
    ensureEffortTicks();

    const n = Math.max(1, efforts.length - 1);
    const idx = effortIndex(currentEffort);
    const pct = (idx / n) * 100;

    // Double-rAF so browser applies previous position before transitioning
    const apply = () => {
      effortFill.style.width = pct + "%";
      effortThumb.style.left = pct + "%";
    };
    if (effortSlider.classList.contains("is-dragging")) {
      apply();
    } else {
      requestAnimationFrame(apply);
    }

    effortSlider.setAttribute("aria-valuenow", String(idx));
    effortSlider.setAttribute(
      "aria-valuetext",
      currentEffort +
        (EFFORT_META[currentEffort] ? ` (${EFFORT_META[currentEffort]})` : "")
    );
    effortSlider.title = `Effort: ${currentEffort}`;

    if (effortValue) {
      effortValue.textContent = currentEffort;
      effortValue.title = EFFORT_META[currentEffort] || currentEffort;
    }

    if (effortTicks) {
      const nodes = effortTicks.querySelectorAll(".effort-tick");
      nodes.forEach((tick, i) => {
        tick.classList.toggle("active", i <= idx);
        tick.classList.toggle("current", i === idx);
        tick.title = efforts[i] || "";
      });
    }
  }

  function effortIndexFromClientX(clientX) {
    if (!effortSlider) {
      return 0;
    }
    const track = effortSlider.querySelector(".effort-track");
    const rect = (track || effortSlider).getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const ratio = rect.width > 0 ? x / rect.width : 0;
    const n = Math.max(1, efforts.length - 1);
    return Math.round(ratio * n);
  }

  function bindEffortSlider() {
    if (!effortSlider) {
      return;
    }

    let dragging = false;

    function onMove(clientX) {
      setEffortByIndex(effortIndexFromClientX(clientX), true);
    }

    effortSlider.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) {
        return;
      }
      dragging = true;
      effortSlider.classList.add("is-dragging");
      effortSlider.setPointerCapture(e.pointerId);
      onMove(e.clientX);
    });
    effortSlider.addEventListener("pointermove", (e) => {
      if (!dragging) {
        return;
      }
      onMove(e.clientX);
    });
    effortSlider.addEventListener("pointerup", (e) => {
      dragging = false;
      effortSlider.classList.remove("is-dragging");
      try {
        effortSlider.releasePointerCapture(e.pointerId);
      } catch (_) {
        /* ignore */
      }
    });
    effortSlider.addEventListener("pointercancel", () => {
      dragging = false;
      effortSlider.classList.remove("is-dragging");
    });

    effortSlider.addEventListener("keydown", (e) => {
      const idx = effortIndex(currentEffort);
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        setEffortByIndex(idx + 1, true);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        setEffortByIndex(idx - 1, true);
      } else if (e.key === "Home") {
        e.preventDefault();
        setEffortByIndex(0, true);
      } else if (e.key === "End") {
        e.preventDefault();
        setEffortByIndex(efforts.length - 1, true);
      }
    });
  }

  function renderModelPicker() {
    if (!modelPickerList) {
      return;
    }
    modelPickerList.innerHTML = "";
    for (const m of models) {
      const selected = m.id === currentModel;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-pick-row" + (selected ? " selected" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      btn.innerHTML =
        `<span class="model-pick-check">${selected ? "✓" : ""}</span>` +
        `<span class="model-pick-main">` +
        `<span class="model-pick-name">${escapeHtml(m.name)}</span>` +
        `<span class="model-pick-desc-row">` +
        `<span class="model-pick-desc">${escapeHtml(m.description)}</span>` +
        `<span class="model-pick-dot" aria-hidden="true"></span>` +
        `<span class="model-pick-ctx">${escapeHtml(m.context)}</span>` +
        `</span></span>`;
      btn.addEventListener("click", () => {
        if (m.id === currentModel) {
          showSettingsRoot();
          return;
        }
        currentModel = m.id;
        currentModelLabel = m.name;
        renderModelPicker();
        updateModelChip();
        vscode.postMessage({ type: "setModel", model: m.id });
        showSettingsRoot();
      });
      modelPickerList.appendChild(btn);
    }
  }

  function applyConfig(msg) {
    useCtrlEnter = Boolean(msg.useCtrlEnterToSend);
    const nextModel = msg.model || "grok-4.5";
    const nextEffort = msg.reasoningEffort || "medium";
    const nextLabel = msg.modelLabel || nextModel;
    const nextModels = Array.isArray(msg.models) ? msg.models : [];
    const nextEfforts = Array.isArray(msg.efforts)
      ? msg.efforts
      : ["low", "medium", "high"];
    const doNotLink = Boolean(msg.doNotLinkFiles);

    const configKey = JSON.stringify({
      model: nextModel,
      effort: nextEffort,
      label: nextLabel,
      models: nextModels,
      efforts: nextEfforts,
      doNotLink,
      useCtrlEnter,
    });

    const modelChanged =
      nextModel !== currentModel ||
      nextLabel !== currentModelLabel ||
      JSON.stringify(nextModels) !== JSON.stringify(models);
    const effortChanged =
      nextEffort !== currentEffort ||
      JSON.stringify(nextEfforts) !== JSON.stringify(efforts);

    currentModel = nextModel;
    currentEffort = nextEffort;
    currentModelLabel = nextLabel;
    models = nextModels;
    efforts = nextEfforts;

    if (doNotLinkFilesToggle && doNotLinkFilesToggle.checked !== doNotLink) {
      doNotLinkFilesToggle.checked = doNotLink;
    }
    // Hide + File affordance when linking disabled
    if (addFileBtn) {
      const display = doNotLink ? "none" : "";
      if (addFileBtn.style.display !== display) {
        addFileBtn.style.display = display;
      }
    }
    if (msg.permissions) {
      applyPermissionsToUi(msg.permissions);
    }

    // Skip expensive sub-renders when config is effectively unchanged
    if (configKey === lastConfigKey) {
      return;
    }
    lastConfigKey = configKey;

    if (effortChanged) {
      renderEffortSlider();
    }
    if (modelChanged) {
      renderModelPicker();
    }
    updateModelChip();
  }

  /* ——— Sheets ——— */
  function closeAllSheets() {
    settingsSheet.classList.add("hidden");
    closeHistory();
    showSettingsRoot();
  }

  function openSettings() {
    closeHistory();
    settingsSheet.classList.remove("hidden");
    showSettingsRoot();
  }

  function showSettingsRoot() {
    settingsRoot.classList.remove("hidden");
    settingsModelView.classList.add("hidden");
    if (settingsProfileView) {
      settingsProfileView.classList.add("hidden");
    }
    if (settingsPermissionsView) {
      settingsPermissionsView.classList.add("hidden");
    }
    if (settingsSkillsView) {
      settingsSkillsView.classList.add("hidden");
    }
    if (settingsPluginsView) {
      settingsPluginsView.classList.add("hidden");
    }
  }

  function showModelPicker() {
    hideAllSettingsSubviews();
    settingsRoot.classList.add("hidden");
    settingsModelView.classList.remove("hidden");
    renderModelPicker();
  }

  function showProfileView() {
    hideAllSettingsSubviews();
    if (settingsProfileView) {
      settingsProfileView.classList.remove("hidden");
    }
    vscode.postMessage({ type: "loadProfile" });
  }

  function showPermissionsView() {
    hideAllSettingsSubviews();
    if (settingsPermissionsView) {
      settingsPermissionsView.classList.remove("hidden");
    }
  }

  function applyPermissionsToUi(p) {
    if (!p || typeof p !== "object") {
      return;
    }
    const json = JSON.stringify(p);
    if (json === lastPermissionsJson) {
      return;
    }
    lastPermissionsJson = json;
    const map = {
      toolsEnabled: "permToolsEnabled",
      allowRead: "permAllowRead",
      allowWrite: "permAllowWrite",
      confirmWrite: "permConfirmWrite",
      allowTerminal: "permAllowTerminal",
      confirmTerminal: "permConfirmTerminal",
      terminalBlockDefaults: "permTerminalBlockDefaults",
    };
    for (const [key, id] of Object.entries(map)) {
      const el = document.getElementById(id);
      if (el) {
        el.checked = Boolean(p[key]);
      }
    }
    if (permMaxSteps) {
      permMaxSteps.value = String(p.maxSteps != null ? p.maxSteps : 192);
    }
    // Disable nested toggles when parent is off
    const writeOn = Boolean(p.allowWrite);
    const termOn = Boolean(p.allowTerminal);
    const toolsOn = Boolean(p.toolsEnabled);
    const setDisabled = (id, disabled) => {
      const el = document.getElementById(id);
      if (el) {
        el.disabled = disabled;
        const row = el.closest(".settings-row");
        if (row) {
          row.classList.toggle("is-disabled", disabled);
        }
      }
    };
    setDisabled("permAllowRead", !toolsOn);
    setDisabled("permAllowWrite", !toolsOn);
    setDisabled("permConfirmWrite", !toolsOn || !writeOn);
    setDisabled("permAllowTerminal", !toolsOn);
    setDisabled("permConfirmTerminal", !toolsOn || !termOn);
    setDisabled("permTerminalBlockDefaults", !toolsOn || !termOn);
    const blockSub = document.getElementById("permTerminalBlockSub");
    if (blockSub) {
      const extra = Array.isArray(p.terminalBlockPatterns)
        ? p.terminalBlockPatterns.length
        : 0;
      if (p.terminalBlockDefaults === false) {
        blockSub.textContent =
          extra > 0
            ? "Built-ins off · " + extra + " custom pattern(s)"
            : "Built-ins off · no custom patterns";
      } else {
        blockSub.textContent =
          extra > 0
            ? "Built-in system-wipe regex + " + extra + " custom"
            : "Regex filter: rm -rf /, format, diskpart…";
      }
    }
    // Allowlist textareas
    const listFields = [
      ["allowedTools", "permAllowedTools"],
      ["allowedShell", "permAllowedShell"],
      ["allowedMcp", "permAllowedMcp"],
    ];
    listFields.forEach(function (pair) {
      const el = document.getElementById(pair[1]);
      if (el && Array.isArray(p[pair[0]])) {
        el.value = p[pair[0]].join("\n");
      }
    });
    if (p.permissionMode) {
      applyPermissionModeUi(p.permissionMode);
    }
    if (permissionsSub) {
      if (!p.toolsEnabled) {
        permissionsSub.textContent = "Tools off";
      } else {
        const mode = p.permissionMode || "manual";
        const labels = {
          manual: "Manual",
          plan: "Plan",
          acceptEdits: "Accept edits",
          bypass: "Bypass",
        };
        permissionsSub.textContent =
          (labels[mode] || mode) + " · global permissions";
      }
    }
  }

  const PERM_MODE_LABELS = {
    manual: "Manual",
    plan: "Plan",
    acceptEdits: "Auto-edit",
    bypass: "Bypass",
  };
  let currentPermMode = "manual";

  function applyPermissionModeUi(mode) {
    const m =
      mode === "plan" ||
      mode === "acceptEdits" ||
      mode === "bypass" ||
      mode === "manual"
        ? mode
        : "manual";
    currentPermMode = m;
    const btn = document.getElementById("permModeBtn");
    if (btn) {
      btn.textContent = PERM_MODE_LABELS[m] || m;
      btn.dataset.mode = m;
      btn.classList.toggle("is-plan", m === "plan");
      btn.classList.toggle("is-bypass", m === "bypass");
      btn.classList.toggle("is-auto", m === "acceptEdits");
    }
    document.querySelectorAll(".perm-mode-item").forEach(function (el) {
      el.classList.toggle(
        "is-active",
        el.getAttribute("data-mode") === m
      );
    });
    // Keep plan banner in sync when mode is plan
    if (m === "plan") {
      applyPlanModeUi(true);
    } else if (planModeActive && m !== "plan") {
      // Host owns planModeState; don't fight it unless mode left plan
    }
  }

  function renderProfile(msg) {
    const loading = Boolean(msg.loading);
    const profile = msg.profile;
    if (profileLoading) {
      profileLoading.classList.toggle("hidden", !loading);
    }
    if (profileEmpty) {
      profileEmpty.classList.toggle("hidden", loading || Boolean(profile));
    }
    if (profileContent) {
      profileContent.classList.toggle("hidden", loading || !profile);
    }
    if (!profile || loading) {
      return;
    }
    if (profileName) {
      profileName.textContent = profile.name || "—";
    }
    if (profileHandle) {
      profileHandle.textContent = profile.handle || "";
    }
    if (profilePlan) {
      const plan = (profile.plan || "").trim();
      profilePlan.textContent = plan;
      profilePlan.classList.toggle("hidden", !plan);
      profilePlan.classList.remove(
        "plan-heavy",
        "plan-free",
        "plan-lite",
        "plan-supergrok"
      );
      const key = plan.toLowerCase();
      if (key.includes("heavy")) {
        profilePlan.classList.add("plan-heavy");
      } else if (key === "free") {
        profilePlan.classList.add("plan-free");
      } else if (key.includes("lite")) {
        profilePlan.classList.add("plan-lite");
      } else if (key.includes("supergrok") || key === "supergrok") {
        profilePlan.classList.add("plan-supergrok");
      }
      profilePlan.title = plan;
    }
    if (profileAvatar) {
      profileAvatar.textContent = profile.initials || "G";
      if (profile.avatarUrl) {
        profileAvatar.style.backgroundImage = `url("${profile.avatarUrl}")`;
        profileAvatar.textContent = "";
      } else {
        profileAvatar.style.backgroundImage = "";
      }
    }
    if (profileUsage) {
      profileUsage.innerHTML = "";
      const usage = Array.isArray(profile.usage) ? profile.usage : [];
      if (profileUsageEmpty) {
        profileUsageEmpty.classList.toggle("hidden", usage.length > 0);
      }
      for (const bar of usage) {
        const pct = Math.max(0, Math.min(100, Number(bar.percent) || 0));
        let tone = "";
        if (pct >= 90) {
          tone = " critical";
        } else if (pct >= 70) {
          tone = " high";
        }
        const el = document.createElement("div");
        el.className = "usage-bar-card";
        el.innerHTML =
          `<div class="usage-bar-head">` +
          `<span class="usage-bar-label">${escapeHtml(bar.label)}</span>` +
          `<span class="usage-bar-pct">${pct}%</span>` +
          `</div>` +
          `<div class="usage-track"><div class="usage-fill${tone}" style="width:0%"></div></div>` +
          `<div class="usage-bar-meta">` +
          `<span>${escapeHtml(bar.remainingLabel || bar.usedLabel || "")}</span>` +
          `<span class="usage-bar-reset">Resets ${escapeHtml(bar.resetLabel || "—")}</span>` +
          `</div>`;
        profileUsage.appendChild(el);
        const fill = el.querySelector(".usage-fill");
        // animate after paint
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (fill) {
              fill.style.width = pct + "%";
            }
          });
        });
      }
    }
    if (profileLimits) {
      profileLimits.innerHTML = "";
      const limits = Array.isArray(profile.limits) ? profile.limits : [];
      for (const row of limits) {
        const label = String(row.label || "");
        // never show Team ID / Rate limits rows
        if (/^team\s*id$/i.test(label) || /^rate\s*limits?$/i.test(label)) {
          continue;
        }
        const el = document.createElement("div");
        el.className = "profile-limit-row";
        el.innerHTML =
          `<span class="profile-limit-label">${escapeHtml(row.label)}</span>` +
          `<span class="profile-limit-value">${escapeHtml(row.value)}</span>`;
        profileLimits.appendChild(el);
      }
    }
    if (profileSource) {
      const src =
        profile.source === "live"
          ? "Loaded live · auth.x.ai + api.x.ai"
          : profile.source === "jwt"
            ? "From token claims"
            : profile.source === "api"
              ? "API key metadata"
              : "Limited local fallback";
      profileSource.textContent = src;
    }
  }

  function closeHistory() {
    if (historyPopover) {
      historyPopover.classList.add("hidden");
    }
    if (historyBtn) {
      historyBtn.setAttribute("aria-expanded", "false");
    }
  }

  function openHistory() {
    settingsSheet.classList.add("hidden");
    if (historyPopover) {
      historyPopover.classList.remove("hidden");
    }
    if (historyBtn) {
      historyBtn.setAttribute("aria-expanded", "true");
    }
    vscode.postMessage({ type: "listHistory" });
  }

  /** Relative time: 1min, 5h, 1d, 2w, … */
  function formatRelative(ts) {
    const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (sec < 60) {
      return sec <= 5 ? "now" : sec + "s";
    }
    const min = Math.floor(sec / 60);
    if (min < 60) {
      return min + "min";
    }
    const h = Math.floor(min / 60);
    if (h < 48) {
      return h + "h";
    }
    const d = Math.floor(h / 24);
    if (d < 14) {
      return d + "d";
    }
    const w = Math.floor(d / 7);
    if (w < 8) {
      return w + "w";
    }
    const mo = Math.floor(d / 30);
    if (mo < 12) {
      return mo + "mo";
    }
    return Math.floor(d / 365) + "y";
  }

  function previewText(text, max) {
    const t = String(text || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!t) {
      return "";
    }
    if (t.length <= max) {
      return t;
    }
    return t.slice(0, max).trimEnd() + "…";
  }

  function updateThinkingSummary(seg) {
    if (!seg || !seg.summaryEl) {
      return;
    }
    const live = !seg.done;
    if (live && !seg.reasoning) {
      seg.summaryEl.innerHTML =
        '<span class="thinking-title">Thinking<span class="thinking-dots"></span></span>';
      return;
    }
    const prev = previewText(seg.reasoning, PREVIEW_LEN);
    if (prev) {
      seg.summaryEl.innerHTML =
        '<span class="thinking-title">Thinking process</span>' +
        '<span class="thinking-preview"> · ' +
        escapeHtml(prev) +
        "</span>";
    } else {
      seg.summaryEl.innerHTML =
        '<span class="thinking-title">Thinking process</span>';
    }
  }

  function closeActiveThinking(entry) {
    if (!entry || !entry.currentThinking) {
      return;
    }
    const seg = entry.currentThinking;
    seg.done = true;
    if (seg.card) {
      seg.card.classList.add("done");
      seg.card.classList.remove("open");
    }
    updateThinkingSummary(seg);
    if (!seg.reasoning) {
      // hide empty thinking segments
      if (seg.block) {
        seg.block.classList.add("hidden-panel");
      }
    }
    entry.currentThinking = null;
  }

  function createThinkingSegment(entry, opts) {
    const done = Boolean(opts && opts.done);
    const block = document.createElement("div");
    block.className = "thinking-block";
    block.innerHTML =
      `<div class="thinking-card${done ? " done" : ""}" data-thinking-card>` +
      `<button type="button" class="thinking-toggle" data-thinking-toggle>` +
      `<div class="think-orb" aria-hidden="true">` +
      `<div class="think-orb-ring"></div>` +
      `<div class="think-orb-ring delay"></div>` +
      `<div class="think-orb-core"></div>` +
      `</div>` +
      `<span class="thinking-summary" data-thinking-summary></span>` +
      `</button>` +
      `<div class="thinking-body-host" data-thinking-host>` +
      `<div class="thinking-body" data-thinking-body></div>` +
      `</div>` +
      `</div>`;

    const card = block.querySelector("[data-thinking-card]");
    const host = block.querySelector("[data-thinking-host]");
    const body = block.querySelector("[data-thinking-body]");
    const toggle = block.querySelector("[data-thinking-toggle]");
    const summaryEl = block.querySelector("[data-thinking-summary]");

    const seg = {
      block,
      card,
      host,
      body,
      summaryEl,
      reasoning: (opts && opts.reasoning) || "",
      done,
    };

    toggle.addEventListener("click", () => {
      if (!seg.reasoning && seg.done) {
        return;
      }
      card.classList.toggle("open");
      requestAnimationFrame(() => {
        attachCustomScrollbar(body, host);
        refreshScrollbar(body);
        refreshScrollbar(messagesEl);
      });
    });

    attachCustomScrollbar(body, host);

    if (seg.reasoning) {
      body.textContent = seg.reasoning;
    }
    updateThinkingSummary(seg);

    // Thinking replaces the live tool caret as the "activity" indicator
    removeLiveStreamCaret(entry);
    entry.timeline.appendChild(block);
    entry.thinkingSegments.push(seg);
    entry.currentThinking = seg;
    entry.lastKind = "thinking";
    return seg;
  }

  function ensureContentSegment(entry) {
    // New content block after tools (or first content block)
    if (entry.currentBody && entry.lastKind === "content") {
      return entry.currentBody;
    }
    const wrap = document.createElement("div");
    wrap.className = "body";
    wrap.innerHTML = '<div class="body-inner" data-body></div>';
    const inner = wrap.querySelector("[data-body]");
    // Keep live caret under tools: insert content before the caret if present
    const caret = entry.liveCaret;
    if (caret && caret.parentNode === entry.timeline) {
      entry.timeline.insertBefore(wrap, caret);
    } else {
      entry.timeline.appendChild(wrap);
    }
    entry.currentBody = { wrap, body: inner, raw: "" };
    entry.body = inner; // legacy alias for finishAssistant
    entry.lastKind = "content";
    return entry.currentBody;
  }

  /** Remove mid-content blink caret while tools run. */
  function clearBodyStreaming(entry) {
    if (!entry) {
      return;
    }
    if (entry.timeline) {
      entry.timeline
        .querySelectorAll(".body-inner.body-streaming")
        .forEach((el) => {
          el.classList.remove("body-streaming");
        });
    }
    if (entry.currentBody && entry.currentBody.body) {
      entry.currentBody.body.classList.remove("body-streaming");
    }
    if (entry.body) {
      entry.body.classList.remove("body-streaming");
    }
  }

  /**
   * Pin a blinking caret under the latest tool cards (not mid-content text).
   * Content stream uses .body-streaming on .body-inner instead.
   */
  function ensureLiveStreamCaret(entry) {
    if (!entry || !entry.timeline) {
      return null;
    }
    clearBodyStreaming(entry);
    let caret = entry.liveCaret;
    if (!caret || !caret.isConnected) {
      caret = document.createElement("div");
      caret.className = "live-stream-caret";
      caret.setAttribute("aria-hidden", "true");
      entry.liveCaret = caret;
    }
    // Prefer immediately after the last tool card (before any trailing body).
    const cards = entry.timeline.querySelectorAll(".tool-card");
    const lastCard = cards.length ? cards[cards.length - 1] : null;
    if (lastCard && lastCard.parentNode === entry.timeline) {
      if (lastCard.nextSibling !== caret) {
        lastCard.after(caret);
      }
    } else {
      entry.timeline.appendChild(caret);
    }
    return caret;
  }

  function removeLiveStreamCaret(entry) {
    if (!entry) {
      return;
    }
    if (entry.liveCaret) {
      entry.liveCaret.remove();
      entry.liveCaret = null;
    }
    if (entry.timeline) {
      entry.timeline
        .querySelectorAll(".live-stream-caret")
        .forEach((el) => el.remove());
    }
  }

  function renderHistory() {
    if (!historyList) {
      return;
    }
    const filtered = historySessions;
    const json = JSON.stringify({
      sessions: filtered,
      activeId: activeSessionId,
    });

    // Same list → only flip active highlight, keep DOM nodes
    if (json === lastHistoryJson && historyList.childElementCount > 0) {
      for (const row of historyList.children) {
        const openBtn = row.querySelector("[data-open]");
        const id = openBtn && openBtn.getAttribute("data-open");
        const should = id === activeSessionId;
        if (row.classList.contains("active") !== should) {
          row.classList.toggle("active", should);
        }
      }
      return;
    }
    lastHistoryJson = json;

    historyList.innerHTML = "";
    if (historyEmpty) {
      historyEmpty.classList.toggle("hidden", filtered.length > 0);
    }
    if (!filtered.length) {
      return;
    }

    for (const s of filtered) {
      const row = document.createElement("div");
      row.className =
        "history-row" + (s.id === activeSessionId ? " active" : "");
      row.dataset.sessionId = s.id;
      row.innerHTML =
        `<button type="button" class="history-row-main" data-open="${escapeHtml(s.id)}">` +
        `<span class="history-row-title">${escapeHtml(s.title || "Untitled")}</span>` +
        `<span class="history-row-meta">${formatRelative(s.updatedAt)}</span>` +
        `</button>` +
        `<button type="button" class="history-row-del" data-del="${escapeHtml(s.id)}" title="Delete" aria-label="Delete">×</button>`;

      row.querySelector("[data-open]").addEventListener("click", () => {
        vscode.postMessage({ type: "openSession", id: s.id });
        closeAllSheets();
      });
      row.querySelector("[data-del]").addEventListener("click", (e) => {
        e.stopPropagation();
        vscode.postMessage({ type: "deleteSession", id: s.id });
      });
      historyList.appendChild(row);
    }
  }

  /* ——— Messages ——— */
  function appendUser(id, text, images, opts) {
    // Deduplicate: host may re-send after optimistic local render
    if (id) {
      const existing = messagesEl.querySelector(
        '.msg.user[data-id="' + CSS.escape(String(id)) + '"]'
      );
      if (existing) {
        if (opts && typeof opts.turnIndex === "number") {
          existing.dataset.turnIndex = String(opts.turnIndex);
          ensureRewindButton(existing, opts.turnIndex);
        }
        return existing;
      }
    }
    markHasMessages();
    const el = document.createElement("div");
    el.className = "msg user";
    el.dataset.id = id || "";
    if (opts && opts.pending) {
      el.dataset.pending = "1";
    }
    if (opts && typeof opts.turnIndex === "number") {
      el.dataset.turnIndex = String(opts.turnIndex);
    }

    // Column stack: attachments on top, text bubble below (Claude Code–style)
    const stack = document.createElement("div");
    stack.className = "user-stack";

    if (images && images.length) {
      const gallery = document.createElement("div");
      gallery.className = "user-attachments";
      let hasThumb = false;
      for (const img of images) {
        const card = document.createElement("div");
        card.className = "user-attach-card";
        if (img && img.dataUrl) {
          const frame = document.createElement("div");
          frame.className = "user-attach-frame";
          const im = document.createElement("img");
          im.className = "user-attach-img";
          im.src = img.dataUrl;
          im.alt = img.name || "Attached image";
          im.loading = "lazy";
          im.addEventListener("click", () => {
            // Lightweight lightbox: open full-size in a new tab-like overlay
            openImagePreview(img.dataUrl, img.name || "image");
          });
          frame.appendChild(im);
          card.appendChild(frame);
          hasThumb = true;
        } else if (img && img.name) {
          const ph = document.createElement("div");
          ph.className = "user-attach-placeholder";
          ph.textContent = img.name;
          card.appendChild(ph);
          hasThumb = true;
        } else {
          continue;
        }
        const meta = document.createElement("div");
        meta.className = "user-attach-meta";
        meta.textContent = img.name || "Image";
        card.appendChild(meta);
        gallery.appendChild(card);
      }
      if (hasThumb) {
        stack.appendChild(gallery);
      }
    }

    const body = (text || "").trim();
    // Skip auto-generated placeholders when the turn is image + system text only
    const isImageOnlyPlaceholder =
      /^Analyze \d+ images?$/i.test(body) ||
      /^Please analyze the attached image/i.test(body);
    const showText =
      Boolean(body) &&
      !(images && images.length && isImageOnlyPlaceholder);
    if (showText) {
      const textEl = document.createElement("div");
      textEl.className = "user-text";
      textEl.textContent = body;
      stack.appendChild(textEl);
    }

    // Row: circular rewind (top-right of prompt, Claude Code style) + stack
    const row = document.createElement("div");
    row.className = "user-msg-row";
    row.appendChild(stack);
    el.appendChild(row);
    if (opts && typeof opts.turnIndex === "number" && !opts.pending) {
      ensureRewindButton(el, opts.turnIndex);
    }
    messagesEl.appendChild(el);
    scrollBottom({ force: true });
    return el;
  }

  /** Heroicons-style arrow-uturn-left (Claude Code message action). */
  function rewindIconSvg() {
    return (
      '<svg class="user-rewind-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.25" stroke="currentColor" aria-hidden="true">' +
      '<path stroke-linecap="round" stroke-linejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3"/>' +
      "</svg>"
    );
  }

  function ensureRewindButton(el, turnIndex) {
    if (!el) {
      return;
    }
    ensureMessageActions(el, turnIndex, "user");
  }

  /**
   * Claude Code–style hover actions: Fork / Rewind code / Fork+rewind
   * (+ full rewind for user messages).
   */
  function ensureMessageActions(el, turnIndex, role) {
    if (!el || typeof turnIndex !== "number" || !Number.isFinite(turnIndex)) {
      return;
    }
    el.dataset.turnIndex = String(turnIndex);
    let wrap = el.querySelector(".msg-actions");
    if (wrap) {
      wrap.dataset.turnIndex = String(turnIndex);
      return;
    }
    wrap = document.createElement("div");
    wrap.className = "msg-actions";
    wrap.dataset.turnIndex = String(turnIndex);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "msg-actions-btn";
    btn.title = "Checkpoint actions";
    btn.setAttribute("aria-label", "Message actions");
    btn.setAttribute("aria-haspopup", "true");
    btn.innerHTML = rewindIconSvg();

    const menu = document.createElement("div");
    menu.className = "msg-actions-menu hidden";
    menu.setAttribute("role", "menu");

    const items = [
      {
        id: "fork",
        label: "Fork conversation",
        sub: "New chat from here · keep files",
      },
      {
        id: "rewindCode",
        label: "Rewind code only",
        sub: "Restore agent edits · keep full chat",
      },
      {
        id: "forkAndRewind",
        label: "Fork + rewind code",
        sub: "New chat from here · restore files",
      },
    ];
    if (role === "user") {
      items.push({
        id: "rewindFull",
        label: "Rewind chat + code",
        sub: "Drop this prompt and everything after",
      });
    }

    items.forEach(function (it) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "msg-actions-item";
      b.setAttribute("role", "menuitem");
      b.innerHTML =
        '<span class="msg-actions-item-label">' +
        escapeHtml(it.label) +
        "</span>" +
        '<span class="msg-actions-item-sub">' +
        escapeHtml(it.sub) +
        "</span>";
      b.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        menu.classList.add("hidden");
        if (busy) {
          showToast({
            variant: "warning",
            title: "Agent running",
            message: "Stop the agent first",
          });
          return;
        }
        const idx = Number(wrap.dataset.turnIndex);
        if (!Number.isFinite(idx)) {
          return;
        }
        if (it.id === "rewindFull") {
          vscode.postMessage({
            type: "rewindToTurn",
            turnIndex: idx,
            restoreFiles: true,
          });
          return;
        }
        vscode.postMessage({
          type: "messageAction",
          action: it.id,
          turnIndex: idx,
        });
      });
      menu.appendChild(b);
    });

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      document.querySelectorAll(".msg-actions-menu").forEach(function (m) {
        if (m !== menu) {
          m.classList.add("hidden");
        }
      });
      menu.classList.toggle("hidden");
    });

    wrap.appendChild(btn);
    wrap.appendChild(menu);

    if (role === "user") {
      let row = el.querySelector(".user-msg-row");
      if (!row) {
        row = document.createElement("div");
        row.className = "user-msg-row";
        while (el.firstChild) {
          row.appendChild(el.firstChild);
        }
        el.appendChild(row);
      }
      row.insertBefore(wrap, row.firstChild);
    } else {
      el.classList.add("has-msg-actions");
      el.appendChild(wrap);
    }
  }

  document.addEventListener("click", function () {
    document.querySelectorAll(".msg-actions-menu").forEach(function (m) {
      m.classList.add("hidden");
    });
  });

  function appendSystemNotice(id, text, kind) {
    markHasMessages();
    const el = document.createElement("div");
    el.className =
      "msg system-notice" +
      (kind === "success"
        ? " system-notice--success"
        : kind === "warning"
          ? " system-notice--warning"
          : "");
    el.dataset.id = id || "";
    const pre = document.createElement("pre");
    pre.className = "system-notice-body";
    pre.textContent = text || "";
    el.appendChild(pre);
    messagesEl.appendChild(el);
    scrollBottom();
  }

  /* ——— Slash command autocomplete ——— */
  function hideSlash() {
    slashItems = [];
    slashActiveIndex = 0;
    slashMode = false;
    if (mentionPopup && mentionPopup.dataset.mode === "slash") {
      mentionPopup.classList.add("hidden");
      mentionPopup.innerHTML = "";
      delete mentionPopup.dataset.mode;
    }
  }

  function getSlashAtCursor() {
    const val = inputEl.value;
    const caret = inputEl.selectionStart || 0;
    // Only when composer starts with /
    const left = val.slice(0, caret);
    if (!/^\s*\//.test(left)) {
      return null;
    }
    // Must be at beginning (optional leading space) — whole-line slash
    const m = /^(\s*)\//.exec(val);
    if (!m) {
      return null;
    }
    const start = m[1].length;
    // No second token space yet for filtering name; still show menu while typing args? hide after space
    const after = val.slice(start + 1, caret);
    if (/\s/.test(after)) {
      return null;
    }
    return { start: start, query: after };
  }

  function filterSlashItems(query) {
    const q = (query || "").toLowerCase();
    const src =
      slashCatalog.length > 0
        ? slashCatalog
        : [
            { name: "help", description: "List slash commands" },
            { name: "compact", description: "Compact history", argsHint: "[focus]" },
            { name: "clear", description: "New chat" },
            { name: "rewind", description: "Rewind conversation", argsHint: "[n|all]" },
            { name: "undo", description: "Undo last file edits" },
            { name: "model", description: "Set model", argsHint: "[id]" },
            { name: "effort", description: "Reasoning effort", argsHint: "[low|medium|high]" },
            { name: "mcp", description: "MCP status", argsHint: "[reload]" },
            { name: "permissions", description: "Open permissions" },
            { name: "usage", description: "Token estimate" },
            { name: "login", description: "Sign in" },
            { name: "logout", description: "Sign out" },
          ];
    return src
      .filter((c) => {
        if (!q) {
          return true;
        }
        if (c.name.startsWith(q)) {
          return true;
        }
        return (c.aliases || []).some((a) => String(a).toLowerCase().startsWith(q));
      })
      .map((c) => ({
        name: c.name,
        description: c.description || "",
        argsHint: c.argsHint,
        insert: c.argsHint ? c.name + " " : c.name,
      }));
  }

  function renderSlashPopup() {
    if (!mentionPopup) {
      return;
    }
    if (!slashItems.length) {
      hideSlash();
      return;
    }
    hideMentions();
    slashMode = true;
    mentionPopup.dataset.mode = "slash";
    mentionPopup.classList.remove("hidden");
    mentionPopup.innerHTML = "";
    slashItems.forEach((item, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "mention-item" + (i === slashActiveIndex ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.innerHTML =
        '<span class="mention-item-icon">/</span>' +
        '<span class="mention-item-body">' +
        '<div class="mention-item-label"></div>' +
        '<div class="mention-item-desc"></div>' +
        "</span>" +
        '<span class="mention-item-kind"></span>';
      const label = "/" + item.name + (item.argsHint ? " " + item.argsHint : "");
      btn.querySelector(".mention-item-label").textContent = label;
      btn.querySelector(".mention-item-desc").textContent = item.description;
      btn.querySelector(".mention-item-kind").textContent = "cmd";
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applySlash(item);
      });
      mentionPopup.appendChild(btn);
    });
  }

  function applySlash(item) {
    if (!item) {
      return;
    }
    const hit = getSlashAtCursor();
    const start = hit ? hit.start : 0;
    const insert = item.insert || item.name;
    inputEl.value = "/" + insert;
    const pos = inputEl.value.length;
    inputEl.setSelectionRange(pos, pos);
    autoGrow();
    hideSlash();
    inputEl.focus();
  }

  function scheduleSlashQuery() {
    const hit = getSlashAtCursor();
    if (!hit) {
      hideSlash();
      return;
    }
    // Prefer slash over @ when line starts with /
    hideMentions();
    slashItems = filterSlashItems(hit.query);
    slashActiveIndex = 0;
    renderSlashPopup();
  }

  function isKnownSlashLine(text) {
    const t = (text || "").trim();
    const m = /^\/([a-zA-Z?][\w-]*)(?:\s|$)/.exec(t);
    if (!m) {
      return false;
    }
    const token = m[1].toLowerCase();
    const src =
      slashCatalog.length > 0
        ? slashCatalog
        : filterSlashItems("").map((x) => ({ name: x.name, aliases: [] }));
    for (const c of src) {
      if (String(c.name).toLowerCase() === token) {
        return true;
      }
      if (
        (c.aliases || []).some((a) => String(a).toLowerCase() === token)
      ) {
        return true;
      }
    }
    return false;
  }

  function openImagePreview(dataUrl, name) {
    let overlay = document.getElementById("imageLightbox");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "imageLightbox";
      overlay.className = "image-lightbox hidden";
      overlay.innerHTML =
        '<button type="button" class="image-lightbox-close" aria-label="Close">×</button>' +
        '<img class="image-lightbox-img" alt="" />' +
        '<div class="image-lightbox-caption"></div>';
      overlay.addEventListener("click", (e) => {
        if (
          e.target === overlay ||
          (e.target && e.target.classList && e.target.classList.contains("image-lightbox-close"))
        ) {
          overlay.classList.add("hidden");
        }
      });
      document.body.appendChild(overlay);
    }
    const im = overlay.querySelector(".image-lightbox-img");
    const cap = overlay.querySelector(".image-lightbox-caption");
    if (im) {
      im.src = dataUrl;
      im.alt = name || "image";
    }
    if (cap) {
      cap.textContent = name || "";
    }
    overlay.classList.remove("hidden");
  }

  /* ——— Image attachments ——— */
  function renderPendingImages() {
    if (!imageAttachmentsEl) {
      return;
    }
    imageAttachmentsEl.innerHTML = "";
    for (const img of pendingImages) {
      const wrap = document.createElement("div");
      wrap.className = "image-thumb";
      wrap.title = img.name || "image";
      const im = document.createElement("img");
      im.src = img.dataUrl;
      im.alt = img.name || "image";
      wrap.appendChild(im);
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "image-thumb-remove";
      rm.setAttribute("aria-label", "Remove image");
      rm.textContent = "×";
      rm.addEventListener("click", (e) => {
        e.preventDefault();
        pendingImages = pendingImages.filter((x) => x.id !== img.id);
        renderPendingImages();
      });
      wrap.appendChild(rm);
      imageAttachmentsEl.appendChild(wrap);
    }
  }

  function addPendingImage(dataUrl, name, mime) {
    if (!dataUrl || !String(dataUrl).startsWith("data:image/")) {
      return false;
    }
    if (pendingImages.length >= MAX_PENDING_IMAGES) {
      return false;
    }
    // Rough size: base64 portion
    const comma = dataUrl.indexOf(",");
    const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    const approxBytes = Math.floor((b64.length * 3) / 4);
    if (approxBytes > 5 * 1024 * 1024) {
      return false;
    }
    pendingImages.push({
      id: "img-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      dataUrl,
      name: name || "image",
      mime: mime,
    });
    renderPendingImages();
    return true;
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.readAsDataURL(file);
    });
  }

  async function addImageFiles(fileList) {
    const files = Array.from(fileList || []).filter(
      (f) => f && f.type && f.type.startsWith("image/")
    );
    for (const file of files) {
      if (pendingImages.length >= MAX_PENDING_IMAGES) {
        break;
      }
      try {
        const dataUrl = await fileToDataUrl(file);
        addPendingImage(dataUrl, file.name, file.type);
      } catch {
        // ignore unreadable
      }
    }
  }

  /* ——— @-mention autocomplete ——— */
  function hideMentions() {
    mentionItems = [];
    mentionActiveIndex = 0;
    mentionStart = -1;
    mentionQuery = "";
    if (mentionPopup) {
      mentionPopup.classList.add("hidden");
      mentionPopup.innerHTML = "";
    }
  }

  function mentionIcon(kind) {
    if (kind === "folder") {
      return "📁";
    }
    if (kind === "special") {
      return "✦";
    }
    return "📄";
  }

  function renderMentionPopup() {
    if (!mentionPopup) {
      return;
    }
    if (!mentionItems.length) {
      mentionPopup.classList.add("hidden");
      mentionPopup.innerHTML = "";
      return;
    }
    mentionPopup.classList.remove("hidden");
    mentionPopup.innerHTML = "";
    mentionItems.forEach((item, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "mention-item" + (i === mentionActiveIndex ? " is-active" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", i === mentionActiveIndex ? "true" : "false");
      btn.innerHTML =
        `<span class="mention-item-icon">${mentionIcon(item.kind)}</span>` +
        `<span class="mention-item-body">` +
        `<div class="mention-item-label"></div>` +
        `<div class="mention-item-desc"></div>` +
        `</span>` +
        `<span class="mention-item-kind"></span>`;
      btn.querySelector(".mention-item-label").textContent = item.label;
      btn.querySelector(".mention-item-desc").textContent =
        item.description || "";
      btn.querySelector(".mention-item-kind").textContent = item.kind;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applyMention(item);
      });
      mentionPopup.appendChild(btn);
    });
  }

  function applyMention(item) {
    if (!item || mentionStart < 0) {
      return;
    }
    const val = inputEl.value;
    const caret = inputEl.selectionStart || 0;
    const insert = item.insert || item.label || "";
    const before = val.slice(0, mentionStart);
    const after = val.slice(caret);
    // Keep leading @
    const next = before + "@" + insert + " " + after;
    inputEl.value = next;
    const pos = (before + "@" + insert + " ").length;
    inputEl.setSelectionRange(pos, pos);
    autoGrow();
    hideMentions();

    // Pin into host context chips immediately
    vscode.postMessage({
      type: "pinMention",
      kind: item.kind,
      path: item.path,
      special: item.special,
      insert: item.insert,
    });
    inputEl.focus();
  }

  function getMentionAtCursor() {
    const val = inputEl.value;
    const caret = inputEl.selectionStart || 0;
    // Walk back from caret to find @ start of token
    let i = caret - 1;
    while (i >= 0) {
      const ch = val[i];
      if (ch === "@") {
        // @ must be start or after whitespace / opener
        if (i === 0 || /[\s([{]/.test(val[i - 1])) {
          const query = val.slice(i + 1, caret);
          // Stop if query has whitespace (unless inside quotes)
          if (/[\s]/.test(query) && !query.startsWith('"')) {
            return null;
          }
          return { start: i, query };
        }
        return null;
      }
      if (/[\s([{]/.test(ch)) {
        return null;
      }
      i -= 1;
    }
    return null;
  }

  function scheduleMentionQuery() {
    const hit = getMentionAtCursor();
    if (!hit) {
      hideMentions();
      return;
    }
    mentionStart = hit.start;
    mentionQuery = hit.query;
    if (mentionTimer) {
      clearTimeout(mentionTimer);
    }
    mentionTimer = setTimeout(() => {
      const requestId = "m-" + ++mentionRequestId;
      vscode.postMessage({
        type: "mentionQuery",
        requestId,
        query: mentionQuery,
      });
      // Stash requestId on popup for matching
      if (mentionPopup) {
        mentionPopup.dataset.requestId = requestId;
      }
    }, 80);
  }

  function onMentionResults(msg) {
    if (
      !mentionPopup ||
      msg.requestId !== mentionPopup.dataset.requestId
    ) {
      return;
    }
    // Cursor may have left the mention
    const hit = getMentionAtCursor();
    if (!hit) {
      hideMentions();
      return;
    }
    mentionItems = msg.items || [];
    mentionActiveIndex = 0;
    renderMentionPopup();
  }

  function startAssistant(id, opts) {
    markHasMessages();
    const el = document.createElement("div");
    el.className = "msg assistant";
    el.dataset.id = id;
    el.innerHTML = `<div class="assistant-timeline" data-timeline></div>`;
    messagesEl.appendChild(el);

    const timeline = el.querySelector("[data-timeline]");
    const entry = {
      root: el,
      timeline,
      toolCards: new Map(),
      thinkingSegments: [],
      currentThinking: null,
      currentBody: null,
      body: null,
      raw: "",
      reasoning: "", // aggregate for finish checks
      contentStarted: Boolean(opts && opts.content),
      thinkingDone: Boolean(opts && opts.done),
      lastKind: null,
      /**
       * After tools finish, next reasoning must open a brand-new Thought process.
       */
      forceNewThinking: false,
      /**
       * Between tool_calls_started and tools_done: do not open a live thinking
       * block (late stream tokens go into the last closed segment if any).
       */
      sealThinking: false,
      /** DOM node for live blink caret under tools (not mid-content). */
      liveCaret: null,
      // legacy aliases updated as segments change
      thinkingCard: null,
      summaryEl: null,
      reasoningHost: null,
      reasoningBody: null,
    };

    assistantBodies.set(id, entry);

    // History restore: one thinking + content (tools added separately)
    if (opts && opts.reasoning) {
      const seg = createThinkingSegment(entry, {
        done: true,
        reasoning: opts.reasoning,
      });
      entry.reasoning = opts.reasoning;
      entry.thinkingCard = seg.card;
      entry.summaryEl = seg.summaryEl;
      entry.reasoningBody = seg.body;
      entry.reasoningHost = seg.host;
      closeActiveThinking(entry);
    }
    if (opts && opts.content) {
      const bodySeg = ensureContentSegment(entry);
      entry.raw = opts.content;
      bodySeg.raw = opts.content;
      bodySeg.body.innerHTML = renderMarkdown(opts.content);
      highlightCodeBlocks(bodySeg.body);
      enhancePathLinks(entry.root);
      entry.contentStarted = true;
      entry.thinkingDone = true;
    }

    scrollBottom();
    return entry;
  }

  function appendReasoning(id, text) {
    const entry = assistantBodies.get(id);
    if (!entry) {
      return;
    }

    // Tools are running / about to run: keep the previous Thought process sealed
    // (Claude Code does not keep a live thinking stream across tool execution).
    if (entry.sealThinking) {
      entry.reasoning = (entry.reasoning || "") + text;
      const segs = entry.thinkingSegments || [];
      const last = segs[segs.length - 1];
      if (last) {
        last.reasoning += text;
        last.body.textContent = last.reasoning;
        updateThinkingSummary(last);
        refreshScrollbar(last.body);
      }
      // Keep activity caret under tools (not mid prior content)
      ensureLiveStreamCaret(entry);
      scrollBottom();
      return;
    }

    // Claude Code: new Thought process after tools / content / explicit phase
    const needNew =
      entry.forceNewThinking ||
      !entry.currentThinking ||
      entry.currentThinking.done ||
      entry.lastKind === "tool" ||
      entry.lastKind === "content";
    if (needNew) {
      closeActiveThinking(entry);
      const seg = createThinkingSegment(entry, { done: false });
      entry.thinkingCard = seg.card;
      entry.summaryEl = seg.summaryEl;
      entry.reasoningBody = seg.body;
      entry.reasoningHost = seg.host;
      entry.forceNewThinking = false;
    }

    const seg = entry.currentThinking;
    if (!seg) {
      return;
    }
    seg.reasoning += text;
    entry.reasoning = (entry.reasoning || "") + text;
    seg.block.classList.remove("hidden-panel");
    seg.card.classList.remove("hidden-panel");
    // Keep collapsed; only update preview
    seg.body.textContent = seg.reasoning;
    updateThinkingSummary(seg);
    refreshScrollbar(seg.body);
    entry.lastKind = "thinking";
    entry.thinkingDone = false;
    scrollBottom();
  }

  /**
   * Explicit agent-loop phase markers (more reliable than inferring from tools).
   * tool_calls_started → seal current thinking (tools follow)
   * tools_done → next reasoning opens a NEW block
   * step_done → seal thinking for final answer
   */
  function applyAssistantPhase(id, phase) {
    const entry = assistantBodies.get(id);
    if (!entry) {
      return;
    }
    if (phase === "tool_calls_started") {
      closeActiveThinking(entry);
      entry.thinkingDone = true;
      entry.sealThinking = true;
      entry.forceNewThinking = false;
      entry.lastKind = "tool";
      // Move blink caret under upcoming tools (leave text without mid-stream caret)
      ensureLiveStreamCaret(entry);
      scrollBottom();
      return;
    }
    if (phase === "tools_done") {
      closeActiveThinking(entry);
      entry.thinkingDone = true;
      entry.sealThinking = false;
      entry.forceNewThinking = true;
      entry.lastKind = "tool";
      // Keep bottom caret until next content tokens or finish
      ensureLiveStreamCaret(entry);
      return;
    }
    if (phase === "step_done") {
      closeActiveThinking(entry);
      entry.thinkingDone = true;
      entry.sealThinking = false;
    }
  }

  function appendAssistantDelta(id, text) {
    const entry = assistantBodies.get(id);
    if (!entry) {
      return;
    }

    // Final answer text comes after thinking/tools — close thinking first
    closeActiveThinking(entry);
    entry.thinkingDone = true;
    // Content stream owns the blink caret again
    removeLiveStreamCaret(entry);

    const bodySeg = ensureContentSegment(entry);
    if (!entry.contentStarted) {
      entry.contentStarted = true;
      bodySeg.body.classList.add("body-streaming");
    }

    entry.raw += text;
    bodySeg.raw += text;
    // During stream: plain code (highlight once on finish)
    bodySeg.body.innerHTML = renderMarkdown(bodySeg.raw, { plainCode: true });
    bodySeg.body.classList.add("body-streaming");
    entry.body = bodySeg.body;
    entry.lastKind = "content";
    scrollBottom();
  }

  /** Claude Code–style display names + icon kinds */
  const TOOL_META = {
    read_file: { label: "Read", kind: "read", icon: "file" },
    write_file: { label: "Write", kind: "write", icon: "pencil" },
    str_replace: { label: "Edit", kind: "edit", icon: "diff" },
    grep: { label: "Grep", kind: "search", icon: "search" },
    list_dir: { label: "List", kind: "list", icon: "folder" },
    run_terminal: { label: "Bash", kind: "bash", icon: "terminal" },
    get_diagnostics: { label: "Diagnostics", kind: "diag", icon: "pulse" },
    git_status: { label: "Git status", kind: "git", icon: "git" },
    git_diff: { label: "Git diff", kind: "git", icon: "git" },
    git_log: { label: "Git log", kind: "git", icon: "git" },
    git_commit: { label: "Git commit", kind: "git", icon: "git" },
  };

  function toolMeta(name) {
    const key = String(name || "").trim();
    if (TOOL_META[key]) {
      return TOOL_META[key];
    }
    // Humanize unknown_tool_name → Unknown tool name
    const label = key
      ? key
          .replace(/_/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase())
      : "Tool";
    return { label, kind: "generic", icon: "wrench" };
  }

  function toolIconSvg(icon) {
    const common =
      'width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" class="tool-icon-svg"';
    switch (icon) {
      case "file":
        return (
          `<svg ${common}>` +
          `<path d="M4 2.5h5.2L12 5.3V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.3"/>` +
          `<path d="M9 2.5V5.5H12" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>` +
          `</svg>`
        );
      case "pencil":
        return (
          `<svg ${common}>` +
          `<path d="M9.5 3.5l3 3L5.5 13H2.5v-3L9.5 3.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>` +
          `<path d="M8 5l3 3" stroke="currentColor" stroke-width="1.3"/>` +
          `</svg>`
        );
      case "diff":
        return (
          `<svg ${common}>` +
          `<path d="M3 4h6M3 8h10M3 12h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` +
          `<path d="M12 3v4M10 5h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>` +
          `</svg>`
        );
      case "search":
        return (
          `<svg ${common}>` +
          `<circle cx="7" cy="7" r="3.5" stroke="currentColor" stroke-width="1.3"/>` +
          `<path d="M10 10l3.5 3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>` +
          `</svg>`
        );
      case "folder":
        return (
          `<svg ${common}>` +
          `<path d="M2.5 5.5V12a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1H8L6.5 4H3.5a1 1 0 0 0-1 1.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>` +
          `</svg>`
        );
      case "terminal":
        return (
          `<svg ${common}>` +
          `<rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3"/>` +
          `<path d="M4.5 6.5L6.5 8l-2 1.5M8 10.5h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
          `</svg>`
        );
      case "pulse":
        return (
          `<svg ${common}>` +
          `<path d="M2 8h2.5l1.5-3 2 6 1.5-3H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
          `</svg>`
        );
      case "git":
        return (
          `<svg ${common}>` +
          `<circle cx="8" cy="4.5" r="1.6" stroke="currentColor" stroke-width="1.3"/>` +
          `<circle cx="4.5" cy="11.5" r="1.6" stroke="currentColor" stroke-width="1.3"/>` +
          `<circle cx="11.5" cy="11.5" r="1.6" stroke="currentColor" stroke-width="1.3"/>` +
          `<path d="M8 6.2v2.2M8 8.4L5.4 10.4M8 8.4l2.6 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>` +
          `</svg>`
        );
      default:
        return (
          `<svg ${common}>` +
          `<path d="M5.5 3.5l1-1h3l1 1H13a1 1 0 0 1 1 1v1.2l.8.8v2.4l-.8.8V12a1 1 0 0 1-1 1h-2.5l-1 1h-3l-1-1H3a1 1 0 0 1-1-1v-1.8l-.8-.8V6.5l.8-.8V4.5a1 1 0 0 1 1-1h2.5Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>` +
          `</svg>`
        );
    }
  }

  function formatToolTarget(name, args) {
    try {
      const a = args || {};
      if (name === "run_terminal" && a.command) {
        return "$ " + String(a.command).slice(0, 100);
      }
      if (name === "grep") {
        const pat = a.pattern ? "/" + String(a.pattern) + "/" : "";
        const p = a.path ? " in " + String(a.path) : "";
        return (pat + p).trim() || "workspace";
      }
      if (name === "get_diagnostics") {
        return a.path ? String(a.path) : "workspace";
      }
      if (name === "git_status") {
        return "working tree";
      }
      if (name === "git_diff") {
        const st = a.staged ? "staged " : "";
        return (st + (a.path ? String(a.path) : "all")).trim();
      }
      if (name === "git_log") {
        return a.path ? String(a.path) : "HEAD";
      }
      if (name === "git_commit" && a.message) {
        return String(a.message).slice(0, 80);
      }
      if (a.path) {
        return String(a.path);
      }
      if (a.command) {
        return String(a.command).slice(0, 100);
      }
      if (a.pattern) {
        return "/" + String(a.pattern) + "/";
      }
      return "";
    } catch (_e) {
      return "";
    }
  }

  function statusGlyph(state) {
    if (state === "ok") {
      return (
        `<svg class="tool-status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">` +
        `<path d="M3.5 8.5l3 3 6-7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</svg>`
      );
    }
    if (state === "error" || state === "denied") {
      return (
        `<svg class="tool-status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">` +
        `<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>` +
        `</svg>`
      );
    }
    if (state === "confirm") {
      return (
        `<svg class="tool-status-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">` +
        `<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.4"/>` +
        `<path d="M8 5v4M8 11.2h.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>` +
        `</svg>`
      );
    }
    // running
    return `<span class="tool-spinner" aria-hidden="true"></span>`;
  }

  function langFromPathClient(filePath) {
    const m = /\.([a-zA-Z0-9]+)$/.exec(String(filePath || ""));
    const ext = (m ? m[1] : "").toLowerCase();
    const map = {
      ts: "typescript",
      tsx: "typescript",
      js: "javascript",
      jsx: "javascript",
      mjs: "javascript",
      cjs: "javascript",
      json: "json",
      md: "markdown",
      css: "css",
      scss: "scss",
      html: "html",
      py: "python",
      rs: "rust",
      go: "go",
      java: "java",
      cs: "csharp",
      cpp: "cpp",
      c: "c",
      rb: "ruby",
      php: "php",
      yml: "yaml",
      yaml: "yaml",
      sh: "bash",
      bash: "bash",
      ps1: "powershell",
    };
    return map[ext] || "";
  }

  function isCStyleLang(lang) {
    return /^(javascript|typescript|jsx|tsx|java|c|cpp|csharp|go|rust|kotlin|php|swift|scala|css|scss|less|json|jsonc)$/i.test(
      lang || ""
    );
  }

  function isHashCommentLang(lang) {
    return /^(python|ruby|bash|shell|shellscript|yaml|yml|toml|perl|r|powershell)$/i.test(
      lang || ""
    );
  }

  /**
   * Line highlighter that tracks /* *\/ block comments across lines.
   * Line-by-line hljs alone mis-parses JSDoc / multi-line comments as code.
   */
  function createStatefulHighlighter(language) {
    const lang = normalizeLang(language || "");
    const cStyle = isCStyleLang(lang);
    const hashStyle = isHashCommentLang(lang);
    // Separate block-comment state for old/new sides of a diff
    const states = { old: false, new: false, any: false };

    function asComment(raw) {
      return `<span class="hljs-comment">${escapeHtml(raw)}</span>`;
    }

    function hljsLine(raw) {
      try {
        if (typeof hljs !== "undefined" && lang && hljs.getLanguage(lang)) {
          return hljs.highlight(raw, {
            language: lang,
            ignoreIllegals: true,
          }).value;
        }
      } catch (_e) {
        // fall through
      }
      return escapeHtml(raw);
    }

    return function highlightLine(text, track) {
      const raw = text == null ? "" : String(text);
      if (!raw) {
        return "";
      }
      const side = track === "old" || track === "new" ? track : "any";
      const inBlock = states[side];

      // --- Hash-style full-line comments (# …)
      if (hashStyle && /^\s*#/.test(raw)) {
        return asComment(raw);
      }

      if (cStyle) {
        // Already inside /* … */
        if (inBlock) {
          const end = raw.indexOf("*/");
          if (end === -1) {
            states[side] = true;
            return asComment(raw);
          }
          // Comment ends mid-line — comment prefix + highlight rest
          states[side] = false;
          const before = raw.slice(0, end + 2);
          const after = raw.slice(end + 2);
          if (!after) {
            return asComment(before);
          }
          return asComment(before) + hljsLine(after);
        }

        // Full-line // comment
        if (/^\s*\/\//.test(raw)) {
          return asComment(raw);
        }

        // Block comment open / JSDoc body / closer on its own line
        // e.g. "/**", " * foo", " */", "/* bar"
        if (/^\s*\/\*/.test(raw) || /^\s*\*(?:\/|\s|$)/.test(raw)) {
          if (/\/\*/.test(raw) && !/\*\//.test(raw)) {
            states[side] = true;
          } else if (/\*\//.test(raw)) {
            states[side] = false;
          }
          // Whole line is comment (incl. isolated JSDoc hunks in diffs)
          return asComment(raw);
        }

        // code … /* comment without close on this line
        const startIdx = raw.indexOf("/*");
        if (startIdx >= 0) {
          const endIdx = raw.indexOf("*/", startIdx + 2);
          if (endIdx === -1) {
            states[side] = true;
            const codePart = raw.slice(0, startIdx);
            const cmtPart = raw.slice(startIdx);
            return (codePart ? hljsLine(codePart) : "") + asComment(cmtPart);
          }
        }
      }

      return hljsLine(raw);
    };
  }

  /**
   * Claude Code–style visual diff with per-line syntax highlighting.
   * lines: "  ctx" | "- old" | "+ new"
   */
  function renderVisualDiffHtml(path, lines, startLine, language) {
    const lang = language || langFromPathClient(path);
    let lineNo = startLine && startLine > 0 ? startLine : 1;
    let adds = 0;
    let dels = 0;

    // First pass: parse kinds
    const parsed = (lines || []).map((raw) => {
      const ln = String(raw ?? "");
      let kind = "ctx";
      let text = ln;
      if (ln.startsWith("+ ") || ln === "+") {
        kind = "add";
        text = ln.slice(2);
        adds += 1;
      } else if (ln.startsWith("- ") || ln === "-") {
        kind = "del";
        text = ln.slice(2);
        dels += 1;
      } else if (ln.startsWith("  ")) {
        text = ln.slice(2);
      } else if (ln.trim() === "…") {
        kind = "meta";
        text = "…";
      }
      return { kind, text };
    });

    // Highlight old stream (ctx+del) and new stream (ctx+add) with separate states
    // so /* */ carries correctly within each version.
    const highlightOld = createStatefulHighlighter(lang);
    const highlightNew = createStatefulHighlighter(lang);
    // Walk in file order: for each row pick the right stream highlighter.
    // Context lines advance BOTH states (same text in both versions).
    const rows = parsed
      .map((row) => {
        const { kind, text } = row;
        const gutterNum =
          kind === "meta" ? "" : kind === "add" ? "" : String(lineNo);
        if (kind === "del" || kind === "ctx") {
          lineNo += 1;
        }

        let codeHtml;
        if (kind === "meta") {
          codeHtml = escapeHtml(text);
        } else if (kind === "del") {
          codeHtml = highlightOld(text, "old");
        } else if (kind === "add") {
          codeHtml = highlightNew(text, "new");
        } else {
          // context: keep old/new block-comment state in sync
          codeHtml = highlightOld(text, "old");
          highlightNew(text, "new"); // advance new-side state, discard HTML
        }

        return (
          `<div class="vdiff-row vdiff-${kind}">` +
          `<span class="vdiff-num">${escapeHtml(gutterNum)}</span>` +
          `<span class="vdiff-sign">${
            kind === "add" ? "+" : kind === "del" ? "−" : " "
          }</span>` +
          `<span class="vdiff-text hljs">${codeHtml}</span>` +
          `</div>`
        );
      })
      .join("");

    const stats =
      adds || dels
        ? `<span class="vdiff-stats"><span class="vdiff-stat-add">+${adds}</span> <span class="vdiff-stat-del">−${dels}</span></span>`
        : "";

    return (
      `<div class="vdiff" data-lang="${escapeHtml(lang || "")}">` +
      `<div class="vdiff-head">` +
      `<button type="button" class="vdiff-path path-link" data-path="${escapeHtml(path)}">${escapeHtml(path)}</button>` +
      stats +
      `</div>` +
      `<div class="vdiff-body">${rows}</div>` +
      `</div>`
    );
  }

  function renderCodePreviewHtml(path, content, language, startLine) {
    const lang = language || langFromPathClient(path);
    const start = startLine && startLine > 0 ? startLine : 1;
    const lines = String(content || "").replace(/\n$/, "").split("\n");
    const highlight = createStatefulHighlighter(lang);
    const rows = lines
      .map((line, i) => {
        const n = start + i;
        return (
          `<div class="tool-out-row">` +
          `<span class="tool-out-num">${n}</span>` +
          `<span class="tool-out-code hljs">${highlight(line, "any")}</span>` +
          `</div>`
        );
      })
      .join("");
    // No path header here — tool card already shows the target filename
    return (
      `<div class="tool-out tool-out-code" data-lang="${escapeHtml(lang || "")}" data-path="${escapeHtml(path || "")}">` +
      `<div class="tool-out-body">${rows}</div>` +
      `</div>`
    );
  }

  function renderTextPreviewHtml(content, path) {
    // Path already on the tool card header; avoid a second path strip
    return (
      `<div class="tool-out tool-out-text" data-path="${escapeHtml(path || "")}">` +
      `<pre class="tool-out-pre">${escapeHtml(content || "")}</pre>` +
      `</div>`
    );
  }

  function wirePreviewLinks(host) {
    host.querySelectorAll(".path-link").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const p = el.getAttribute("data-path");
        if (p) {
          vscode.postMessage({ type: "openPath", path: p });
        }
      });
    });
  }

  /**
   * Attach Claude-style expandable tool output (code / text / diff).
   */
  function attachToolPreview(messageId, toolId, preview, diffFallback) {
    const entry = assistantBodies.get(messageId);
    if (!entry) {
      return;
    }
    const card = entry.toolCards.get(toolId);
    if (!card) {
      return;
    }

    const diff = (preview && preview.diff) || diffFallback;
    const kind =
      (preview && preview.kind) ||
      (diff && diff.lines && diff.lines.length ? "diff" : "");
    if (!kind) {
      return;
    }

    // Stats badges on header
    if (diff && (diff.adds || diff.dels)) {
      let badge = card.querySelector(".tool-diff-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "tool-diff-badge";
        const titles = card.querySelector(".tool-title-row");
        if (titles) {
          titles.appendChild(badge);
        }
      }
      badge.innerHTML =
        `<span class="vdiff-stat-add">+${diff.adds || 0}</span>` +
        `<span class="vdiff-stat-del">−${diff.dels || 0}</span>`;
    }

    let host = card.querySelector(".tool-preview");
    if (!host) {
      host = document.createElement("div");
      host.className = "tool-preview";
      card.appendChild(host);
    }

    // Collapsible like Claude Code. Reads start collapsed (click header to open);
    // edits/diffs and other previews open by default.
    const toolName = String(
      card.dataset.toolName || card._toolName || ""
    ).toLowerCase();
    const isReadTool =
      toolName === "read_file" || card.dataset.kind === "read";
    card.classList.add("has-preview");
    if (isReadTool) {
      card.classList.remove("preview-open");
    } else {
      card.classList.add("preview-open");
    }
    const head = card.querySelector(".tool-card-head");
    if (head && !head.dataset.collapseWired) {
      head.dataset.collapseWired = "1";
      head.classList.add("tool-card-head-clickable");
      // chevron
      if (!head.querySelector(".tool-chevron")) {
        const ch = document.createElement("span");
        ch.className = "tool-chevron";
        ch.innerHTML =
          '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        head.insertBefore(ch, head.firstChild);
      }
      head.addEventListener("click", (e) => {
        if (e.target.closest(".path-link, button, a")) {
          return;
        }
        card.classList.toggle("preview-open");
      });
    }

    if (kind === "diff" && diff && diff.lines) {
      host.innerHTML = renderVisualDiffHtml(
        diff.path || (preview && preview.path) || "",
        diff.lines,
        diff.startLine,
        diff.language || (preview && preview.language)
      );
    } else if (kind === "code") {
      host.innerHTML = renderCodePreviewHtml(
        (preview && preview.path) || "",
        (preview && preview.content) || "",
        (preview && preview.language) || "",
        (preview && preview.startLine) || 1
      );
    } else {
      host.innerHTML = renderTextPreviewHtml(
        (preview && preview.content) || "",
        (preview && preview.path) || ""
      );
    }
    wirePreviewLinks(host);
    scrollBottom();
  }

  function attachDiffToToolCard(messageId, toolId, diff) {
    attachToolPreview(messageId, toolId, null, diff);
  }

  function showDiffOnBlock(path, diffText, exists) {
    const blocks = messagesEl.querySelectorAll(".md-code[data-path]");
    let target = null;
    for (const b of blocks) {
      if (b.getAttribute("data-path") === path) {
        target = b;
      }
    }
    if (!target) {
      const all = messagesEl.querySelectorAll(".md-code");
      target = all[all.length - 1] || null;
    }
    if (!target) {
      return;
    }
    const panel = target.querySelector("[data-diff-panel]");
    if (!panel) {
      return;
    }
    const lines = String(diffText || "")
      .split("\n")
      .filter((l, i, arr) => !(i === arr.length - 1 && l === ""));
    panel.classList.remove("hidden");
    panel.innerHTML =
      `<div class="md-diff-head">` +
      `<span>${exists ? "Diff" : "New file"}</span>` +
      `<button type="button" class="md-code-btn" data-diff-close>Close</button>` +
      `</div>` +
      renderVisualDiffHtml(path, lines, 1, langFromPathClient(path));
    const close = panel.querySelector("[data-diff-close]");
    if (close) {
      close.addEventListener("click", () => {
        panel.classList.add("hidden");
        panel.innerHTML = "";
      });
    }
    panel.querySelectorAll(".path-link").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        const p = el.getAttribute("data-path");
        if (p) {
          vscode.postMessage({ type: "openPath", path: p });
        }
      });
    });
    scrollBottom();
  }

  function paintToolCard(card, name, args, state, summary) {
    const meta = toolMeta(name);
    card.dataset.toolName = name;
    card.dataset.kind = meta.kind;
    card.classList.remove("running", "ok", "error", "awaiting-confirm");
    if (state === "running") {
      card.classList.add("running");
    } else if (state === "ok") {
      card.classList.add("ok");
    } else if (state === "error" || state === "denied") {
      card.classList.add("error");
    } else if (state === "confirm") {
      card.classList.add("awaiting-confirm", "running");
    }

    const iconEl = card.querySelector(".tool-icon");
    const labelEl = card.querySelector(".tool-label");
    const rawEl = card.querySelector(".tool-raw-name");
    const targetEl = card.querySelector(".tool-target");
    const statusEl = card.querySelector(".tool-status");
    const summaryEl = card.querySelector(".tool-summary");

    if (iconEl) {
      iconEl.innerHTML = toolIconSvg(meta.icon);
      iconEl.className = "tool-icon tool-icon--" + meta.kind;
    }
    if (labelEl) {
      labelEl.textContent = meta.label;
    }
    if (rawEl) {
      // Show API tool id next to friendly label (e.g. Read · write_file)
      const friendly = meta.label.replace(/\s+/g, "_").toLowerCase();
      const showRaw = Boolean(name) && name.toLowerCase() !== friendly;
      rawEl.textContent = showRaw ? name : "";
      rawEl.classList.toggle("hidden", !showRaw);
    }
    if (targetEl) {
      const t = formatToolTarget(name, args);
      targetEl.textContent = t;
      targetEl.title = t;
      targetEl.classList.toggle("hidden", !t);
      targetEl.classList.remove("path-enhanced");
      // Make path clickable when it looks like a file ref
      const pathOnly = t.replace(/^\$\s+/, "");
      const pref = parsePathRef(pathOnly) ||
        (args && args.path
          ? { path: String(args.path), line: undefined, column: undefined }
          : null);
      if (pref && name !== "run_terminal") {
        targetEl.classList.add("path-link", "path-enhanced");
        targetEl.setAttribute("data-path", pref.path);
        if (pref.line) {
          targetEl.setAttribute("data-line", String(pref.line));
        } else {
          targetEl.removeAttribute("data-line");
        }
        targetEl.setAttribute("role", "link");
        targetEl.tabIndex = 0;
      } else {
        targetEl.classList.remove("path-link");
        targetEl.removeAttribute("data-path");
        targetEl.removeAttribute("role");
        targetEl.removeAttribute("tabindex");
      }
    }
    if (statusEl) {
      statusEl.innerHTML = statusGlyph(state);
      statusEl.setAttribute("title", state || "");
      statusEl.setAttribute("aria-label", state || "");
    }
    if (summaryEl) {
      summaryEl.textContent = summary || "";
      summaryEl.classList.toggle("hidden", !summary);
    }
  }

  function upsertToolStart(messageId, toolId, name, args) {
    const entry = assistantBodies.get(messageId);
    if (!entry || !entry.timeline) {
      return;
    }
    // Tool call ends the current thought process (Claude Code timeline)
    closeActiveThinking(entry);
    entry.thinkingDone = true;
    // Seal until tools_done (or until result of last tool if phase is missed)
    entry.sealThinking = true;
    entry.forceNewThinking = false;

    let card = entry.toolCards.get(toolId);
    if (!card) {
      card = document.createElement("div");
      card.className = "tool-card running";
      card.dataset.toolId = toolId;
      card.innerHTML =
        `<div class="tool-card-head">` +
        `<span class="tool-icon" aria-hidden="true"></span>` +
        `<div class="tool-titles">` +
        `<div class="tool-title-row">` +
        `<span class="tool-label"></span>` +
        `<span class="tool-raw-name"></span>` +
        `</div>` +
        `<div class="tool-target"></div>` +
        `</div>` +
        `<span class="tool-status"></span>` +
        `</div>` +
        `<div class="tool-summary"></div>`;
      // Insert before any trailing content segment so tools sit between
      // thinking and final answer when content arrived early in the stream.
      const trailingBody =
        entry.currentBody && entry.currentBody.wrap
          ? entry.currentBody.wrap
          : null;
      if (
        trailingBody &&
        trailingBody.parentNode === entry.timeline &&
        entry.lastKind === "content"
      ) {
        entry.timeline.insertBefore(card, trailingBody);
      } else {
        entry.timeline.appendChild(card);
      }
      entry.toolCards.set(toolId, card);
    }
    card._toolArgs = args || {};
    paintToolCard(card, name, args || {}, "running", "");
    entry.lastKind = "tool";
    // Blink caret under tools, not at the end of prior content text
    ensureLiveStreamCaret(entry);
    scrollBottom();
  }

  function upsertToolResult(messageId, toolId, name, ok, summary, diff, preview) {
    const entry = assistantBodies.get(messageId);
    if (!entry || !entry.timeline) {
      return;
    }
    // If all tool cards finished and host never sent tools_done, unseal so
    // subsequent reasoning can start a new Thought process block.
    // (tools_done is preferred; this is a safety net.)
    let card = entry.toolCards.get(toolId);
    if (!card) {
      upsertToolStart(messageId, toolId, name, {});
      card = entry.toolCards.get(toolId);
    }
    if (!card) {
      return;
    }
    const args = card._toolArgs || {};
    // Prefer path from preview/diff for target display
    if (preview && preview.path && !args.path) {
      args.path = preview.path;
    }
    if (diff && diff.path && !args.path) {
      args.path = diff.path;
    }
    const hasRich =
      (preview &&
        (preview.content ||
          (preview.diff && preview.diff.lines && preview.diff.lines.length))) ||
      (diff && diff.lines && diff.lines.length);
    paintToolCard(
      card,
      name,
      args,
      ok ? "ok" : "error",
      hasRich ? "" : summary || ""
    );
    const conf = card.querySelector(".tool-confirm");
    if (conf) {
      conf.remove();
    }
    if (ok) {
      if (preview) {
        attachToolPreview(messageId, toolId, preview, diff);
      } else if (diff && diff.lines && diff.lines.length) {
        attachDiffToToolCard(messageId, toolId, diff);
      }
    } else {
      // Always expand failed tools so stderr/exit code is visible
      if (preview) {
        attachToolPreview(messageId, toolId, preview, diff);
      } else if (summary) {
        attachToolPreview(
          messageId,
          toolId,
          { kind: "text", content: summary },
          null
        );
      }
      card.classList.add("preview-open");
    }

    // Safety net if host tools_done is delayed/missed: once every tool card
    // left "running", allow the next reasoning to open a new Thought process.
    let anyRunning = false;
    entry.toolCards.forEach((c) => {
      if (c.classList.contains("running") || c.classList.contains("awaiting-confirm")) {
        anyRunning = true;
      }
    });
    if (!anyRunning) {
      entry.sealThinking = false;
      entry.forceNewThinking = true;
      entry.lastKind = "tool";
    }

    scrollBottom();
  }

  function showToolConfirm(msg) {
    const messageId = msg.messageId;
    const toolId = msg.toolId;
    const requestId = msg.requestId;
    // Ensure assistant entry exists
    if (!assistantBodies.get(messageId)) {
      startAssistant(messageId);
    }
    const entry = assistantBodies.get(messageId);
    if (!entry || !entry.timeline) {
      return;
    }
    closeActiveThinking(entry);

    let card = toolId ? entry.toolCards.get(toolId) : null;
    if (!card) {
      // Create a card for this confirm if toolStart hasn't landed yet
      const id = toolId || requestId;
      upsertToolStart(messageId, id, msg.tool || msg.title || "tool", {
        path: msg.target,
        command: msg.kind === "terminal" ? msg.target : undefined,
      });
      card = entry.toolCards.get(id);
    }
    if (!card) {
      return;
    }

    paintToolCard(
      card,
      msg.tool || "tool",
      card._toolArgs || { path: msg.target, command: msg.kind === "terminal" ? msg.target : undefined },
      "confirm",
      ""
    );

    // Remove previous confirm on this card
    const old = card.querySelector(".tool-confirm");
    if (old) {
      old.remove();
    }

    const panel = document.createElement("div");
    panel.className = "tool-confirm";
    panel.dataset.requestId = requestId;

    const kindLabel =
      msg.kind === "terminal"
        ? "Bash"
        : msg.kind === "mcp"
          ? "MCP"
          : msg.kind === "edit"
            ? "Edit"
            : msg.kind === "tool"
              ? "Tool"
              : "Write";
    const showAlways = msg.offerAlways !== false;

    panel.innerHTML =
      `<div class="tool-confirm-banner">` +
      `<span class="tool-confirm-kind">${escapeHtml(kindLabel)}</span>` +
      `<span class="tool-confirm-title">${escapeHtml(msg.title || "Permission required")}</span>` +
      `</div>` +
      `<div class="tool-confirm-target" title="${escapeHtml(msg.target || "")}">${escapeHtml(msg.target || "")}</div>` +
      `<pre class="tool-confirm-detail"></pre>` +
      `<div class="tool-confirm-actions">` +
      (showAlways
        ? `<button type="button" class="tool-confirm-btn tool-confirm-always" data-act="always">Always allow</button>`
        : "") +
      `<button type="button" class="tool-confirm-btn tool-confirm-reject" data-act="reject">Reject</button>` +
      `<button type="button" class="tool-confirm-btn tool-confirm-allow" data-act="allow">Allow</button>` +
      `</div>`;

    const detailEl = panel.querySelector(".tool-confirm-detail");
    if (detailEl) {
      detailEl.textContent = msg.detail || "";
    }

    panel.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const act = btn.getAttribute("data-act");
      const allowed = act === "allow" || act === "always";
      const always = act === "always";
      vscode.postMessage({
        type: "toolConfirmResult",
        requestId,
        allowed,
        always,
      });
      panel.classList.add("resolved");
      panel.querySelectorAll("button").forEach((b) => {
        b.disabled = true;
      });
      if (!allowed) {
        paintToolCard(
          card,
          msg.tool || "tool",
          card._toolArgs || {},
          "denied",
          "Denied by user"
        );
      } else {
        paintToolCard(
          card,
          msg.tool || "tool",
          card._toolArgs || {},
          "running",
          ""
        );
        panel.remove();
      }
    });

    card.appendChild(panel);
    scrollBottom();
  }

  function clearToolConfirm(requestId) {
    document
      .querySelectorAll(`.tool-confirm[data-request-id="${requestId}"]`)
      .forEach((el) => {
        const card = el.closest(".tool-card");
        el.remove();
        if (card) {
          card.classList.remove("awaiting-confirm");
        }
      });
  }

  function markThinkingDone(entry) {
    entry.thinkingDone = true;
    closeActiveThinking(entry);
    for (const seg of entry.thinkingSegments || []) {
      seg.done = true;
      if (seg.card) {
        seg.card.classList.add("done");
      }
      updateThinkingSummary(seg);
    }
  }

  function finishAssistant(id, turnIndex) {
    const entry = assistantBodies.get(id);
    if (!entry) {
      return;
    }
    closeActiveThinking(entry);
    entry.thinkingDone = true;
    removeLiveStreamCaret(entry);
    if (typeof turnIndex === "number" && Number.isFinite(turnIndex) && entry.root) {
      ensureMessageActions(entry.root, turnIndex, "assistant");
    }
    for (const seg of entry.thinkingSegments || []) {
      seg.done = true;
      if (seg.card) {
        seg.card.classList.add("done");
        if (!seg.reasoning) {
          seg.block.classList.add("hidden-panel");
        }
      }
      updateThinkingSummary(seg);
    }

    // Finalize all content segments
    const bodies = entry.timeline
      ? entry.timeline.querySelectorAll(".body-inner")
      : [];
    bodies.forEach((b) => b.classList.remove("body-streaming"));

    if (entry.currentBody) {
      entry.currentBody.body.classList.remove("body-streaming");
      if (entry.currentBody.raw) {
        entry.currentBody.body.innerHTML = renderMarkdown(
          entry.currentBody.raw
        );
        highlightCodeBlocks(entry.currentBody.body);
        enhancePathLinks(entry.root);
      }
    } else if (entry.body && entry.raw) {
      entry.body.classList.remove("body-streaming");
      entry.body.innerHTML = renderMarkdown(entry.raw);
      highlightCodeBlocks(entry.body);
      enhancePathLinks(entry.root);
    }

    if (!entry.raw && !entry.reasoning) {
      const bodySeg = ensureContentSegment(entry);
      bodySeg.body.innerHTML =
        '<span style="color:var(--fg-dim)">(no response)</span>';
    } else if (!entry.raw && entry.reasoning) {
      // thinking-only response is fine; no empty body needed
    }
    refreshScrollbar(messagesEl);
  }

  function appendError(message) {
    markHasMessages();
    const el = document.createElement("div");
    el.className = "msg error";
    el.textContent = message;
    messagesEl.appendChild(el);
    scrollBottom();
  }

  function loadTurns(turns) {
    resetMessagesUi();
    if (!turns || !turns.length) {
      return;
    }
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (t.role === "user") {
        appendUser("hist-u-" + i, t.content || "", t.images, {
          turnIndex: i,
        });
      } else if (t.role === "assistant") {
        const id = "hist-a-" + i;
        // Prefer ordered timeline (thinking → tool → thinking → content)
        if (Array.isArray(t.timeline) && t.timeline.length) {
          startAssistant(id, { done: true });
          const entry = assistantBodies.get(id);
          if (entry && entry.root) {
            ensureMessageActions(entry.root, i, "assistant");
          }
          for (const item of t.timeline) {
            if (!item || !item.kind) {
              continue;
            }
            if (item.kind === "thinking" && item.text) {
              const seg = createThinkingSegment(entry, {
                done: true,
                reasoning: item.text,
              });
              entry.reasoning = (entry.reasoning || "") + item.text;
              entry.thinkingCard = seg.card;
              entry.summaryEl = seg.summaryEl;
              entry.reasoningBody = seg.body;
              entry.reasoningHost = seg.host;
              closeActiveThinking(entry);
            } else if (item.kind === "tool" && item.tool) {
              const tool = item.tool;
              const tid =
                tool.id || "hist-tool-" + i + "-" + Math.random();
              upsertToolStart(id, tid, tool.name || "tool", tool.args || {});
              upsertToolResult(
                id,
                tid,
                tool.name || "tool",
                tool.status !== "error",
                tool.summary || "",
                tool.diff,
                tool.preview
              );
            } else if (item.kind === "content" && item.text) {
              const bodySeg = ensureContentSegment(entry);
              bodySeg.raw = (bodySeg.raw || "") + item.text;
              entry.raw = (entry.raw || "") + item.text;
              bodySeg.body.innerHTML = renderMarkdown(bodySeg.raw);
              highlightCodeBlocks(bodySeg.body);
              enhancePathLinks(entry.root);
              entry.contentStarted = true;
              entry.thinkingDone = true;
            }
          }
          // Fallback content if timeline had tools/thinking but no content slice
          if (!entry.raw && t.content) {
            const bodySeg = ensureContentSegment(entry);
            entry.raw = t.content;
            bodySeg.raw = t.content;
            bodySeg.body.innerHTML = renderMarkdown(t.content);
            highlightCodeBlocks(bodySeg.body);
            enhancePathLinks(entry.root);
            entry.contentStarted = true;
          }
          finishAssistant(id);
          continue;
        }

        // Legacy: reasoning then tools then content (not content-before-tools)
        startAssistant(id, {
          done: true,
          reasoning: t.reasoning || "",
        });
        const tools = Array.isArray(t.tools) ? t.tools : [];
        for (const tool of tools) {
          const tid = tool.id || "hist-tool-" + i + "-" + Math.random();
          upsertToolStart(id, tid, tool.name || "tool", tool.args || {});
          upsertToolResult(
            id,
            tid,
            tool.name || "tool",
            tool.status !== "error",
            tool.summary || "",
            tool.diff,
            tool.preview
          );
        }
        if (t.content) {
          const entry = assistantBodies.get(id);
          if (entry) {
            const bodySeg = ensureContentSegment(entry);
            entry.raw = t.content;
            bodySeg.raw = t.content;
            bodySeg.body.innerHTML = renderMarkdown(t.content);
            highlightCodeBlocks(bodySeg.body);
            enhancePathLinks(entry.root);
            entry.contentStarted = true;
            entry.thinkingDone = true;
          }
        }
        finishAssistant(id);
      }
    }
    scrollBottom({ force: true });
  }

  function chipClassName(chip) {
    const kindClass =
      chip.kind === "folder"
        ? " chip-folder"
        : chip.kind === "special"
          ? " chip-special"
          : chip.kind === "active"
            ? " chip-active"
            : chip.kind === "document"
              ? " chip-document"
              : "";
    return (
      "chip" + kindClass + (chip.enabled === false ? " disabled" : "")
    );
  }

  function chipTitle(chip) {
    return chip.enabled === false
      ? chip.label + " (excluded — click to include)"
      : chip.label + " (click to exclude)";
  }

  function createChipEl(chip) {
    const el = document.createElement("button");
    el.type = "button";
    el.dataset.chipId = chip.id;
    el.className = chipClassName(chip);
    el.title = chipTitle(chip);

    const label = document.createElement("span");
    label.className = "chip-label";
    label.textContent = chip.label;
    el.appendChild(label);

    if (chip.removable !== false) {
      const remove = document.createElement("span");
      remove.className = "chip-remove";
      remove.setAttribute("role", "button");
      remove.setAttribute("aria-label", "Remove");
      remove.textContent = "×";
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        vscode.postMessage({ type: "removeChip", id: chip.id });
      });
      el.appendChild(remove);
    }

    el.addEventListener("click", () => {
      vscode.postMessage({ type: "toggleChip", id: chip.id });
    });
    return el;
  }

  function updateChipEl(el, chip) {
    const nextClass = chipClassName(chip);
    if (el.className !== nextClass) {
      el.className = nextClass;
    }
    const nextTitle = chipTitle(chip);
    if (el.title !== nextTitle) {
      el.title = nextTitle;
    }
    const label = el.querySelector(".chip-label");
    if (label && label.textContent !== chip.label) {
      label.textContent = chip.label;
    }
    const hasRemove = chip.removable !== false;
    const removeEl = el.querySelector(".chip-remove");
    if (hasRemove && !removeEl) {
      const remove = document.createElement("span");
      remove.className = "chip-remove";
      remove.setAttribute("role", "button");
      remove.setAttribute("aria-label", "Remove");
      remove.textContent = "×";
      remove.addEventListener("click", (e) => {
        e.stopPropagation();
        vscode.postMessage({ type: "removeChip", id: chip.id });
      });
      el.appendChild(remove);
    } else if (!hasRemove && removeEl) {
      removeEl.remove();
    }
  }

  /**
   * Reconcile chips in place — never wipe the whole row when only the
   * active-file label changes (file switch in VS Code).
   */
  function renderChips(chips) {
    const list = Array.isArray(chips) ? chips : [];
    /** @type {Map<string, HTMLElement>} */
    const existing = new Map();
    for (const child of Array.from(chipsEl.children)) {
      const id = child.dataset && child.dataset.chipId;
      if (id) {
        existing.set(id, child);
      }
    }

    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const chip = list[i];
      if (!chip || !chip.id) {
        continue;
      }
      seen.add(chip.id);
      let el = existing.get(chip.id);
      if (!el) {
        el = createChipEl(chip);
      } else {
        updateChipEl(el, chip);
      }
      // Ensure order matches list without full rebuild
      const current = chipsEl.children[i];
      if (current !== el) {
        chipsEl.insertBefore(el, current || null);
      }
    }

    for (const [id, el] of existing) {
      if (!seen.has(id)) {
        el.remove();
      }
    }
  }

  /**
   * Scroll messages to bottom when stick-to-bottom is on (or force).
   * @param {{ force?: boolean }} [opts]
   */
  function scrollBottom(opts) {
    if (!messagesEl) {
      return;
    }
    const force = Boolean(opts && opts.force);
    if (force) {
      stickToBottom = true;
    }
    if (!force && !stickToBottom) {
      refreshScrollbar(messagesEl);
      return;
    }
    programmaticScroll = true;
    const prevBehavior = messagesEl.style.scrollBehavior;
    messagesEl.style.scrollBehavior = "auto";
    messagesEl.scrollTop = messagesEl.scrollHeight;
    messagesEl.style.scrollBehavior = prevBehavior;
    refreshScrollbar(messagesEl);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        programmaticScroll = false;
      });
    });
  }

  function send() {
    if (busy) {
      return;
    }
    hideMentions();
    hideSlash();
    const text = inputEl.value.trim();
    const images = pendingImages.map((img) => ({
      dataUrl: img.dataUrl,
      name: img.name,
      mime: img.mime,
    }));
    if (!text && !images.length) {
      return;
    }

    const clientId =
      "local-u-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
    const isSlash = !images.length && isKnownSlashLine(text);

    // Slash commands: no optimistic chat bubble (host may clear / show system notice)
    if (!isSlash) {
      const displayText =
        text ||
        (images.length
          ? "Analyze " +
            images.length +
            " image" +
            (images.length === 1 ? "" : "s")
          : "");
      const uiImages = images.map((img) => ({
        name: img.name,
        dataUrl: img.dataUrl,
      }));
      appendUser(clientId, displayText, uiImages.length ? uiImages : undefined, {
        pending: true,
      });
      setBusy(true);
      showGrokWaiting();
    }

    inputEl.value = "";
    pendingImages = [];
    renderPendingImages();
    autoGrow();
    closeAllSheets();
    vscode.postMessage({
      type: "send",
      text,
      images: images.length ? images : undefined,
      clientId: isSlash ? undefined : clientId,
    });
  }

  /* ——— Events ——— */
  if (oauthLoginBtn) {
    oauthLoginBtn.addEventListener("click", (e) => {
      // Ignore non-user activations (focus steal / restored state)
      if (e && e.isTrusted === false) {
        return;
      }
      if (deviceLoginPanel) {
        deviceLoginPanel.classList.add("hidden");
      }
      oauthLoginBtn.disabled = true;
      if (deviceLoginBtn) {
        deviceLoginBtn.disabled = true;
      }
      vscode.postMessage({ type: "oauthLogin" });
      window.setTimeout(() => {
        oauthLoginBtn.disabled = false;
        if (deviceLoginBtn) {
          deviceLoginBtn.disabled = false;
        }
      }, 2500);
    });
  }
  if (deviceLoginBtn) {
    deviceLoginBtn.addEventListener("click", (e) => {
      if (e && e.isTrusted === false) {
        return;
      }
      if (deviceLoginPanel) {
        deviceLoginPanel.classList.remove("hidden");
      }
      if (deviceLoginStatus) {
        deviceLoginStatus.textContent = "Requesting code…";
      }
      vscode.postMessage({ type: "deviceLogin" });
    });
  }
  if (deviceLoginCancelBtn) {
    deviceLoginCancelBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "deviceLoginCancel" });
      if (deviceLoginPanel) {
        deviceLoginPanel.classList.add("hidden");
      }
    });
  }
  if (saveTokenBtn) {
    saveTokenBtn.addEventListener("click", () => {
      const token = tokenInput.value.trim();
      if (!token) {
        return;
      }
      vscode.postMessage({ type: "saveToken", token });
      tokenInput.value = "";
    });
  }

  if (tokenInput) {
    tokenInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveTokenBtn && saveTokenBtn.click();
      }
    });
  }

  sendBtn.addEventListener("click", send);
  cancelBtn.addEventListener("click", () => {
    vscode.postMessage({ type: "cancel" });
  });
  newChatBtn.addEventListener("click", () => {
    closeAllSheets();
    vscode.postMessage({ type: "newChat" });
  });
  if (undoEditsBtn) {
    undoEditsBtn.addEventListener("click", () => {
      if (undoEditsBtn.disabled) {
        return;
      }
      vscode.postMessage({ type: "undoLastEdits" });
    });
  }
  addFileBtn.addEventListener("click", () => {
    closeAllSheets();
    vscode.postMessage({ type: "pickFiles" });
  });

  // Paste image from clipboard
  inputEl.addEventListener("paste", (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) {
      return;
    }
    const imageItems = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it && it.type && it.type.startsWith("image/")) {
        imageItems.push(it);
      }
    }
    if (!imageItems.length) {
      return;
    }
    e.preventDefault();
    for (const it of imageItems) {
      const file = it.getAsFile();
      if (file) {
        void addImageFiles([file]);
      }
    }
  });

  // Drag & drop images / files onto composer
  const composerEl = document.querySelector(".composer");
  if (composerEl) {
    ["dragenter", "dragover"].forEach((ev) => {
      composerEl.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        composerEl.classList.add("drag-over");
      });
    });
    ["dragleave", "drop"].forEach((ev) => {
      composerEl.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (ev === "dragleave" && e.target !== composerEl) {
          // only clear when leaving composer
        }
        if (ev === "drop" || e.target === composerEl) {
          composerEl.classList.remove("drag-over");
        }
      });
    });
    composerEl.addEventListener("drop", (e) => {
      composerEl.classList.remove("drag-over");
      const dt = e.dataTransfer;
      if (!dt || !dt.files || !dt.files.length) {
        return;
      }
      const files = Array.from(dt.files);
      const images = files.filter((f) => f.type && f.type.startsWith("image/"));
      if (images.length) {
        void addImageFiles(images);
      }
      // Non-image files: ask host to pin as context via path is not available in webview
      // User can still @mention or use + File
    });
  }

  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!settingsSheet.classList.contains("hidden")) {
      closeAllSheets();
    } else {
      openSettings();
    }
  });

  settingsCloseBtn.addEventListener("click", () => closeAllSheets());
  if (modelViewCloseBtn) {
    modelViewCloseBtn.addEventListener("click", () => closeAllSheets());
  }
  if (modelBackBtn) {
    modelBackBtn.addEventListener("click", () => showSettingsRoot());
  }
  if (switchModelBtn) {
    switchModelBtn.addEventListener("click", () => showModelPicker());
  }
  if (profileBtn) {
    profileBtn.addEventListener("click", () => showProfileView());
  }
  if (profileBackBtn) {
    profileBackBtn.addEventListener("click", () => showSettingsRoot());
  }
  if (profileViewCloseBtn) {
    profileViewCloseBtn.addEventListener("click", () => closeAllSheets());
  }
  if (switchAccountBtn) {
    switchAccountBtn.addEventListener("click", () => {
      closeAllSheets();
      vscode.postMessage({ type: "switchAccount" });
    });
  }
  const setProxyBtn = document.getElementById("setProxyBtn");
  if (setProxyBtn) {
    setProxyBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "setProxy" });
    });
  }
  const openConfigFolderBtn = document.getElementById("openConfigFolderBtn");
  if (openConfigFolderBtn) {
    openConfigFolderBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "openConfigFolder" });
    });
  }
  if (mcpReloadBtn) {
    mcpReloadBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "mcpReload" });
    });
  }
  if (mcpOpenConfigBtn) {
    mcpOpenConfigBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "mcpOpenConfig" });
    });
  }
  if (doNotLinkFilesToggle) {
    doNotLinkFilesToggle.addEventListener("change", () => {
      vscode.postMessage({
        type: "setDoNotLinkFiles",
        value: doNotLinkFilesToggle.checked,
      });
    });
  }
  if (editPermissionsBtn) {
    editPermissionsBtn.addEventListener("click", () => showPermissionsView());
  }
  if (permissionsBackBtn) {
    permissionsBackBtn.addEventListener("click", () => showSettingsRoot());
  }
  if (openSkillsBtn) {
    openSkillsBtn.addEventListener("click", () => showSkillsView());
  }
  if (skillsBackBtn) {
    skillsBackBtn.addEventListener("click", () => showSettingsRoot());
  }
  if (skillsViewCloseBtn) {
    skillsViewCloseBtn.addEventListener("click", () => closeAllSheets());
  }
  if (skillsReloadBtn) {
    skillsReloadBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "skillsRefresh" });
    });
  }
  if (skillsOpenFolderBtn) {
    skillsOpenFolderBtn.addEventListener("click", () => {
      vscode.postMessage({ type: "skillsOpenFolder" });
    });
  }
  if (openPluginsBtn) {
    openPluginsBtn.addEventListener("click", () => showPluginsView("installed"));
  }
  if (pluginsBackBtn) {
    pluginsBackBtn.addEventListener("click", () => showSettingsRoot());
  }
  if (pluginsViewCloseBtn) {
    pluginsViewCloseBtn.addEventListener("click", () => closeAllSheets());
  }
  document.querySelectorAll(".plugins-tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      setPluginsTab(btn.getAttribute("data-plugins-tab") || "installed");
    });
  });
  const pluginsSearchInput = document.getElementById("pluginsSearchInput");
  if (pluginsSearchInput) {
    pluginsSearchInput.addEventListener("input", function () {
      pluginsSearchQuery = pluginsSearchInput.value || "";
      paintPluginsLists();
    });
    pluginsSearchInput.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        pluginsSearchInput.value = "";
        pluginsSearchQuery = "";
        paintPluginsLists();
        e.stopPropagation();
      }
    });
  }
  if (pluginsReloadBtn) {
    pluginsReloadBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "pluginsReload" });
    });
  }
  if (pluginsInstallPathBtn) {
    pluginsInstallPathBtn.addEventListener("click", function () {
      const source = window.prompt(
        "Install plugin from path, GitHub user/repo, or git URL:",
        ""
      );
      if (source && source.trim()) {
        vscode.postMessage({
          type: "pluginsInstall",
          source: source.trim(),
          trust: true,
        });
      }
    });
  }
  if (pluginsOpenFolderBtn) {
    pluginsOpenFolderBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "pluginsOpenFolder" });
    });
  }
  if (pluginsRefreshMarketBtn) {
    pluginsRefreshMarketBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "pluginsRefreshMarketplace" });
    });
  }
  if (planModeBtn) {
    planModeBtn.addEventListener("click", () => {
      vscode.postMessage({
        type: "setPlanMode",
        active: !planModeActive,
      });
    });
  }
  if (planReviewApproveBtn) {
    planReviewApproveBtn.addEventListener("click", () =>
      submitPlanReview("approve")
    );
  }
  if (planReviewReviseBtn) {
    planReviewReviseBtn.addEventListener("click", () =>
      submitPlanReview("revise")
    );
  }
  if (planReviewQuitBtn) {
    planReviewQuitBtn.addEventListener("click", () => submitPlanReview("quit"));
  }
  if (planReviewCloseBtn) {
    planReviewCloseBtn.addEventListener("click", () => submitPlanReview("quit"));
  }
  if (askUserSubmitBtn) {
    askUserSubmitBtn.addEventListener("click", () => submitAskUser(false));
  }
  if (askUserCancelBtn) {
    askUserCancelBtn.addEventListener("click", () => submitAskUser(true));
  }
  if (askUserCloseBtn) {
    askUserCloseBtn.addEventListener("click", () => submitAskUser(true));
  }
  if (permissionsViewCloseBtn) {
    permissionsViewCloseBtn.addEventListener("click", () => closeAllSheets());
  }
  document.querySelectorAll("[data-perm]").forEach((el) => {
    el.addEventListener("change", () => {
      const key = el.getAttribute("data-perm");
      if (!key) {
        return;
      }
      vscode.postMessage({
        type: "setPermission",
        key,
        value: el.checked,
      });
    });
  });

  // Permission mode chip (Manual / Plan / Accept edits / Bypass)
  (function wirePermModeUi() {
    const btn = document.getElementById("permModeBtn");
    const menu = document.getElementById("permModeMenu");
    if (!btn || !menu) {
      return;
    }
    const closeMenu = () => {
      menu.classList.add("hidden");
      btn.setAttribute("aria-expanded", "false");
    };
    const openMenu = () => {
      document.querySelectorAll(".msg-actions-menu").forEach(function (m) {
        m.classList.add("hidden");
      });
      menu.classList.remove("hidden");
      btn.setAttribute("aria-expanded", "true");
    };
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (menu.classList.contains("hidden")) {
        openMenu();
      } else {
        closeMenu();
      }
    });
    menu.querySelectorAll(".perm-mode-item").forEach(function (item) {
      item.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const mode = item.getAttribute("data-mode");
        if (!mode) {
          return;
        }
        closeMenu();
        applyPermissionModeUi(mode);
        vscode.postMessage({ type: "setPermissionMode", mode: mode });
      });
    });
    document.addEventListener("click", function (e) {
      if (!menu.classList.contains("hidden")) {
        const t = e.target;
        if (t !== btn && !menu.contains(t) && !btn.contains(t)) {
          closeMenu();
        }
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !menu.classList.contains("hidden")) {
        closeMenu();
      }
    });
  })();

  // Allowlist textareas (one pattern per line)
  (function wireAllowlistEditors() {
    const fields = [
      ["permAllowedTools", "allowedTools"],
      ["permAllowedShell", "allowedShell"],
      ["permAllowedMcp", "allowedMcp"],
    ];
    fields.forEach(function (pair) {
      const el = document.getElementById(pair[0]);
      if (!el) {
        return;
      }
      let timer = null;
      const commit = function () {
        const lines = String(el.value || "")
          .split(/\r?\n/)
          .map(function (s) {
            return s.trim();
          })
          .filter(Boolean);
        vscode.postMessage({
          type: "setPermission",
          key: pair[1],
          value: lines,
        });
      };
      el.addEventListener("change", commit);
      el.addEventListener("blur", commit);
      el.addEventListener("input", function () {
        if (timer) {
          clearTimeout(timer);
        }
        timer = setTimeout(commit, 600);
      });
    });
  })();

  if (permMaxSteps) {
    const commitSteps = () => {
      let n = Number(permMaxSteps.value);
      if (!Number.isFinite(n)) {
        n = 192;
      }
      n = Math.max(1, Math.min(192, Math.floor(n)));
      permMaxSteps.value = String(n);
      vscode.postMessage({
        type: "setPermission",
        key: "maxSteps",
        value: n,
      });
    };
    const nudge = (delta) => {
      let n = Number(permMaxSteps.value);
      if (!Number.isFinite(n)) {
        n = 192;
      }
      n = Math.max(1, Math.min(192, Math.floor(n) + delta));
      permMaxSteps.value = String(n);
      commitSteps();
    };
    permMaxSteps.addEventListener("change", commitSteps);
    permMaxSteps.addEventListener("blur", commitSteps);
    const dec = document.getElementById("permStepsDec");
    const inc = document.getElementById("permStepsInc");
    if (dec) {
      dec.addEventListener("click", () => nudge(-1));
    }
    if (inc) {
      inc.addEventListener("click", () => nudge(1));
    }
  }

  historyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (historyPopover && !historyPopover.classList.contains("hidden")) {
      closeHistory();
    } else {
      openHistory();
    }
  });

  settingsSheet.addEventListener("click", (e) => {
    if (e.target === settingsSheet) {
      closeAllSheets();
    }
  });

  document.addEventListener("click", (e) => {
    if (!historyPopover || historyPopover.classList.contains("hidden")) {
      return;
    }
    const t = e.target;
    if (
      t instanceof Node &&
      !historyPopover.contains(t) &&
      !(historyBtn && historyBtn.contains(t))
    ) {
      closeHistory();
    }
  });

  inputEl.addEventListener("input", () => {
    autoGrow();
    if (getSlashAtCursor()) {
      scheduleSlashQuery();
    } else {
      hideSlash();
      scheduleMentionQuery();
    }
  });
  inputEl.addEventListener("keydown", (e) => {
    // Slash navigation
    if (
      slashMode &&
      slashItems.length &&
      mentionPopup &&
      !mentionPopup.classList.contains("hidden") &&
      mentionPopup.dataset.mode === "slash"
    ) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        slashActiveIndex = (slashActiveIndex + 1) % slashItems.length;
        renderSlashPopup();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        slashActiveIndex =
          (slashActiveIndex - 1 + slashItems.length) % slashItems.length;
        renderSlashPopup();
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        applySlash(slashItems[slashActiveIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        hideSlash();
        return;
      }
    }

    // Mention navigation
    if (mentionItems.length && mentionPopup && !mentionPopup.classList.contains("hidden")) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        mentionActiveIndex = (mentionActiveIndex + 1) % mentionItems.length;
        renderMentionPopup();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        mentionActiveIndex =
          (mentionActiveIndex - 1 + mentionItems.length) % mentionItems.length;
        renderMentionPopup();
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        applyMention(mentionItems[mentionActiveIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        hideMentions();
        return;
      }
    }

    if (e.key === "Escape") {
      hideMentions();
      hideSlash();
    }

    if (e.key !== "Enter") {
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (useCtrlEnter) {
      if (mod) {
        e.preventDefault();
        send();
      }
    } else if (!e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  inputEl.addEventListener("blur", () => {
    // Delay so mousedown on mention item can fire first
    setTimeout(() => {
      if (document.activeElement !== inputEl) {
        hideMentions();
      }
    }, 150);
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    switch (msg.type) {
      case "authState":
        setSignedIn(msg.signedIn);
        if (msg.signedIn && deviceLoginPanel) {
          deviceLoginPanel.classList.add("hidden");
        }
        break;
      case "deviceLoginInfo":
        if (deviceLoginPanel) {
          deviceLoginPanel.classList.remove("hidden");
        }
        if (deviceUserCode) {
          deviceUserCode.textContent = msg.userCode || "————";
        }
        if (deviceVerifyLink) {
          const href =
            msg.verificationUriComplete || msg.verificationUri || "#";
          deviceVerifyLink.href = href;
          deviceVerifyLink.textContent = msg.verificationUri || href;
        }
        if (deviceLoginStatus) {
          deviceLoginStatus.textContent = "Waiting for approval…";
        }
        break;
      case "deviceLoginStatus":
        if (deviceLoginStatus) {
          deviceLoginStatus.textContent = msg.message || "";
          deviceLoginStatus.classList.toggle("ok", Boolean(msg.ok));
          deviceLoginStatus.classList.toggle(
            "err",
            msg.done && !msg.ok
          );
        }
        if (msg.done && msg.ok && deviceLoginPanel) {
          deviceLoginPanel.classList.add("hidden");
        }
        break;
      case "config":
        applyConfig(msg);
        break;
      case "profile":
        renderProfile(msg);
        break;
      case "chips":
        renderChips(msg.chips || []);
        break;
      case "activeHint": {
        const hint = msg.hint ? msg.hint : "";
        if (hint !== lastActiveHint) {
          lastActiveHint = hint;
          if (activeHintEl) {
            activeHintEl.textContent = hint;
          }
        }
        break;
      }
      case "chatReset":
        hideGrokWaiting();
        resetMessagesUi();
        break;
      case "contextStatus":
        applyContextStatus(msg);
        break;
      case "sessionState": {
        const title = msg.title || "Untitled";
        const sid = msg.sessionId || "";
        if (sessionTitle && title !== lastSessionTitle) {
          lastSessionTitle = title;
          sessionTitle.textContent = title;
          sessionTitle.title = title;
        }
        if (sid !== activeSessionId) {
          activeSessionId = sid;
          // Active highlight only — do not rebuild history list
          if (historyList && historyList.childElementCount) {
            for (const row of historyList.children) {
              const id =
                row.dataset.sessionId ||
                (row.querySelector("[data-open]") &&
                  row.querySelector("[data-open]").getAttribute("data-open"));
              row.classList.toggle("active", id === activeSessionId);
            }
          }
        }
        break;
      }
      case "historyList":
        historySessions = msg.sessions || [];
        activeSessionId = msg.activeId || activeSessionId;
        renderHistory();
        break;
      case "sessionLoaded": {
        const title = msg.title || "Untitled";
        lastSessionTitle = title;
        if (sessionTitle) {
          sessionTitle.textContent = title;
          sessionTitle.title = title;
        }
        activeSessionId = msg.sessionId || "";
        loadTurns(msg.turns || []);
        break;
      }
      case "conversationRewound": {
        if (msg.title && sessionTitle) {
          lastSessionTitle = msg.title;
          sessionTitle.textContent = msg.title;
          sessionTitle.title = msg.title;
        }
        if (msg.sessionId) {
          activeSessionId = msg.sessionId;
        }
        loadTurns(msg.turns || []);
        hideGrokWaiting();
        setBusy(false);
        break;
      }
      case "systemNotice":
        appendSystemNotice(msg.id, msg.text, msg.kind);
        break;
      case "slashCatalog":
        slashCatalog = Array.isArray(msg.commands) ? msg.commands : [];
        break;
      case "openPermissions":
        if (typeof showPermissionsView === "function") {
          showPermissionsView();
        }
        break;
      case "fillInput":
        if (typeof msg.text === "string") {
          inputEl.value = msg.text;
          autoGrow();
          inputEl.focus();
        }
        break;
      case "userMessage": {
        // Reconcile optimistic bubble: same clientId or last pending user msg
        let el = null;
        if (msg.clientId) {
          el = messagesEl.querySelector(
            '.msg.user[data-id="' + CSS.escape(String(msg.clientId)) + '"]'
          );
        }
        if (!el) {
          el = messagesEl.querySelector(".msg.user[data-pending='1']");
        }
        if (el) {
          el.dataset.id = msg.id || el.dataset.id || "";
          el.removeAttribute("data-pending");
          // Refresh text only if host has different display text
          if (msg.text) {
            const textEl = el.querySelector(".user-text");
            if (textEl && textEl.textContent !== msg.text) {
              textEl.textContent = msg.text;
            }
          }
          if (typeof msg.turnIndex === "number") {
            el.dataset.turnIndex = String(msg.turnIndex);
            ensureRewindButton(el, msg.turnIndex);
          }
        } else {
          appendUser(msg.id, msg.text, msg.images, {
            turnIndex:
              typeof msg.turnIndex === "number" ? msg.turnIndex : undefined,
          });
        }
        break;
      }
      case "userMessageClear": {
        // Remove optimistic bubble (e.g. /compact is not a chat turn)
        const id = msg.clientId;
        if (id) {
          const el = messagesEl.querySelector(
            '.msg.user[data-id="' + CSS.escape(String(id)) + '"]'
          );
          if (el) {
            el.remove();
          }
        }
        const still = messagesEl.querySelector(".msg.user, .msg.assistant");
        if (!still) {
          hasMessages = false;
          updateEmpty();
        }
        break;
      }
      case "mentionResults":
        onMentionResults(msg);
        break;
      case "imagesPicked":
        if (msg.images && msg.images.length) {
          for (const img of msg.images) {
            if (img && img.dataUrl) {
              addPendingImage(img.dataUrl, img.name);
            }
          }
        }
        break;
      case "assistantStart":
        // Keep bottom wait dock running for whole prompt; only hide when busy ends
        startAssistant(msg.id);
        break;
      case "assistantReasoning":
        appendReasoning(msg.id, msg.text);
        break;
      case "assistantPhase":
        applyAssistantPhase(msg.id, msg.phase);
        break;
      case "assistantDelta":
        appendAssistantDelta(msg.id, msg.text);
        break;
      case "toolStart":
        upsertToolStart(
          msg.messageId,
          msg.toolId,
          msg.name || "tool",
          msg.args || {}
        );
        break;
      case "toolResult":
        upsertToolResult(
          msg.messageId,
          msg.toolId,
          msg.name || "tool",
          Boolean(msg.ok),
          msg.summary || "",
          msg.diff,
          msg.preview
        );
        break;
      case "toolConfirm":
        showToolConfirm(msg);
        break;
      case "toolConfirmClear":
        clearToolConfirm(msg.requestId);
        break;
      case "diffPreview":
        showDiffOnBlock(
          msg.path || "",
          msg.diff || "",
          Boolean(msg.exists)
        );
        break;
      case "applyResult":
        if (msg.message) {
          showToast({
            variant: msg.ok ? "success" : "error",
            title: msg.ok ? "Applied" : "Apply failed",
            message: msg.message,
          });
        }
        break;
      case "toast":
        showToast(msg);
        break;
      case "toastUpdate":
        updateToast(msg);
        break;
      case "toastDismiss":
        dismissToast(msg.id);
        break;
      case "mcpStatus":
        renderMcpStatus(msg);
        break;
      case "skillsStatus":
        renderSkillsStatus(msg);
        break;
      case "pluginsStatus":
        renderPluginsStatus(msg);
        break;
      case "openPlugins":
        if (settingsSheet) {
          settingsSheet.classList.remove("hidden");
        }
        showPluginsView("installed");
        break;
      case "planModeState":
        applyPlanModeUi(Boolean(msg.active));
        break;
      case "planReview":
        showPlanReview(msg);
        break;
      case "planReviewClear":
        if (!msg.requestId || msg.requestId === planReviewRequestId) {
          hidePlanReview();
        }
        break;
      case "askUser":
        showAskUser(msg);
        break;
      case "askUserClear":
        if (!msg.requestId || msg.requestId === askUserRequestId) {
          hideAskUser();
        }
        break;
      case "subagentStatus":
        renderSubagentDock(msg);
        break;
      case "checkpointState":
        if (undoEditsBtn) {
          const can = Boolean(msg.canUndo);
          const files = Array.isArray(msg.files) ? msg.files : [];
          const n = msg.stackSize || (can ? 1 : 0);
          const key = JSON.stringify({ can, files, n });
          if (key !== lastCheckpointKey) {
            lastCheckpointKey = key;
            undoEditsBtn.disabled = !can;
            undoEditsBtn.title = can
              ? "Undo last agent edits (" +
                (files.length || "?") +
                " file(s), stack " +
                n +
                ")"
              : "Undo last agent edits (nothing to undo)";
          }
        }
        break;
      case "assistantDone":
        finishAssistant(msg.id, msg.turnIndex);
        // status:busy false usually follows; hide dock when turn ends
        hideGrokWaiting();
        break;
      case "permissionMode":
        applyPermissionModeUi(msg.mode || "manual");
        break;
      case "permissions":
        applyPermissionsToUi(msg.permissions || {});
        break;
      case "error":
        appendError(msg.message || "Unknown error");
        hideGrokWaiting();
        break;
      case "status":
        setBusy(Boolean(msg.busy));
        break;
    }
  });

  const inputWrap = inputEl.closest(".composer-input-wrap");
  attachCustomScrollbar(messagesEl, messagesHost);
  attachCustomScrollbar(inputEl, inputWrap);

  // Stick-to-bottom: unlock when user scrolls up; re-stick near bottom
  if (messagesEl) {
    messagesEl.addEventListener("scroll", updateStickFromUserScroll, {
      passive: true,
    });
    messagesEl.addEventListener(
      "wheel",
      (e) => {
        if (e.deltaY < 0) {
          // Immediate unlock so streaming deltas do not yank the viewport down
          stickToBottom = false;
        } else if (e.deltaY > 0) {
          // Re-evaluate after the wheel scroll applies
          requestAnimationFrame(updateStickFromUserScroll);
        }
      },
      { passive: true }
    );
    messagesEl.addEventListener(
      "touchmove",
      () => {
        // Touch pan: re-check after the browser updates scrollTop
        requestAnimationFrame(updateStickFromUserScroll);
      },
      { passive: true }
    );
  }

  bindEffortSlider();
  renderEffortSlider();

  updateEmpty();
  autoGrow();
  vscode.postMessage({ type: "ready" });
})();
