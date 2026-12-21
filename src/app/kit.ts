import type { Result } from "../core/types";
import { paint } from "./highlight";
import { announce, copyText, download, h } from "./ui";
import { renderStatus } from "./workbench";
import type { Lang } from "../core/types";

// Building blocks for bench views (src/views/<tool>.ts). Text only; no HTML strings.

let uid = 0;

export function textPane(o: { label: string; placeholder?: string; value?: string; rows?: number; onInput?: (v: string) => void; actions?: Node[] }) {
  const id = `kit-in-${++uid}`;
  const area = h("textarea", { id, class: "data", spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", placeholder: o.placeholder, rows: o.rows, "aria-describedby": `${id}-status` });
  area.value = o.value ?? "";
  if (o.onInput) area.addEventListener("input", () => o.onInput!(area.value));
  const status = h("div", { class: "status", role: "status", id: `${id}-status` });
  const el = h("section", { class: "pane" },
    h("div", { class: "pane-head" }, h("label", { class: "title", for: id }, o.label), ...(o.actions ?? [])),
    h("div", { class: "pane-body" }, area),
    status,
  );
  return { el, area, status };
}

export function outPane(label: string, actions: Node[] = []) {
  const id = `kit-out-${++uid}`;
  const pre = h("pre", { class: "out", tabindex: "0", "aria-labelledby": id });
  const status = h("div", { class: "status", role: "status" });
  let text = "";
  const copy = h("button", { class: "btn", type: "button", onclick: () => (text ? copyText(text, copy, announce) : announce("Nothing to copy yet.")) }, "Copy");
  const el = h("section", { class: "pane" },
    h("div", { class: "pane-head" }, h("h2", { id }, label), ...actions, copy),
    h("div", { class: "pane-body" }, pre),
    status,
  );
  return {
    el, pre, status, copy,
    /** Shows a result: text with colours, or the error in the status line with the output kept but dimmed. */
    show(r: Result, ms?: number, lang?: Lang) {
      if (r.ok) {
        text = typeof r.out === "string" ? r.out : "";
        pre.classList.remove("stale");
        paint(pre, text, lang ?? r.lang);
      } else pre.classList.toggle("stale", text !== "");
      renderStatus(status, r, ms);
    },
    clear(message = "") {
      text = "";
      pre.classList.remove("stale");
      pre.replaceChildren(h("span", { class: "empty" }, message));
      status.replaceChildren();
    },
    get text() {
      return text;
    },
  };
}

/** The Sample button. Page tests click the first `[data-sample]` in a bench view. */
export const sampleBtn = (onclick: () => void, label = "Sample") => h("button", { class: "btn quiet", type: "button", "data-sample": "", onclick }, label);

export const button = (label: string, onclick: () => void, cls = "btn") => h("button", { class: cls, type: "button", onclick }, label);

export function table(cols: string[], rows: (string | Node)[][], o: { caption?: string; mono?: number[] } = {}) {
  return h("table", { class: "kit-table" },
    o.caption ? h("caption", { class: "sr-only" }, o.caption) : null,
    h("thead", {}, h("tr", {}, ...cols.map((c) => h("th", { scope: "col" }, c)))),
    h("tbody", {}, ...rows.map((r) => h("tr", {}, ...r.map((c, i) => h("td", { class: o.mono?.includes(i) ? "data" : undefined }, c))))),
  );
}

export function dl(pairs: [string, string | Node][]) {
  const el = h("dl", { class: "kit-dl" });
  for (const [k, v] of pairs) el.append(h("dt", {}, k), h("dd", {}, v));
  return el;
}

export const section = (title: string, ...children: (Node | string | null)[]) => h("section", { class: "kit-section" }, h("h3", {}, title), ...children);

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms = 150) {
  let t = 0;
  return (...a: A) => {
    clearTimeout(t);
    t = window.setTimeout(() => fn(...a), ms);
  };
}

export { h, paint, copyText, download, announce };
