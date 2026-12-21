import { list as actions } from "./actions";
import { rank, type Entry } from "./search";
import { pins, recents, setTheme, clearAll } from "./store";
import { $, announce, h } from "./ui";

interface IndexTool { id: string; name: string; group: string; blurb: string; aliases: string[] }

const dialog = $<HTMLDialogElement>("palette")!;
let index: IndexTool[] | null = null;
let failed = false;
let results: Entry[] = [];
let active = 0;

const input = h("input", {
  type: "search", id: "pal-input", role: "combobox", "aria-expanded": "true", "aria-controls": "pal-list", "aria-autocomplete": "list",
  "aria-label": "Search tools and actions", placeholder: "Search tools and actions", autocomplete: "off", spellcheck: "false",
});
const listbox = h("ul", { id: "pal-list", role: "listbox", "aria-label": "Results" });
const foot = h("p", { class: "pal-foot" }, "↑↓ to move, Enter to open, Esc to close");
dialog.append(h("div", { class: "pal-search" }, input), listbox, foot);

const builtins = (): (Entry & { run(): void })[] => [
  { id: "theme-light", label: "Theme: light", aliases: ["light mode"], kind: "action", run: () => { setTheme("light"); announce("Light theme on."); } },
  { id: "theme-dark", label: "Theme: dark", aliases: ["dark mode"], kind: "action", run: () => { setTheme("dark"); announce("Dark theme on."); } },
  { id: "theme-system", label: "Theme: follow the system", aliases: ["auto theme"], kind: "action", run: () => { setTheme("system"); announce("Theme follows the system."); } },
  {
    id: "clear-all", label: "Clear everything Collet stored in this browser", aliases: ["forget", "reset", "privacy"], kind: "action",
    run: () => { clearAll(); announce("Cleared. Collet has nothing stored in this browser now."); },
  },
];

async function load() {
  if (index || failed) return;
  try {
    const r = await fetch("/tools.json");
    if (!r.ok) throw new Error(String(r.status));
    index = (await r.json()) as IndexTool[];
  } catch {
    failed = true;
  }
}

function entries(): (Entry & { run?: () => void })[] {
  const page = actions().map((a) => ({ id: `a:${a.id}`, label: a.label, hint: a.hint, aliases: a.aliases ?? [], kind: "action" as const, run: a.run }));
  const tools = (index ?? []).map((t) => ({ id: t.id, label: t.name, hint: t.blurb, aliases: t.aliases, kind: "tool" as const }));
  return [...page, ...tools, ...builtins()];
}

function render() {
  const q = input.value;
  const all = entries();
  if (!q.trim()) {
    const order = [...pins(), ...recents()];
    const tools = all.filter((e) => e.kind === "tool").sort((a, b) => {
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    results = [...all.filter((e) => e.kind === "action" && e.id.startsWith("a:")), ...tools];
  } else results = rank(q, all);
  active = Math.min(active, Math.max(0, results.length - 1));
  listbox.replaceChildren(
    ...results.map((e, i) =>
      h("li", { id: `pal-${i}`, role: "option", "aria-selected": String(i === active), class: e.kind, onclick: () => choose(i), onpointermove: () => setActive(i) },
        h("span", { class: "pal-label" }, e.label),
        e.hint ? h("span", { class: "pal-hint" }, e.hint) : null,
        h("span", { class: "pal-kind" }, e.kind === "action" ? "Action" : "Tool"),
      ),
    ),
  );
  if (!results.length) {
    listbox.append(
      h("li", { class: "pal-empty", role: "presentation" },
        failed ? "The tool list did not load. Check your connection, or browse the tools in the sidebar." : `Nothing matches “${q}”. Try a format name such as JSON, JWT or Base64, or paste the value on the `,
        failed ? "" : h("a", { href: "/" }, "home page"),
        failed ? "" : " and Collet will suggest a tool."),
    );
  }
  input.setAttribute("aria-activedescendant", results.length ? `pal-${active}` : "");
}

function setActive(i: number) {
  if (i === active) return;
  listbox.querySelector(`#pal-${active}`)?.setAttribute("aria-selected", "false");
  active = i;
  const el = listbox.querySelector(`#pal-${active}`);
  el?.setAttribute("aria-selected", "true");
  el?.scrollIntoView({ block: "nearest" });
  input.setAttribute("aria-activedescendant", `pal-${active}`);
}

function choose(i: number) {
  const e = results[i] as (Entry & { run?: () => void }) | undefined;
  if (!e) return;
  dialog.close();
  if (e.run) void e.run();
  else location.href = `/${e.id}`;
}

input.addEventListener("input", () => {
  active = 0;
  render();
});
input.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") setActive((active + 1) % Math.max(1, results.length));
  else if (e.key === "ArrowUp") setActive((active - 1 + results.length) % Math.max(1, results.length));
  else if (e.key === "Enter") choose(active);
  else return;
  e.preventDefault();
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});

let opener: Element | null = null;
dialog.addEventListener("close", () => (opener as HTMLElement | null)?.focus?.());

export async function open(query = "") {
  if (dialog.open) return input.select();
  opener = document.activeElement;
  input.value = query;
  active = 0;
  render();
  dialog.showModal();
  input.focus();
  await load();
  render();
}
