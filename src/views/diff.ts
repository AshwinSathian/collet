import type { BenchApi } from "../app/workbench";
import { renderStatus } from "../app/workbench";
import { announce, button, copyText, debounce, download, h, sampleBtn, textPane } from "../app/kit";
import type { Block, PatchView, Seg, TextDiffView } from "../ops/diff";
import css from "../styles/views/diff.css?url";

const RIGHT_SAMPLE = `server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;
    root /var/www/site;

    location / {
        try_files $uri $uri/ =404;
    }
}`;

const CONTEXT = 3;
const MAX_ROWS = 4000;
const looksLikePatch = (t: string) => /^(diff --git |--- .*\n\+\+\+ )/.test(t.trimStart()) && /^@@ /m.test(t);

export default function mount({ tool, runner, view, readOpts, onOptions }: BenchApi) {
  // Loaded here rather than imported, so this view's styles reach only this page.
  const sheet = h("link", { rel: "stylesheet", href: css });
  view.style.visibility = "hidden";
  const reveal = () => view.style.removeProperty("visibility");
  sheet.addEventListener("load", reveal);
  sheet.addEventListener("error", reveal);
  document.head.append(sheet);
  const names = { a: "left", b: "right" };
  const openBtn = (side: "a" | "b") => {
    const input = h("input", { type: "file", hidden: true });
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      input.value = "";
      if (!f) return;
      if (f.size > 20_000_000) return announce(`${f.name} is ${(f.size / 1e6).toFixed(0)} MB; the text diff takes files up to 20 MB.`);
      names[side] = f.name;
      (side === "a" ? left : right).area.value = await f.text();
      void run();
    });
    return [button("Open file", () => input.click(), "btn quiet"), input];
  };
  const left = textPane({ label: "Original", placeholder: "Paste the original text, or a unified diff to view it.", onInput: () => ((names.a = "left"), schedule()), actions: [sampleBtn(() => fill(tool.sample, RIGHT_SAMPLE)), ...openBtn("a")] });
  const right = textPane({ label: "Changed", placeholder: "Paste the changed text.", onInput: () => ((names.b = "right"), schedule()), actions: [...openBtn("b"), button("Swap", () => fill(right.area.value, left.area.value), "btn quiet")] });
  const body = h("div", { class: "df-body" });
  const status = h("div", { class: "status", role: "status" });
  const copy = button("Copy patch", () => (patch ? void copyText(patch, copy, announce) : announce("Nothing to copy yet.")));
  const save = button("Save patch", () => (patch ? download(patch, "changes.patch") : announce("Nothing to save yet.")), "btn quiet");
  const heading = h("h2", { id: "df-result" }, "Differences");
  const nav = [button("Previous change", () => jump(-1), "btn quiet"), button("Next change", () => jump(1), "btn quiet")];
  view.append(
    h("div", { class: "kit-cols df-inputs" }, left.el, right.el),
    h("section", { class: "pane df-result", "aria-labelledby": "df-result" }, h("div", { class: "pane-head" }, heading, ...nav, copy, save), h("div", { class: "pane-body kit-scroll", tabindex: "-1" }, body), status),
  );

  let result: TextDiffView | PatchView | null = null;
  let patch = "";
  let busy = 0;
  let at = -1;
  const unfolded = new Set<string>();

  function fill(a: string, b: string) {
    left.area.value = a;
    right.area.value = b;
    names.a = "left";
    names.b = "right";
    void run();
  }

  const schedule = debounce(() => void run(), 200);

  async function run() {
    const a = left.area.value;
    const b = right.area.value;
    if (!a && !b) {
      result = null;
      patch = "";
      body.replaceChildren(h("p", { class: "df-empty" }, "Paste text on both sides to compare, or press Sample."));
      status.replaceChildren();
      return;
    }
    const asPatch = !b && looksLikePatch(a);
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Comparing…")), 150);
    const started = performance.now();
    const o = readOpts();
    const r = asPatch ? await runner.run("diff.patch", a, {}, { timeout: 20_000 }) : await runner.run("diff.compare", a, { ...o, other: b, nameA: names.a, nameB: names.b }, { timeout: 20_000 });
    clearTimeout(busy);
    if (r === null) return;
    if (!r.ok) {
      body.classList.toggle("stale", result !== null);
      renderStatus(status, r);
      return;
    }
    body.classList.remove("stale");
    unfolded.clear();
    result = r.view as TextDiffView | PatchView;
    patch = result.kind === "diff" ? result.patch : a;
    render();
    renderStatus(status, r, performance.now() - started);
  }

  function render() {
    if (!result) return;
    at = -1;
    const unified = readOpts().layout === "unified" || result.kind === "patch";
    if (result.kind === "patch") {
      heading.textContent = `Patch: ${result.files.length} file${result.files.length === 1 ? "" : "s"}`;
      body.replaceChildren(...result.files.map((f, i) => h("section", { class: "df-file" }, h("h3", {}, f.name, " ", h("span", { class: "badge good" }, `+${f.added}`), " ", h("span", { class: "badge bad" }, `−${f.removed}`)), grid(f.blocks, true, `f${i}`))));
      return;
    }
    heading.textContent = "Differences";
    if (!result.added && !result.removed) {
      body.replaceChildren(h("p", { class: "df-empty" }, "No differences."));
      return;
    }
    body.replaceChildren(grid(result.blocks, unified, "d"));
  }

  function grid(blocks: Block[], unified: boolean, id: string) {
    const rows: HTMLElement[] = [];
    let count = 0;
    const segs = (s: Seg[], cls: string) => h("td", { class: `df-code ${cls}` }, ...s.map(([t, c]) => (c && s.length > 1 ? h("mark", {}, t) : t)));
    const num = (n: number | "") => h("td", { class: "df-num", "aria-hidden": "true" }, n === "" ? "" : String(n));
    const same = (aN: number, bN: number, a: string, b: string) =>
      unified ? h("tr", {}, num(aN), num(bN), h("td", { class: "df-sign" }, " "), h("td", { class: "df-code" }, b)) : h("tr", {}, num(aN), h("td", { class: "df-code" }, a), num(bN), h("td", { class: "df-code" }, b));
    blocks.forEach((bk, bi) => {
      if (count > MAX_ROWS) return;
      if (bk.kind === "gap") {
        rows.push(h("tr", { class: "df-fold" }, h("td", { colspan: "4" }, "⋯")));
        return;
      }
      if (bk.kind === "same") {
        const n = bk.a.length;
        const key = `${id}-${bi}`;
        const first = bi === 0;
        const lastBlock = bi === blocks.length - 1;
        const keepHead = first ? 0 : CONTEXT;
        const keepTail = lastBlock ? 0 : CONTEXT;
        const fold = !unfolded.has(key) && n > keepHead + keepTail + 2;
        for (let i = 0; i < n; i++) {
          if (fold && i === keepHead) {
            const hidden = n - keepHead - keepTail;
            rows.push(h("tr", { class: "df-fold" }, h("td", { colspan: "4" }, button(`Show ${hidden} unchanged line${hidden === 1 ? "" : "s"}`, () => { unfolded.add(key); render(); }, "btn quiet"))));
            i = n - keepTail - 1;
            continue;
          }
          rows.push(same(bk.aStart + i, bk.bStart + i, bk.a[i], bk.b[i]));
          count++;
        }
        return;
      }
      const rowsBefore = rows.length;
      if (unified) {
        let a = bk.aStart;
        let b = bk.bStart;
        for (const [d] of bk.rows) if (d) rows.push(h("tr", { class: "df-del" }, num(a++), num(""), h("td", { class: "df-sign" }, "-"), segs(d, "")));
        for (const [, ad] of bk.rows) if (ad) rows.push(h("tr", { class: "df-add" }, num(""), num(b++), h("td", { class: "df-sign" }, "+"), segs(ad, "")));
      } else {
        let a = bk.aStart;
        let b = bk.bStart;
        for (const [d, ad] of bk.rows) {
          rows.push(h("tr", { class: "df-chg" }, num(d ? a++ : ""), d ? segs(d, "df-l") : h("td", { class: "df-code df-blank" }), num(ad ? b++ : ""), ad ? segs(ad, "df-r") : h("td", { class: "df-code df-blank" })));
        }
      }
      rows[rowsBefore]?.setAttribute("data-change", "");
      count += rows.length - rowsBefore;
    });
    const cols = unified ? ["Old line", "New line", "", "Text"] : ["Line", "Original", "Line", "Changed"];
    return h("div", { class: "df-scroll" },
      h("table", { class: `df-table ${unified ? "df-unified" : "df-split"}` },
        h("caption", { class: "sr-only" }, unified ? "Unified diff: removed lines marked minus, added lines plus" : "Side-by-side diff"),
        unified
          ? h("colgroup", {}, h("col", { class: "df-c-num" }), h("col", { class: "df-c-num" }), h("col", { class: "df-c-sign" }), h("col", {}))
          : h("colgroup", {}, h("col", { class: "df-c-num" }), h("col", {}), h("col", { class: "df-c-num" }), h("col", {})),
        h("thead", { class: "sr-only" }, h("tr", {}, ...cols.map((c) => h("th", { scope: "col" }, c)))),
        h("tbody", {}, ...rows),
      ),
      count > MAX_ROWS ? h("p", { class: "df-empty" }, `Showing the first ${MAX_ROWS.toLocaleString()} rows. Save the patch for the full diff.`) : "",
    );
  }

  function jump(dir: number) {
    const marks = [...body.querySelectorAll<HTMLElement>("[data-change]")];
    if (!marks.length) return announce("No changes to move between.");
    at = (at + dir + marks.length) % marks.length;
    for (const m of marks) m.removeAttribute("aria-current");
    const m = marks[at];
    m.setAttribute("aria-current", "true");
    m.scrollIntoView({ block: "center" });
    announce(`Change ${at + 1} of ${marks.length}`);
  }

  onOptions(() => {
    const o = readOpts();
    // Layout is display only; the other options need a new comparison.
    if (result && result.kind === "diff" && lastKey === `${o.level}|${o.ws}|${o.case}`) render();
    else void run();
    lastKey = `${o.level}|${o.ws}|${o.case}`;
  });
  let lastKey = (() => {
    const o = readOpts();
    return `${o.level}|${o.ws}|${o.case}`;
  })();
  addEventListener("collet:set-input", ((e: CustomEvent<{ text?: string }>) => {
    left.area.value = e.detail.text ?? "";
    right.area.value = "";
    void run();
  }) as EventListener);
  void run();
}
