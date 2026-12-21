import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Tool } from "../../src/core/tool";

const dir = join(import.meta.dirname, "../../src/tools");
export const TOOLS: Tool[] = await Promise.all(
  readdirSync(dir).filter((f) => f.endsWith(".ts")).sort().map(async (f) => (await import(join(dir, f))).default as Tool),
);
