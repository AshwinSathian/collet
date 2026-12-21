import { TOOLS } from "../data/tools";

/** Op tools with their modes and options, for the pipeline builder. */
export function GET() {
  const body = TOOLS.filter((t) => t.kind === "op").map((t) => ({
    id: t.id,
    name: t.name,
    modes: t.modes.filter((m) => !m.noInput),
    options: t.options,
    secondInput: t.secondInput ? { id: t.secondInput.id, label: t.secondInput.label, secret: !!t.secondInput.secret } : undefined,
  })).filter((t) => t.modes.length);
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}
