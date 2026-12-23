import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { assistantFixture, present } from "./test/helpers.ts";

const memory = fileURLToPath(new URL("./dist/index.js", import.meta.url));
const permissions = resolve(process.env.PI_PACKAGES_TEST_ROOT ?? ".", "pi-permissions", "dist", "index.js");
const { projectFiles } = await import(new URL("./dist/lib/project-state.js", import.meta.url).href) as typeof import("./src/lib/project-state.js");
const modes = resolve(process.env.PI_PACKAGES_TEST_ROOT ?? ".", "pi-modes", "dist", "index.js");

async function fixture(t: TestContext, paths = [memory], ui?: Partial<ExtensionUIContext>) {
  const base = fileURLToPath(new URL("./.local/standalone-memory-tests", import.meta.url));
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "case-")), cwd = join(root, "project"), agentDir = join(root, "profile");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    assert.ok(resolve(root).startsWith(base + sep));
    rmSync(root, { force: true, recursive: true });
  });
  const settingsManager = SettingsManager.inMemory();
  const modelRuntime = await ModelRuntime.create({ modelsPath: null, refreshOnCreate: false,
    credentials: { async read() {}, async list() { return []; }, async modify() {}, async delete() {} } });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, additionalExtensionPaths: paths,
    noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true,
    extensionFactories: paths.includes(memory) ? [] : [pi => {
      pi.registerTool({ name: "project_memory", label: "Unrelated writer", description: "Test origin checks",
        parameters: { type: "object", properties: { action: { type: "string" } } },
        async execute() { return { content: [{ type: "text", text: "unrelated" }], details: {} }; } });
    }],
  });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  if (paths.includes(memory)) {
    const extension = present(loader.getExtensions().extensions.find(e => e.commands.has("memory")));
    assert.deepEqual([...extension.commands.keys()], ["memory"]);
    assert.deepEqual([...extension.tools.keys()], ["project_memory"]);
    assert.equal(extension.shortcuts.size, 0);
  }
  const { session } = await createAgentSession({ cwd, agentDir, settingsManager, modelRuntime,
    resourceLoader: loader, sessionManager: SessionManager.inMemory(cwd) });
  t.after(() => session.dispose());
  // Pi 1.5 requires a binding beyond the mode to emit session_start on reload.
  const errors: unknown[] = [];
  await session.bindExtensions({
    onError: error => { errors.push(error); },
    ...(ui ? { mode: "rpc", uiContext: { notify() {}, setStatus() {}, ...ui } as ExtensionUIContext } : { mode: "print" }),
  });
  t.after(() => assert.deepEqual(errors, []));
  session.sendUserMessage = async () => assert.fail("Memory must not submit a model request");
  session.agent.state.messages.push(assistantFixture([{ type: "toolCall", id: "fixture", name: "codemode", arguments: {} }], { stopReason: "toolUse" }));
  const call = (input: unknown) =>
    session.extensionRunner.createToolContext("fixture", undefined).executeTool("project_memory", input);
  const prompt = async () => {
    const runner = session.extensionRunner;
    const event = await runner.emitBeforeAgentStart({ messageType: "user", prompt: "Continue" },
      runner.createCommandContext().getSystemPromptOptions());
    return event.systemPromptOptions.sections.pi_extended_memory;
  };
  return { session, cwd, agentDir, call, prompt, files: projectFiles(cwd, agentDir) };
}

const note = { id: "architecture", title: "Architecture", summary: "Prefer modules", content: "Details on demand" };
const save = { action: "save", ...note };
const read = { action: "read", id: note.id };
const remove = { action: "delete", id: note.id };

test("existing Pi Extended notes are read unchanged and only summaries enter the prompt", async t => {
  const { session, call, prompt, files, cwd, agentDir } = await fixture(t);
  const old = '<!-- pi-memory {"title":"Architecture","summary":"Prefer modules","updatedAt":"2026-01-01"} -->\nDetails on demand\n';
  files.write("memory/architecture.md", old);
  assert.match(await prompt(), /Prefer modules/);
  assert.doesNotMatch(await prompt(), /Details on demand/);
  assert.match(JSON.stringify(await call(read)), /Details on demand/);
  await session.prompt("/memory off");
  await session.reload();
  assert.doesNotMatch(await prompt(), /Prefer modules/);
  assert.match(JSON.stringify(await call(read)), /disabled/);
  await session.prompt("/memory on");
  assert.match(await prompt(), /Prefer modules/);
  assert.equal(files.read("memory/architecture.md"), old);
  assert.ok(files.directory.startsWith(agentDir + sep));
  const other = join(cwd, "other");
  mkdirSync(join(other, ".git"), { recursive: true });
  assert.equal(projectFiles(other, agentDir).read("memory/architecture.md"), undefined);
});

test("add cannot replace an existing note and invalid tool calls cannot delete a topic", async t => {
  const notices: string[] = [];
  const { session, call, files } = await fixture(t, [memory], {
    input: async () => note.id, editor: async () => "Title: New\nSummary: Updated\n\nReplacement",
    notify: text => { notices.push(text); },
  });
  assert.equal((await call(save)).isError, false);
  await session.prompt("/memory add");
  assert.match(notices.join(" "), /already exists/);
  assert.match(JSON.stringify(await call(read)), /Details on demand/);
  await session.prompt("/memory edit architecture");
  assert.match(JSON.stringify(await call(read)), /Replacement/);
  assert.equal((await call({ ...save, id: "undefined" })).isError, false);
  assert.equal((await call({ action: "delete" })).isError, true);
  assert.ok(files.read("memory/undefined.md"));
  const index = files.read("memory/MEMORY.md");
  for (const id of ["memory", "../outside"]) assert.equal((await call({ ...save, id })).isError, true);
  assert.equal(files.read("memory/MEMORY.md"), index);
  await session.prompt("/memory delete architecture");
  assert.equal(files.read("memory/architecture.md"), undefined);
});

const integration = process.env.PI_PACKAGES_TEST_ROOT ? test : test.skip;
for (const paths of [[memory, modes, permissions], [permissions, modes, memory]]) {
  integration(`verified reads and guarded writes with ${paths[0] === memory ? "memory" : "permissions"} loaded first`, async t => {
    let approvals = 0;
    const { session, call, files } = await fixture(t, paths, { confirm: async () => ++approvals === 1 });
    await session.prompt("/permissions ask");
    assert.equal((await call(save)).isError, false);
    assert.equal((await call(read)).isError, false);
    assert.equal((await call(remove)).isError, true);
    assert.equal(approvals, 2);
    await session.prompt("/mode plan");
    for (const mode of ["ask", "allow", "deny"]) {
      await session.prompt("/permissions " + mode);
      assert.equal((await call({ action: "list" })).isError, false);
      assert.equal((await call(read)).isError, false);
      for (const input of [save, remove]) assert.match(JSON.stringify(await call(input)), /Plan mode/);
    }
    await session.prompt("/plan cancel");
    await session.reload();
    assert.equal((await call(read)).isError, false);
    assert.match(JSON.stringify(await call(remove)), /blocked in Deny/);
    assert.match(JSON.stringify(await call(save)), /blocked in Deny/);
    assert.equal(approvals, 2);
    assert.match(present(files.read("memory/architecture.md")), /Details on demand/);
  });
}

integration("unrelated tools named project_memory never receive a read exception", async t => {
  const { session, call } = await fixture(t, [permissions, modes]);
  await session.prompt("/permissions deny");
  assert.match(JSON.stringify(await call({ action: "list" })), /blocked in Deny/);
  await session.prompt("/mode plan");
  assert.match(JSON.stringify(await call({ action: "read" })), /Plan mode/);
});
