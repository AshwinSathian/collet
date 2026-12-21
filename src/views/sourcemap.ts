import type { BenchApi } from "../app/workbench";
import { bytesLabel, renderStatus, store } from "../app/workbench";
import { announce, button, copyText, debounce, h, sampleBtn, textPane } from "../app/kit";
import type { Resolved } from "../ops/sourcemap";
import "../styles/views/sourcemap.css";

// The map esbuild wrote for tests/fixtures/sourcemap/src/cart.ts (bundled, minified).
const SAMPLE_MAP = "{\"version\":3,\"sources\":[\"src/cart.ts\"],\"sourcesContent\":[\"interface Item {\\n  name: string;\\n  price: number;\\n  qty: number;\\n}\\n\\nexport function lineTotal(item: Item): number {\\n  if (item.qty < 0) throw new RangeError(`Negative quantity for ${item.name}`);\\n  return item.price * item.qty;\\n}\\n\\nexport function cartTotal(items: Item[]): number {\\n  return items.reduce((sum, item) => sum + lineTotal(item), 0);\\n}\\n\\nexport function checkout(items: Item[]) {\\n  const total = cartTotal(items);\\n  return { total, currency: \\\"EUR\\\" };\\n}\\n\\ncheckout([\\n  { name: \\\"Tea\\\", price: 4, qty: 2 },\\n  { name: \\\"Cups\\\", price: 9, qty: -1 },\\n]);\\n\"],\"mappings\":\"mBAMO,SAASA,EAAUC,EAAoB,CAC5C,GAAIA,EAAK,IAAM,EAAG,MAAM,IAAI,WAAW,yBAAyBA,EAAK,IAAI,EAAE,EAC3E,OAAOA,EAAK,MAAQA,EAAK,GAC3B,CAEO,SAASC,EAAUC,EAAuB,CAC/C,OAAOA,EAAM,OAAO,CAACC,EAAKH,IAASG,EAAMJ,EAAUC,CAAI,EAAG,CAAC,CAC7D,CAEO,SAASI,EAASF,EAAe,CAEtC,MAAO,CAAE,MADKD,EAAUC,CAAK,EACb,SAAU,KAAM,CAClC,CAEAE,EAAS,CACP,CAAE,KAAM,MAAO,MAAO,EAAG,IAAK,CAAE,EAChC,CAAE,KAAM,OAAQ,MAAO,EAAG,IAAK,EAAG,CACpC,CAAC\",\"names\":[\"lineTotal\",\"item\",\"cartTotal\",\"items\",\"sum\",\"checkout\"]}";

interface Loaded {
  name: string;
  text: string;
  size: number;
}

export default function mount({ tool, runner, view }: BenchApi) {
  let files: Loaded[] = [];
  const picker = h("input", { type: "file", accept: tool.accept, multiple: true, hidden: true });
  const input = textPane({
    label: "Stack trace",
    placeholder: "TypeError: x is undefined\n    at n (https://example.com/assets/index-4f2a9c.js:1:2345)\n…",
    onInput: () => schedule(),
    actions: [
      sampleBtn(() => {
        input.area.value = tool.sample;
        files = [{ name: "index-4f2a9c.js.map", text: SAMPLE_MAP, size: SAMPLE_MAP.length }];
        showFiles();
        void run();
        input.area.focus();
      }),
    ],
  });
  const list = h("ul", { class: "sm-files", "aria-label": "Loaded files" });
  const drop = h("div", { class: "sm-drop" },
    h("div", { class: "sm-drop-row" }, h("span", { class: "title" }, "Source maps"), button("Add .map or .js files", () => picker.click(), "btn"), picker),
    list,
  );
  const body = h("div", { class: "sm-body", tabindex: "0", "aria-label": "Resolved frames" });
  const status = h("div", { class: "status", role: "status" });
  let trace = "";
  const copy = button("Copy trace", () => (trace ? copyText(trace, copy, announce) : announce("Nothing to copy yet.")), "btn quiet");
  view.append(h("div", { class: "kit-cols sm" },
    h("div", { class: "sm-left" }, input.el, drop),
    h("section", { class: "pane sm-out", "aria-labelledby": "sm-title" }, h("div", { class: "pane-head" }, h("h2", { id: "sm-title" }, "Original locations"), copy), body, status),
  ));

  async function add(fs: FileList | File[]) {
    for (const f of Array.from(fs)) {
      const text = await f.text();
      files = files.filter((x) => x.name !== f.name).concat({ name: f.name, text, size: f.size });
    }
    showFiles();
    void run();
  }
  picker.addEventListener("change", () => {
    if (picker.files) void add(picker.files).then(() => (picker.value = ""));
  });
  for (const el of [drop, input.area] as HTMLElement[]) {
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    el.addEventListener("dragleave", () => drop.classList.remove("over"));
    el.addEventListener("drop", (e: DragEvent) => {
      drop.classList.remove("over");
      const fs = e.dataTransfer?.files;
      if (!fs?.length) return;
      e.preventDefault();
      void add(fs);
    });
  }

  function showFiles() {
    list.replaceChildren(
      ...(files.length
        ? files.map((f) => h("li", {}, h("code", {}, f.name), h("span", { class: "muted" }, bytesLabel(f.size)), button("Remove", () => {
            files = files.filter((x) => x !== f);
            showFiles();
            void run();
          }, "btn quiet")))
        : [h("li", { class: "muted" }, "None yet. Drop the .map files here, or minified .js files that carry an inline map.")]),
    );
  }

  const empty = () => {
    trace = "";
    body.replaceChildren(h("p", { class: "sm-empty" }, "Paste a stack trace from minified code on the left and add the source maps from the same build. Each frame appears here with its original file, line and column."));
    status.replaceChildren();
    input.status.replaceChildren();
  };

  let busy = 0;
  let shown = false;
  async function run() {
    const text = input.area.value;
    store.saveInput(tool.id, text.length < 200_000 ? text : "");
    if (!text.trim()) {
      runner.cancel();
      shown = false;
      return empty();
    }
    const t0 = performance.now();
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Working…")), 150);
    // ponytail: every run sends every map to the worker; keep maps in the worker if 50 MB bundles get slow.
    const r = await runner.run("sourcemap.resolve", text, { files: JSON.stringify(files.map(({ name, text }) => ({ name, text }))) }, { timeout: 20_000 });
    clearTimeout(busy);
    if (!r) return;
    if (!r.ok) {
      body.classList.toggle("stale", shown);
      if (!shown) body.replaceChildren(h("p", { class: "sm-empty" }, "No result yet: fix the input first."));
      renderStatus(input.status, r);
      status.replaceChildren();
      return;
    }
    shown = true;
    body.classList.remove("stale");
    input.status.replaceChildren();
    trace = String(r.out);
    render(r.view as { frames: Resolved[]; other: string[] });
    renderStatus(status, r, performance.now() - t0);
  }
  const schedule = debounce(run, 200);

  function render(v: { frames: Resolved[]; other: string[] }) {
    const msg = v.other[0];
    body.replaceChildren(
      msg ? h("p", { class: "sm-msg data" }, msg) : "",
      h("ol", { class: "sm-frames" }, ...v.frames.map((f) => {
        const where = f.frame.line ? `${f.frame.file || f.frame.url}:${f.frame.line}:${f.frame.column}` : f.frame.url;
        const min = h("p", { class: "sm-min data" }, f.frame.fn ? `${f.frame.fn} ` : "", h("span", {}, where));
        if (!f.ok) return h("li", { class: "sm-frame unresolved" }, min, h("p", { class: "sm-reason" }, h("span", { class: "badge" }, "Unresolved"), " ", f.reason ?? ""));
        return h("li", { class: "sm-frame" },
          min,
          h("p", { class: "sm-orig data" }, h("strong", {}, `${f.source}:${f.line}:${f.column}`)),
          h("p", { class: "sm-name" }, f.name ? h("span", {}, "Name at this position: ", h("code", {}, f.name)) : h("span", { class: "muted" }, "The map records no name at this position.")),
          f.excerpt ? excerpt(f) : h("p", { class: "muted sm-name" }, "The map has no sourcesContent for this file, so the source line cannot be shown."),
        );
      })),
    );
  }

  function excerpt(f: Resolved) {
    const width = String(f.excerpt![f.excerpt!.length - 1][0]).length;
    const pre = h("pre", { class: "sm-src" });
    for (const [n, text] of f.excerpt!) {
      const here = n === f.line;
      pre.append(h("span", { class: here ? "sm-line here" : "sm-line" }, h("span", { class: "sm-ln", "aria-hidden": "true" }, String(n).padStart(width)), " ", text || " "));
      if (here) pre.append(h("span", { class: "sm-line sm-caret", "aria-hidden": "true" }, " ".repeat(width + (f.column ?? 1)), "^"));
    }
    return pre;
  }

  showFiles();
  const saved = store.loadInput(tool.id);
  if (saved) {
    input.area.value = saved;
    void run();
  } else empty();
}
