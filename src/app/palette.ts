import { list as actions } from "./actions";
import { rank, type Entry } from "./search";
import { pins, recents, setTheme, clearAll } from "./store";
import { $, announce, h } from "./ui";

interface IndexTool { id: string; name: string; group: string; blurb: string; aliases: string[]; kind: string }

const dialog = $<HTMLDialogElement>("palette")!;
let index: IndexTool[] | null = null;
let failed = false;
let results: Entry[] = [];
let active = 0;
let pick: ((id: string) => void) | null = null;

const input = h("input", {
  // "text", not "search": in a search field the first Esc only empties it, and here Esc should close.
  type: "text", id: "pal-input", role: "combobox", "aria-expanded": "true", "aria-controls": "pal-list", "aria-autocomplete": "list",
  "aria-label": "Search tools and actions", placeholder: "Search tools and actions", autocomplete: "off", spellcheck: "false",
});
const listbox = h("ul", { id: "pal-list", role: "listbox", "aria-label": "Results" });
const foot = h("p", { class: "pal-foot" }, "↑↓ to move, Enter to open, Esc to close");
const count = h("p", { class: "sr-only", role: "status" });
const closeBtn = h("button", { class: "btn quiet pal-close", type: "button", onclick: () => dialog.close() }, "Close");
dialog.append(h("div", { class: "pal-search" }, input, closeBtn), listbox, foot, count);

const builtins = (): (Entry & { run(): void })[] => [
  { id: "theme-light", label: "Theme: light", aliases: ["light mode"], kind: "action", run: () => { setTheme("light"); announce("Light theme on."); } },
  { id: "theme-dark", label: "Theme: dark", aliases: ["dark mode"], kind: "action", run: () => { setTheme("dark"); announce("Dark theme on."); } },
  { id: "theme-system", label: "Theme: follow the system", aliases: ["auto theme"], kind: "action", run: () => { setTheme("system"); announce("Theme follows the system."); } },
  {
    id: "offline", label: "Download everything for offline use", aliases: ["offline", "pwa", "cache"], kind: "action",
    run: () => void downloadAll(),
  },
  {
    id: "clear-all", label: "Clear everything Collet stored in this browser", aliases: ["forget", "reset", "privacy"], kind: "action",
    run: () => {
      if (!confirm("Clear everything Collet stored in this browser? This removes saved inputs, options, pins, recent tools and your theme. It cannot be undone.")) return;
      clearAll();
      announce("Cleared. Collet has nothing stored in this browser now.");
    },
  },
];

let loading: Promise<void> | null = null;
const load = () =>
  (loading ??= (async () => {
    try {
      const r = await fetch("/tools.json");
      if (!r.ok) throw new Error(String(r.status));
      index = (await r.json()) as IndexTool[];
    } catch {
      failed = true;
    }
  })());

function entries(): (Entry & { run?: () => void })[] {
  if (pick) return (index ?? []).filter((t) => t.kind === "op").map((t) => ({ id: t.id, label: t.name, hint: t.blurb, aliases: t.aliases, kind: "tool" as const }));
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
  count.textContent = !q.trim() ? "" : results.length ? `${results.length} result${results.length > 1 ? "s" : ""}` : "No matches";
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
  const p = pick;
  dialog.close();
  if (p) p(e.id);
  else if (e.run) void e.run();
  else location.href = `/${e.id}`;
}

input.addEventListener("input", () => {
  active = 0;
  render();
});
input.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") setActive((active + 1) % Math.max(1, results.length));
  else if (e.key === "ArrowUp") setActive((active - 1 + results.length) % Math.max(1, results.length));
  else if (e.key === "Enter" && !e.isComposing) {
    // Someone who types fast can press Enter before the tool list arrives.
    if (index || failed) choose(active);
    else void load().then(() => (render(), choose(active)));
  }
  else return;
  e.preventDefault();
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});

let opener: Element | null = null;
dialog.addEventListener("close", () => (opener as HTMLElement | null)?.focus?.());

dialog.addEventListener("close", () => (pick = null));

/** Opens the palette. With `onPick`, it lists tools only and hands the chosen id back. */
export async function open(query = "", onPick?: (id: string) => void) {
  pick = onPick ?? null;
  input.placeholder = pick ? "Send the output to…" : "Search tools and actions";
  if (dialog.open) return input.select();
  // Safari does not focus a button on click, so fall back to the button that opens the palette.
  opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.getElementById("open-palette");
  input.value = query;
  active = 0;
  render();
  dialog.showModal();
  input.focus();
  await load();
  render();
}

async function downloadAll() {
  try {
    const files = (await (await fetch("/offline-files.json")).json()) as string[];
    const pages = await caches.keys().then((k) => k.find((x) => x.startsWith("collet-pages-")));
    const assets = await caches.open("collet-assets");
    const pc = pages ? await caches.open(pages) : null;
    let done = 0;
    for (const f of files) {
      const r = await fetch(f);
      if (r.ok) await (f.startsWith("/_astro/") ? assets : pc ?? assets).put(f, r);
      if (++done % 20 === 0) announce(`Saved ${done} of ${files.length} files…`);
    }
    announce(`Saved ${files.length} files. Every tool now works offline in this browser.`);
  } catch {
    announce("The download stopped. Check your connection and try again.");
  }
}
