import { execFileSync } from "node:child_process";
import { TOOLS } from "../data/tools";
import { SITE } from "../data/site";

const lastmod = (...files: string[]) => {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%cI", "--", ...files], { encoding: "utf8" }).trim();
    return out ? out.slice(0, 10) : new Date().toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

export function GET() {
  const docs = Object.keys(import.meta.glob("../docs/*.md")).map((k) => k.split("/").pop()!.replace(/\.md$/, ""));
  const urls = [
    { loc: `${SITE.url}/`, mod: lastmod("src/pages/index.astro", "src/tools") },
    { loc: `${SITE.url}/pipe`, mod: lastmod("src/pages/pipe.astro", "src/app/pipe.ts") },
    ...TOOLS.map((t) => ({ loc: `${SITE.url}/${t.id}`, mod: lastmod(`src/tools/${t.id}.ts`, `src/ops/${t.id}.ts`, `src/views/${t.id}.ts`) })),
    ...docs.map((d) => ({ loc: `${SITE.url}/docs/${d}`, mod: lastmod(`src/docs/${d}.md`) })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.mod}</lastmod></url>`).join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "Content-Type": "application/xml" } });
}
