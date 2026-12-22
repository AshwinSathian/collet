import type { Result } from "../core/types";
import { h } from "./ui";
import { SITE } from "../data/site";

/** Status line for a result, for pages without a workbench. */
export function renderStatusLite(el: HTMLElement, r: Result, ms?: number) {
  el.replaceChildren();
  if (r.ok) {
    for (const [k, v] of r.stats ?? []) el.append(h("span", {}, `${k}: ${v}`));
    if (ms !== undefined) el.append(h("span", {}, `Done in ${Math.round(ms)} ms`));
    for (const n of r.warnings ?? []) el.append(h("span", { class: "note warn" }, n));
    for (const n of r.notes ?? []) el.append(h("span", { class: "note" }, n));
  } else if (r.error.bug) {
    el.append(h("span", { class: "bug" }, "This is a bug in Collet. ", h("a", { href: SITE.issues }, "Report it"), ` (${r.error.message})`));
  } else {
    el.append(h("span", { class: "err" }, (r.error.line ? `Line ${r.error.line}, column ${r.error.column ?? 1}: ` : "") + r.error.message));
    if (r.error.hint && !["retry", "timeout"].includes(r.error.hint)) el.append(h("span", {}, r.error.hint));
  }
}
