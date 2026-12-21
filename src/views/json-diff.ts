import type { BenchApi } from "../app/workbench";
import { renderStatus } from "../app/workbench";
import { announce, button, copyText, debounce, download, h, paint, sampleBtn, textPane } from "../app/kit";
import type { Change, DiffView } from "../ops/json-diff";
import css from "../styles/views/json-diff.css?url";

const RIGHT_SAMPLE = `{
  "name": "billing",
  "id": 9007199254740993,
  "replicas": 3,
  "tags": ["prod"],
  "limits": { "memory": "2Gi", "cpu": "500m" },
  "owner": "payments"
}`;

/** Selects one line of a textarea and focuses it. */
function selectLine(area: HTMLTextAreaElement, line: number) {
  const lines = area.value.split("\n");
  let at = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) at += lines[i].length + 1;
  area.focus();
  area.setSelectionRange(at, at + (lines[line - 1]?.length ?? 0));
}

export default function mount({ tool, runner, view, readOpts, onOptions }: BenchApi) {
  // Loaded here rather than imported, so this view's styles reach only this page.
  const sheet = h("link", { rel: "stylesheet", href: css });
  view.style.visibility = "hidden";
  const reveal = () => view.style.removeProperty("visibility");
  sheet.addEventListener("load", reveal);
  sheet.addEventListener("error", reveal);
  document.head.append(sheet);
  const left = textPane({ label: "Left (old)", placeholder: "Paste the old JSON here.", rows: 10, onInput: () => schedule(), actions: [sampleBtn(() => fill(tool.sample, RIGHT_SAMPLE))] });
  const right = textPane({ label: "Right (new)", placeholder: "Paste the new JSON here.", rows: 10, onInput: () => schedule(), actions: [button("Swap", () => fill(right.area.value, left.area.value), "btn quiet")] });
  const body = h("div", { class: "jd-body", tabindex: "-1" });
  const status = h("div", { class: "status", role: "status" });
  const copy = button("Copy patch", () => (last ? void copyText(last.patch, copy, announce) : announce("Nothing to copy yet.")));
  const save = button("Save patch", () => (last ? download(last.patch, "changes.patch.json") : announce("Nothing to save yet.")), "btn quiet");
  const heading = h("h2", { id: "jd-result" }, "Differences");
  view.append(
    h("div", { class: "kit-cols jd-inputs" }, left.el, right.el),
    h("section", { class: "pane jd-result", "aria-labelledby": "jd-result" }, h("div", { class: "pane-head" }, heading, copy, save), h("div", { class: "pane-body kit-scroll" }, body), status),
  );

  let last: DiffView | null = null;
  let busy = 0;

  function fill(a: string, b: string) {
    left.area.value = a;
    right.area.value = b;
    void run();
  }

  const schedule = debounce(() => void run(), 200);

  function empty() {
    last = null;
    body.replaceChildren(h("p", { class: "jd-empty" }, "Paste JSON on both sides to see what changed, or press Sample."));
    status.replaceChildren();
  }

  async function run() {
    const a = left.area.value;
    const b = right.area.value;
    if (!a.trim() && !b.trim()) return empty();
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Comparing…")), 150);
    const started = performance.now();
    const r = await runner.run("json-diff.diff", a, { other: b }, { timeout: 30_000 });
    clearTimeout(busy);
    if (r === null) return;
    if (!r.ok) {
      body.classList.toggle("stale", last !== null);
      if (!last) body.replaceChildren(h("p", { class: "jd-empty" }, "No result yet: fix the input first."));
      renderStatus(status, r);
      return;
    }
    body.classList.remove("stale");
    last = r.view as DiffView;
    show();
    renderStatus(status, r, performance.now() - started);
  }

  function show() {
    if (!last) return;
    const patch = readOpts().show === "patch";
    heading.textContent = patch ? "JSON Patch (RFC 6902)" : "Differences";
    if (!last.changes.length) {
      body.replaceChildren(h("p", { class: "jd-empty" }, "No differences: the two documents hold the same data."));
      return;
    }
    if (patch) {
      const pre = h("pre", { class: "out nowrap", tabindex: "0", "aria-label": "JSON Patch" });
      paint(pre, last.patch, "json");
      body.replaceChildren(pre);
      return;
    }
    body.replaceChildren(
      h("table", { class: "kit-table jd-table" },
        h("caption", { class: "sr-only" }, "Changes from left to right"),
        h("thead", {}, h("tr", {}, ...["Change", "Path", "Left", "Right"].map((c) => h("th", { scope: "col" }, c)))),
        h("tbody", {}, ...last.changes.slice(0, 5000).map(row)),
      ),
      last.changes.length > 5000 ? h("p", { class: "jd-empty" }, `Showing the first 5,000 of ${last.changes.length.toLocaleString()} changes. The patch has all of them.`) : "",
    );
  }

  const LABEL = { add: "Added", remove: "Removed", replace: "Changed" } as const;
  function row(c: Change) {
    const cell = (v: string | undefined, line: number | undefined, area: HTMLTextAreaElement, side: string) =>
      h("td", { class: "data" },
        v === undefined ? h("span", { class: "jd-none" }, "—") : h("code", { class: `jd-val jd-${side}` }, v.length > 200 ? `${v.slice(0, 200)}…` : v),
        line ? h("button", { class: "btn quiet jd-line", type: "button", "aria-label": `Show line ${line} on the ${side}`, onclick: () => selectLine(area, line) }, `line ${line}`) : "",
      );
    return h("tr", { "data-op": c.op },
      h("td", {}, h("span", { class: `badge ${c.op === "add" ? "good" : c.op === "remove" ? "bad" : "warn"}` }, LABEL[c.op])),
      h("td", { class: "data" }, c.path),
      cell(c.from, c.lineA, left.area, "left"),
      cell(c.to, c.lineB, right.area, "right"),
    );
  }

  onOptions(show);
  addEventListener("collet:set-input", ((e: CustomEvent<{ text?: string }>) => {
    left.area.value = e.detail.text ?? "";
    void run();
  }) as EventListener);
  empty();
}
