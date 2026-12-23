import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { MemoryStore } from "./memory.ts";
import type { WorkspacePage } from "../ui/workspace-screen.ts";
import { edit, notify, result, screen } from "../ui/workspace-dialog.ts";

const string = { type: "string" };
const memorySchema = { type: "object", properties: {
  action: { type: "string", enum: ["list", "read", "save", "delete"] }, id: string, title: string, summary: string, content: string,
}, required: ["action"], additionalProperties: false };

export function registerMemory(pi: ExtensionAPI, store: (ctx: ExtensionContext) => MemoryStore,
  planning: (ctx: ExtensionContext) => boolean) {
  pi.registerTool({ name: "project_memory", label: "Project memory", parameters: memorySchema,
    description: "Persistent project memory. list returns a short index; read loads details by id. save upserts a topic (id, title, summary, content); delete removes obsolete facts. Never store secrets or transient task progress.",
    promptSnippet: "Read and maintain useful project memories across sessions",
    async execute(_id, params, signal, _onUpdate, ctx) {
      if (signal?.aborted) throw new Error("Cancelled.");
      const memory = store(ctx);
      if (!memory.enabled) throw new Error("Project memory is disabled. The user can enable it with /memory on.");
      const args = params as unknown as { action: string; id: string; title: string; summary: string; content: string };
      if (args.action === "list") return result(memory.index());
      if (args.action === "read") return result(memory.read(args.id));
      if (planning(ctx)) throw new Error("Plan mode permits reading memory only.");
      if (args.action === "save") return result(memory.save(args));
      if (args.action === "delete") { memory.delete(args.id); return result(`Deleted ${args.id}.`); }
      throw new Error("Unknown memory action.");
    },
  });

  const memoryEdit = async (ctx: ExtensionCommandContext, memory: MemoryStore, id?: string) => {
    const existing = id ? memory.read(id) : undefined;
    if (!id) id = await ctx.ui.input("Memory topic id", "for example: user-preferences");
    if (!id) return;
    const text = await edit(pi, ctx, `Memory · ${id}`, `Title: ${existing?.title ?? ""}\nSummary: ${existing?.summary ?? ""}\n\n${existing?.content ?? ""}`);
    if (text === undefined) return;
    const lines = text.split(/\r?\n/);
    if (!lines[0]?.startsWith("Title:") || !lines[1]?.startsWith("Summary:")) throw new Error("Keep the Title: and Summary: lines.");
    memory.save({ id, title: lines[0].slice(6).trim(), summary: lines[1].slice(8).trim(), content: lines.slice(2).join("\n").trim() }, { createOnly: !existing });
  };
  pi.registerCommand("memory", { description: "Inspect and manage automatic project memory",
    handler: async (args, ctx) => {
      try {
        const memory = store(ctx);
        const [action, id] = args.trim().split(/\s+/);
        if (action === "on" || action === "off") { memory.enabled = action === "on"; notify(ctx, `Automatic memory ${action}.`); return; }
        if (action === "read" && id) { notify(ctx, memory.read(id).content); return; }
        if (action === "delete" && id) { memory.delete(id); notify(ctx, `Deleted ${id}.`); return; }
        if (action === "edit" || action === "add") { if (!ctx.hasUI) throw new Error("Memory editing requires an interactive UI."); await memoryEdit(ctx, memory, action === "edit" ? id : undefined); return; }
        if (action && action !== "list") throw new Error("Use /memory [list|read id|edit id|delete id|add|on|off].");
        if (ctx.mode !== "tui") { notify(ctx, `${memory.enabled ? "Auto memory: on" : "Auto memory: off"}\n${memory.index()}\n${memory.files.path("memory/MEMORY.md")}`); return; }
        let page = 0;
        for (;;) {
          const notes = memory.list(), enabled = memory.enabled;
          const overview = [
            `Automatic memory: ${enabled ? "on" : "off"}`, "", ...memory.index().split("\n"), "",
            enabled ? "Short summaries load automatically. Full notes are read on demand."
              : "Notes are saved. Automatic summaries and agent access are off.",
            "", memory.files.path("memory/MEMORY.md"),
          ];
          const pages: WorkspacePage[] = [{ label: "Overview", lines: () => overview },
            ...notes.map(n => ({ label: n.id, lines: () => [n.title, n.summary, "", ...n.content.split("\n")] }))];
          const selected = await screen(pi, ctx, "Memory", pages, "tab topics · e edit · n new · d delete · t auto on/off · esc close",
            { e: "edit", n: "new", d: "delete", t: "toggle" }, page);
          if (!selected) break;
          page = selected.page;
          const note = notes[selected.page - 1];
          if (selected.action === "toggle") memory.enabled = !memory.enabled;
          if (selected.action === "new") await memoryEdit(ctx, memory);
          if (selected.action === "edit" && note) await memoryEdit(ctx, memory, note.id);
          if (selected.action === "delete" && note && await ctx.ui.confirm("Delete memory?", note.title)) memory.delete(note.id);
        }
      } catch (error) { notify(ctx, String(error instanceof Error ? error.message : error), true); }
    },
  });
}
