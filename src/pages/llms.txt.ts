import { TOOLS } from "../data/tools";
import { GROUPS } from "../core/tool";
import { SITE } from "../data/site";

export function GET() {
  const lines = [
    "# Collet",
    "",
    "> Developer tools that run in the browser: JSON, JWT, certificates, jq, SQLite, hashes, regex, cron, HAR and more. Input is processed in a web worker on the page and is not sent to any server.",
    "",
    `Source: ${SITE.repo}`,
    `How to verify the privacy claims: ${SITE.url}/docs/privacy`,
    "",
  ];
  for (const g of GROUPS) {
    const list = TOOLS.filter((t) => t.group === g.id);
    if (!list.length) continue;
    lines.push(`## ${g.name}`, "", ...list.map((t) => `- [${t.name}](${SITE.url}/${t.id}): ${t.blurb}`), "");
  }
  lines.push("## Other", "", `- [Pipeline](${SITE.url}/pipe): run tools one after another and share the chain as a link`, `- [About](${SITE.url}/docs/about)`, "");
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
