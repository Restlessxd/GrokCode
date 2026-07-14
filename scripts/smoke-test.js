/**
 * GrokCode smoke pack — pure unit checks against compiled out/.
 * Run: npm run test:smoke  (or node scripts/smoke-test.js)
 *
 * Does not need VS Code UI or network (except optional skips).
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.join(__dirname, "..");
const out = path.join(root, "out");

function req(rel) {
  return require(path.join(out, rel));
}

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed += 1;
    failures.push({ name, err: e });
    console.log(`  FAIL ${name}`);
    console.log(`       ${e && e.message ? e.message : e}`);
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed += 1;
    failures.push({ name, err: e });
    console.log(`  FAIL ${name}`);
    console.log(`       ${e && e.message ? e.message : e}`);
  }
}

console.log("\nGrokCode smoke pack\n");

// ——— permissionMode ———
console.log("permissionMode");
{
  const {
    isAllowlisted,
    isShellAllowlisted,
    flagsForPermissionMode,
    normalizePermissionMode,
  } = req("config/permissionMode.js");

  test("normalizePermissionMode aliases", () => {
    assert.strictEqual(normalizePermissionMode("yolo"), "bypass");
    assert.strictEqual(normalizePermissionMode("auto"), "acceptEdits");
    assert.strictEqual(normalizePermissionMode("ask"), "manual");
    assert.strictEqual(normalizePermissionMode("nope"), "manual");
  });

  test("flagsForPermissionMode", () => {
    assert.deepStrictEqual(flagsForPermissionMode("bypass"), {
      planMode: false,
      confirmWrite: false,
      confirmTerminal: false,
      confirmMcp: false,
    });
    assert.strictEqual(flagsForPermissionMode("acceptEdits").confirmWrite, false);
    assert.strictEqual(flagsForPermissionMode("acceptEdits").confirmTerminal, true);
    assert.strictEqual(flagsForPermissionMode("plan").planMode, true);
    assert.strictEqual(flagsForPermissionMode("manual").confirmWrite, true);
  });

  test("isAllowlisted exact / prefix / glob / regex", () => {
    assert.ok(isAllowlisted("read_file", ["read_file"]));
    assert.ok(isAllowlisted("git_status", ["git_*"]));
    assert.ok(isAllowlisted("mcp__github__create", ["mcp__github__*"]));
    assert.ok(isAllowlisted("FOO", ["/foo/i"]));
    assert.ok(!isAllowlisted("write_file", ["read_file"]));
  });

  test("isShellAllowlisted substring", () => {
    assert.ok(isShellAllowlisted("npm test -- --ci", ["npm test"]));
    assert.ok(isShellAllowlisted("git status -sb", ["git status"]));
    assert.ok(!isShellAllowlisted("rm -rf /", ["npm test"]));
  });
}

// ——— terminalSafety ———
console.log("\nterminalSafety");
{
  const { findBlockedTerminalCommand } = req("tools/terminalSafety.js");

  test("blocks rm -rf / style", () => {
    const b = findBlockedTerminalCommand("sudo rm -rf /", {
      useDefaults: true,
      extraPatterns: [],
    });
    assert.ok(b, "expected block");
  });

  test("allows npm test", () => {
    const b = findBlockedTerminalCommand("npm test", {
      useDefaults: true,
      extraPatterns: [],
    });
    assert.ok(!b);
  });

  test("extra user pattern", () => {
    const b = findBlockedTerminalCommand("do_bad_thing", {
      useDefaults: false,
      extraPatterns: ["bad_thing"],
    });
    assert.ok(b);
  });
}

// ——— slash history helpers ———
console.log("\nslash helpers");
{
  const {
    truncateApiMessagesToUserTurns,
    countUserTurns,
  } = req("slash/commands.js");

  test("countUserTurns", () => {
    assert.strictEqual(
      countUserTurns([
        { role: "user", content: "a" },
        { role: "assistant", content: "b" },
        { role: "user", content: "c" },
      ]),
      2
    );
  });

  test("truncateApiMessagesToUserTurns", () => {
    const api = [
      { role: "user", content: "1" },
      { role: "assistant", content: "a1" },
      { role: "user", content: "2" },
      { role: "assistant", content: "a2" },
      { role: "user", content: "3" },
    ];
    const cut = truncateApiMessagesToUserTurns(api, 2);
    assert.strictEqual(countUserTurns(cut.map((m) => ({ role: m.role }))), 2);
    assert.ok(cut.length >= 2);
  });
}

// ——— checkpointStore serialize / LIFO ———
console.log("\ncheckpointStore");
{
  // vscode is required by checkpointStore — provide a minimal stub
  const Module = require("module");
  const orig = Module.prototype.require;
  Module.prototype.require = function (id) {
    if (id === "vscode") {
      return {
        workspace: {
          openTextDocument: () => Promise.resolve({}),
        },
        window: {
          showTextDocument: () => Promise.resolve(),
        },
      };
    }
    return orig.apply(this, arguments);
  };

  try {
    // Clear cache so stub applies
    const cpPath = path.join(out, "tools/checkpointStore.js");
    delete require.cache[require.resolve(cpPath)];
    const { CheckpointStore } = require(cpPath);

    test("checkpoint serialize + restore stack", () => {
      const a = new CheckpointStore();
      a.beginTurn("t1", { afterUserTurnIndex: 0 });
      const tmp = path.join(os.tmpdir(), `grokcode-smoke-${Date.now()}.txt`);
      fs.writeFileSync(tmp, "v1", "utf8");
      a.recordBeforeWrite(tmp, path.basename(tmp), "v1");
      fs.writeFileSync(tmp, "v2", "utf8");
      a.commitTurn();
      assert.strictEqual(a.stackSize(), 1);

      const json = a.toJSON();
      const b = new CheckpointStore();
      b.loadFromJSON(json);
      assert.strictEqual(b.stackSize(), 1);
      const r = b.undoLast();
      assert.ok(r.checkpointsUndone === 1);
      assert.strictEqual(fs.readFileSync(tmp, "utf8"), "v1");
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
    });

    test("undoAfterUserTurn keeps earlier", () => {
      const s = new CheckpointStore();
      s.beginTurn("a", { afterUserTurnIndex: 0 });
      s.recordBeforeWrite("/fake/a", "a", "oldA");
      s.commitTurn();
      s.beginTurn("b", { afterUserTurnIndex: 2 });
      s.recordBeforeWrite("/fake/b", "b", "oldB");
      s.commitTurn();
      const r = s.undoAfterUserTurn(0);
      assert.strictEqual(r.checkpointsUndone, 1);
      assert.strictEqual(s.stackSize(), 1);
    });

    test("toJSON includes building turn", () => {
      const s = new CheckpointStore();
      s.beginTurn("open", { afterUserTurnIndex: 1 });
      s.recordBeforeWrite("/x", "x", "old");
      const j = s.toJSON();
      assert.strictEqual(j.stack.length, 1);
    });
  } finally {
    Module.prototype.require = orig;
  }
}

// ——— sessionRuntime ———
console.log("\nsessionRuntime");
{
  const {
    saveSessionRuntime,
    loadSessionRuntime,
    patchSessionRuntime,
    clearSessionRuntime,
  } = req("sessions/sessionRuntime.js");

  test("save / load / patch / clear runtime", () => {
    const id = `smoke-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    saveSessionRuntime({
      version: 1,
      sessionId: id,
      updatedAt: Date.now(),
      planMode: true,
      agentRunning: true,
      runLabel: "hello",
      checkpoints: { seq: 1, stack: [] },
    });
    const loaded = loadSessionRuntime(id);
    assert.ok(loaded);
    assert.strictEqual(loaded.planMode, true);
    assert.strictEqual(loaded.agentRunning, true);
    assert.strictEqual(loaded.runLabel, "hello");

    const patched = patchSessionRuntime(id, { agentRunning: false });
    assert.strictEqual(patched.agentRunning, false);
    assert.strictEqual(patched.planMode, true);

    clearSessionRuntime(id);
    assert.ok(!loadSessionRuntime(id));
  });
}

// ——— subagent registry ———
console.log("\nsubagent registry");
{
  const { getSubagentRegistry } = req("subagents/registry.js");
  const reg = getSubagentRegistry();

  test("create / countRunning / cancel", () => {
    const rec = reg.create({
      type: "explore",
      description: "smoke",
      prompt: "test",
      capability: "read-only",
      isolation: "none",
      depth: 1,
      parentSessionId: "sess-smoke",
      status: "running",
    });
    assert.ok(rec.id);
    assert.ok(reg.countRunning() >= 1);
    const ac = new AbortController();
    reg.setAbort(rec.id, ac);
    assert.ok(reg.cancel(rec.id));
    assert.strictEqual(reg.get(rec.id).status, "cancelled");
    assert.ok(ac.signal.aborted);
  });
}

// ——— mcp names ———
console.log("\nmcpNames");
{
  const { isMcpToolName } = req("mcp/mcpNames.js");
  test("isMcpToolName", () => {
    assert.ok(isMcpToolName("mcp__context7__resolve"));
    assert.ok(!isMcpToolName("read_file"));
  });
}

// ——— toolSelect packs ———
console.log("\ntoolSelect");
{
  const { selectTools, inferToolPacks } = req("tools/toolSelect.js");

  test("inferToolPacks includes terminal for npm", () => {
    const packs = inferToolPacks("please run npm test");
    assert.ok(packs.includes("terminal"));
  });

  test("selectTools parent has spawn tools", () => {
    const r = selectTools({
      userText: "explore the codebase",
      allowRead: true,
      allowWrite: true,
      allowTerminal: true,
      allowSubagents: true,
    });
    assert.ok(r.names.includes("spawn_subagent"));
    assert.ok(r.names.includes("wait_subagents"));
    assert.ok(r.names.includes("subagent_scratchpad"));
  });

  test("selectTools plan mode strips write", () => {
    const r = selectTools({
      userText: "plan a refactor",
      planMode: true,
      allowRead: true,
      allowWrite: true,
      allowTerminal: true,
      allowSubagents: true,
    });
    assert.ok(!r.names.includes("write_file"));
    assert.ok(r.names.includes("update_plan"));
    assert.ok(!r.names.includes("spawn_subagent"));
  });
}

// ——— permissionsStore normalize (uses real home — soft) ———
console.log("\npermissionsStore");
{
  const { defaultPermissions, normalizePermissionMode } = {
    defaultPermissions: req("config/permissionsStore.js").defaultPermissions,
    normalizePermissionMode: req("config/permissionMode.js").normalizePermissionMode,
  };
  test("defaultPermissions has allowlists", () => {
    const d = defaultPermissions();
    assert.ok(Array.isArray(d.allowedTools));
    assert.ok(d.allowedTools.includes("read_file"));
    assert.strictEqual(d.permissionMode, "manual");
  });
  test("mode still normalizes", () => {
    assert.strictEqual(normalizePermissionMode("bypassPermissions"), "bypass");
  });
}

// ——— localTokenizer estimate ———
console.log("\nlocalTokenizer");
{
  const { SessionTokenTracker } = req("api/localTokenizer.js");
  test("SessionTokenTracker basic recompute", () => {
    const t = new SessionTokenTracker();
    t.setModel("grok-4.5");
    t.recomputeFromMessages([
      { role: "system", content: "You are helpful." },
      { role: "user", content: "Hello world" },
    ]);
    const s = t.getStatus ? t.getStatus() : null;
    // API may vary — just ensure no throw and positive estimate if available
    if (s && typeof s.estimated === "number") {
      assert.ok(s.estimated > 0);
    }
  });
}

console.log("\n────────────────────────────");
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log("\nFailures:");
  for (const f of failures) {
    console.log(` - ${f.name}: ${f.err && f.err.stack ? f.err.stack.split("\n")[0] : f.err}`);
  }
  process.exit(1);
}
console.log("Smoke pack green.\n");
process.exit(0);
