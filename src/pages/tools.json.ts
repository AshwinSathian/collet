import { TOOLS } from "../data/tools";
import { GROUPS } from "../core/tool";

export function GET() {
  const body = TOOLS.map((t) => ({
    id: t.id,
    name: t.name,
    group: GROUPS.find((g) => g.id === t.group)!.name,
    blurb: t.blurb,
    aliases: t.aliases,
    kind: t.kind,
    chain: t.modes.filter((m) => !m.noInput).map((m) => ({ id: m.id, label: m.label, op: m.op })),
  }));
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}
