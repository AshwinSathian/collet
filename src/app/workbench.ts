import type { ClientTool } from "../data/tools";
import type { Data, Opts, Result } from "../core/types";
import { bytesLabel } from "../core/types";
import { applies } from "../core/tool";
import { Runner } from "../engine/client";
import { paint } from "./highlight";
import { $, activated, announce, copyText, download, h } from "./ui";
import * as store from "./store";
import { SITE } from "../data/site";

const LIVE_LIMIT = 2_000_000;
const DEBOUNCE_FROM = 100_000;
const BUSY_AFTER = 150;
const OUT_PREVIEW = 2_000_000;

const bench = $("bench")!;
export const tool = JSON.parse(bench.dataset.tool!) as ClientTool;
export const runner = new Runner();
const form = $<HTMLFormElement>("opts")!;

/** Current option values, with the mode and the second input. */
export function readOpts(): Opts {
  const o: Opts = {};
  for (const c of tool.options) {
    const el = form.elements.namedItem(c.id) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    if (c.type === "toggle") o[c.id] = (el as HTMLInputElement).checked;
    else if (c.type === "number") o[c.id] = Number(el.value);
    else o[c.id] = el.value;
  }
  const mode = (form.elements.namedItem("mode") as RadioNodeList | null)?.value || tool.modes[0]?.id;
  if (mode) o.mode = mode;
  const second = $<HTMLTextAreaElement>("second");
  if (second && tool.secondInput) o[tool.secondInput.id] = second.value;
  return o;
}

export function setOpts(values: Record<string, unknown>) {
  for (const [k, v] of Object.entries(values)) {
    if (k === "mode") {
      const r = form.querySelector<HTMLInputElement>(`input[name="mode"][value="${CSS.escape(String(v))}"]`);
      if (r) r.checked = true;
      continue;
    }
    const el = form.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = v === true;
    else el.value = String(v);
  }
  syncWhen();
}

export function syncWhen() {
  const values = readOpts();
  for (const el of document.querySelectorAll<HTMLElement>("[data-when]")) el.hidden = !applies({ when: JSON.parse(el.dataset.when!) }, values);
}

form.addEventListener("submit", (e) => e.preventDefault());

if (tool.kind === "bench") {
  const views = import.meta.glob<{ default: (api: BenchApi) => void }>("../views/*.ts");
  const viewCss = import.meta.glob<string>("../styles/views/*.css", { query: "?url", import: "default", eager: true });
  const view = $("view")!;
  const load = views[`../views/${tool.id}.ts`];
  activated().then(async () => {
    store.touchRecent(tool.id);
    restoreOptions();
    try {
      // A view's stylesheet is linked only on its own page; importing it from the view would link every view's CSS on every tool page.
      const css = viewCss[`../styles/views/${tool.id}.css`];
      const sheet = css ? new Promise((done) => document.head.append(h("link", { rel: "stylesheet", href: css, onload: done, onerror: done }))) : null;
      const [mod] = await Promise.all([load!(), sheet]);
      view.replaceChildren();
      view.removeAttribute("aria-busy");
      mod.default({ tool, runner, view, readOpts, onOptions: (fn) => form.addEventListener("input", () => { syncWhen(); saveOptions(); fn(); }) });
      await fillCarried(view);
      document.documentElement.dataset.ready = "";
    } catch {
      view.replaceChildren(h("p", { class: "ref", role: "alert" }, "This tool's code failed to load. Check your connection and ", h("button", { class: "btn", type: "button", onclick: () => location.reload() }, "Reload"), "."));
    }
  });
} else {
  void import("./opbench").then(
    (m) => m.start(),
    () => $("in-status")?.replaceChildren(h("span", { role: "alert" }, "This tool's code failed to load. Check your connection and reload the page.")),
  );
}

/**
 * Puts a value carried from another page (the home page's detection, Then…) into the view's first text
 * field, or its first file input for a file, and fires the event the view listens for.
 */
async function fillCarried(view: HTMLElement) {
  const { take } = await import("./carry");
  const value = await take(tool.id).catch(() => null);
  if (value === null) return;
  if (typeof value === "string") {
    const area = view.querySelector<HTMLTextAreaElement>("textarea");
    if (!area) return;
    area.value = value;
    area.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    const input = view.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) return;
    const dt = new DataTransfer();
    dt.items.add(value);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

export interface BenchApi {
  tool: ClientTool;
  runner: Runner;
  view: HTMLElement;
  readOpts(): Opts;
  onOptions(fn: () => void): void;
}

export function restoreOptions() {
  setOpts(store.loadOptions(tool.id, tool.options));
}
export function saveOptions() {
  store.saveOptions(tool.id, tool.options, readOpts());
}

// ---- shared status rendering, used by the op bench and by bench views ----

export function renderStatus(el: HTMLElement, r: Result, ms?: number, extra: Node[] = []) {
  el.replaceChildren();
  if (r.ok) {
    for (const [k, v] of r.stats ?? []) el.append(h("span", {}, `${k}: ${v}`));
    if (ms !== undefined) el.append(h("span", {}, `Done in ${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`));
    for (const n of r.warnings ?? []) el.append(h("span", { class: "note warn" }, n));
    for (const n of r.notes ?? []) el.append(h("span", { class: "note" }, n));
  } else if (r.error.bug) {
    el.append(h("span", { class: "bug" }, "This is a bug in Collet. ", h("a", { href: `${SITE.issues}?title=${encodeURIComponent(`Bug in ${tool.name}`)}` }, "Report it"), ` (${r.error.message})`));
  } else {
    const pos = r.error.line ? `Line ${r.error.line}, column ${r.error.column ?? 1}: ` : "";
    el.append(h("span", { class: "err" }, pos + r.error.message));
    if (r.error.hint && !["retry", "timeout"].includes(r.error.hint)) el.append(h("span", {}, r.error.hint));
  }
  el.append(...extra);
}

export { bytesLabel, paint, announce, copyText, download, store, LIVE_LIMIT, DEBOUNCE_FROM, BUSY_AFTER, OUT_PREVIEW };
export type { Data };
