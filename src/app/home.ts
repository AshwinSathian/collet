import { detect, type Found } from "../detect/index";
import { Runner } from "../engine/client";
import { paint } from "./highlight";
import * as carry from "./carry";
import { pins, recents } from "./store";
import { $, activated, h, isMac } from "./ui";

interface IndexTool { id: string; name: string; kind: string; chain: { id: string; label: string; op: string }[] }

const field = $<HTMLTextAreaElement>("paste")!;
const out = $("detected")!;
const preview = $<HTMLPreElement>("preview")!;
const runner = new Runner();
let tools: IndexTool[] = [];
let timer = 0;
let token = 0;

const index = fetch("/tools.json").then((r) => r.json() as Promise<IndexTool[]>).then((t) => (tools = t)).catch(() => []);
const name = (id: string) => tools.find((t) => t.id === id)?.name ?? id;

function open(m: Found) {
  void carry.openIn(m.tool, field.value);
}

async function update() {
  const my = ++token;
  const text = field.value;
  preview.hidden = true;
  if (!text.trim()) return out.replaceChildren();
  await index;
  const d = detect(text);
  if (my !== token) return;
  const nodes: Node[] = [];
  if (d.secrets.length) {
    nodes.push(h("p", { class: "warn" }, `This contains what looks like ${d.secrets.length > 1 ? "credentials" : "a credential"} (${[...new Set(d.secrets.map((s) => s.label))].join(", ")}). It stays in this tab, but think twice before sharing anything made from it.`));
  }
  const [top, ...rest] = d.matches;
  if (!top) {
    nodes.push(h("p", { class: "muted" }, "Collet does not recognise this. Search for a tool with ", h("kbd", {}, isMac() ? "⌘" : "Ctrl"), " ", h("kbd", {}, "K"), ", or pick one below."));
    return out.replaceChildren(...nodes);
  }
  const go = h("button", { class: "btn primary", type: "button", onclick: () => open(top) }, `Open in ${name(top.tool)}`);
  nodes.push(h("p", { class: "found" }, h("span", {}, top.certain ? "This is " : "This might be ", h("strong", {}, top.summary)), go));
  if (rest.length) nodes.push(h("p", { class: "also" }, "It could also be: ", ...rest.slice(0, 4).flatMap((m, i) => [i ? ", " : "", h("a", { href: `/${m.tool}`, onclick: (e: Event) => { e.preventDefault(); open(m); } }, `${m.summary} (${name(m.tool)})`)])));
  out.replaceChildren(...nodes);
  const t = tools.find((x) => x.id === top.tool);
  if (!top.certain || d.secrets.length && top.tool !== "secrets" || !t || t.kind !== "op") return;
  const mode = t.chain.find((c) => c.id === top.mode) ?? t.chain[0];
  if (!mode) return;
  const r = await runner.run(mode.op, text, {}, { timeout: 3000 });
  if (my !== token || !r || !r.ok || typeof r.out !== "string") return;
  preview.hidden = false;
  paint(preview, r.out.slice(0, 20_000), r.lang);
}

field.addEventListener("input", () => {
  clearTimeout(timer);
  timer = window.setTimeout(update, 120);
});
field.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    const m = detect(field.value).matches[0];
    if (m) open(m);
  }
});

activated().then(async () => {
  await index;
  const ids = [...new Set([...pins(), ...recents()])].filter((id) => tools.some((t) => t.id === id)).slice(0, 10);
  if (ids.length) {
    $("mine")!.hidden = false;
    $("mine-list")!.replaceChildren(...ids.map((id) => h("li", {}, h("a", { href: `/${id}` }, (pins().includes(id) ? "★ " : "") + name(id)))));
  }
  const q = new URLSearchParams(location.search).get("paste");
  if (q) field.value = q;
  if (field.value) void update();
});
