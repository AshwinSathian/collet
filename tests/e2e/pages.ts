import { readdirSync } from "node:fs";
import { join } from "node:path";
import { TOOLS } from "./registry";

const docs = readdirSync(join(import.meta.dirname, "../../src/docs")).filter((f) => f.endsWith(".md")).map((f) => `/docs/${f.replace(/\.md$/, "")}`);
export const PAGES = ["/", "/pipe", ...TOOLS.map((t) => `/${t.id}`), ...docs];
