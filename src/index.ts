import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fileURLToPath } from "node:url";
import { registerMemory } from "./lib/memory-commands.ts";
import { MemoryStore, memoryPrompt } from "./lib/memory.ts";
import { projectFiles } from "./lib/project-state.ts";
import { planBlocksChanges, registerMemoryTool } from "./lib/workspace-tools.ts";

export default function piMemory(pi: ExtensionAPI) {
  const store = (ctx: ExtensionContext) => new MemoryStore(projectFiles(ctx.cwd, getAgentDir()));
  let release: (() => void) | undefined;
  pi.on("session_start", (_event, ctx) => {
    release?.();
    release = registerMemoryTool(ctx.sessionManager, fileURLToPath(import.meta.url));
  });
  pi.on("session_shutdown", () => { release?.(); release = undefined; });
  registerMemory(pi, store, ctx => planBlocksChanges(ctx.sessionManager));
  pi.on("before_agent_start", (event, ctx) => {
    const prompt = memoryPrompt(store(ctx));
    if (event.systemPromptOptions.forceSystemPrompt !== undefined) {
      return { systemPrompt: `${event.systemPrompt}\n\n${prompt}` };
    }
    event.systemPromptOptions.sections.pi_extended_memory = prompt;
  });
}
