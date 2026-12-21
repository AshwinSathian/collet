import type { Tool } from "../core/tool";

const modules = import.meta.glob<{ default: Tool }>("../tools/*.ts", { eager: true });

export const TOOLS: Tool[] = Object.values(modules)
  .map((m) => m.default)
  .sort((a, b) => a.name.localeCompare(b.name));

export const byId = (id: string) => TOOLS.find((t) => t.id === id);

/** What the client needs for a tool page: no prose. */
export function clientTool(t: Tool) {
  const { prose, description, title, ...rest } = t;
  return rest;
}
export type ClientTool = ReturnType<typeof clientTool>;
