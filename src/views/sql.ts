import type { BenchApi } from "../app/workbench";
import { renderStatus } from "../app/workbench";
import { announce, button, download, h, sampleBtn } from "../app/kit";
import { isMac } from "../app/ui";
import { bytesLabel, type Result } from "../core/types";
import { pack, type Cell, type SqlView } from "../ops/sql";
import css from "../styles/views/sql.css?url";

const SAMPLE_QUERY = `SELECT customer, count(*) AS orders, round(sum(total), 2) AS spent
FROM data
GROUP BY customer
ORDER BY spent DESC;`;

export default function mount({ tool, runner, view }: BenchApi) {
  // Loaded here rather than imported, so this view's styles reach only this page.
  const sheet = h("link", { rel: "stylesheet", href: css });
  view.style.visibility = "hidden";
  const reveal = () => view.style.removeProperty("visibility");
  sheet.addEventListener("load", reveal);
  sheet.addEventListener("error", reveal);
  document.head.append(sheet);
  const files: File[] = [];
  const fileInput = h("input", { type: "file", multiple: true, accept: tool.accept, hidden: true });
  const fileList = h("ul", { class: "sq-files", "aria-label": "Files" });
  const paste = h("textarea", { id: "sq-paste", class: "data", rows: 5, spellcheck: "false", autocomplete: "off", placeholder: "Paste CSV or JSON here." });
  const pasteName = h("input", { id: "sq-paste-name", type: "text", value: "data", spellcheck: "false", autocomplete: "off", size: 10 });
  const tables = h("div", { class: "sq-tables" });
  const query = h("textarea", { id: "sq-query", class: "data", rows: 6, spellcheck: "false", autocomplete: "off", autocapitalize: "off", placeholder: "SELECT * FROM data LIMIT 100;", "aria-describedby": "sq-status" });
  const runBtn = h("button", { class: "btn primary", type: "button", onclick: () => void run() }, "Run ", h("kbd", {}, isMac() ? "⌘" : "Ctrl"), h("kbd", {}, "↵"));
  const cancelBtn = button("Cancel", () => {
    runner.cancel();
    done();
    status.replaceChildren(h("span", {}, "Cancelled."));
  }, "btn quiet");
  cancelBtn.hidden = true;
  const status = h("div", { class: "status", id: "sq-status", role: "status" });
  const result = h("div", { class: "sq-result kit-scroll", tabindex: "-1" });
  const saveCsv = button("Save CSV", () => void exportAs("csv"), "btn quiet");
  const saveJson = button("Save JSON", () => void exportAs("json"), "btn quiet");

  const drop = h("div", { class: "sq-drop" },
    h("p", {}, "Drop CSV, JSON, JSONL or SQLite files here."),
    button("Add files", () => fileInput.click()),
    fileInput,
  );
  view.append(
    h("div", { class: "sq-grid" },
      h("section", { class: "pane sq-side", "aria-labelledby": "sq-src" },
        h("div", { class: "pane-head" }, h("h2", { id: "sq-src" }, "Data"), sampleBtn(sample)),
        h("div", { class: "pane-body sq-side-body" },
          drop, fileList,
          h("div", { class: "sq-paste" },
            h("div", { class: "sq-paste-head" }, h("label", { for: "sq-paste" }, "Pasted data"), h("label", { for: "sq-paste-name", class: "sq-name" }, "Table name ", pasteName)),
            paste,
          ),
          h("h3", { class: "sq-h" }, "Tables"),
          tables,
        ),
      ),
      h("section", { class: "pane sq-main", "aria-labelledby": "sq-q" },
        h("div", { class: "pane-head" }, h("label", { class: "title", id: "sq-q", for: "sq-query" }, "Query"), cancelBtn, runBtn),
        h("div", { class: "sq-query" }, query),
        h("div", { class: "pane-head sq-result-head" }, h("h2", { id: "sq-res" }, "Result"), saveCsv, saveJson),
        result,
        status,
      ),
    ),
  );

  let busy = 0;
  let has = false;

  function sources() {
    const list = files.map((f) => ({ name: f.name, data: f as Blob }));
    if (paste.value.trim()) list.push({ name: pasteName.value.trim() || "data", data: new Blob([paste.value]) });
    return list;
  }

  function renderFiles() {
    fileList.replaceChildren(...files.map((f, i) => h("li", {}, h("span", { class: "data" }, f.name), h("span", { class: "muted" }, bytesLabel(f.size)), button("Remove", () => { files.splice(i, 1); renderFiles(); }, "btn quiet"))));
  }

  function addFiles(list: FileList | File[]) {
    for (const f of list) {
      const same = files.findIndex((x) => x.name === f.name);
      if (same >= 0) files.splice(same, 1, f);
      else files.push(f);
    }
    renderFiles();
    if (!query.value.trim() && files.length) {
      const name = files[0].name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
      if (!/\.(sqlite3?|db)$/i.test(files[0].name)) query.value = `SELECT * FROM ${/^\d/.test(name) ? `t_${name}` : name || "data"} LIMIT 100;`;
    }
    void run();
  }

  function sample() {
    paste.value = tool.sample;
    pasteName.value = "data";
    query.value = SAMPLE_QUERY;
    void run();
  }

  function done() {
    clearTimeout(busy);
    cancelBtn.hidden = true;
    result.removeAttribute("aria-busy");
  }

  async function run() {
    if (!query.value.trim() && !files.length && !paste.value.trim()) {
      result.replaceChildren(h("p", { class: "sq-empty" }, "Add a file or paste data on the left, write a query above, then press Run. Sample loads a small orders table."));
      return;
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => {
      cancelBtn.hidden = false;
      result.setAttribute("aria-busy", "true");
      status.replaceChildren(h("span", { id: "sq-progress" }, "Importing and running…"));
    }, 150);
    const started = performance.now();
    const r = await runner.run("sql.run", pack(query.value, sources()), {}, {
      onProgress: (f) => {
        const p = document.getElementById("sq-progress");
        if (p) p.textContent = `Importing… ${Math.round(f * 100)}%`;
      },
    });
    if (r === null) return;
    done();
    show(r, performance.now() - started);
  }

  function show(r: Result, ms: number) {
    if (!r.ok) {
      result.classList.toggle("stale", has);
      if (!has) result.replaceChildren(h("p", { class: "sq-empty" }, "No result yet."));
      const acts: Node[] = [];
      if (r.error.line) acts.push(button("Go to error", () => goTo(r.error.line!, r.error.column ?? 1), "btn quiet"));
      if (r.error.hint === "retry") acts.push(button("Try again", () => void run(), "btn quiet"));
      renderStatus(status, r, undefined, acts);
      return;
    }
    const v = r.view as SqlView;
    has = true;
    result.classList.remove("stale");
    renderTables(v);
    if (!v.columns.length) {
      result.replaceChildren(h("p", { class: "sq-empty" }, v.statements ? `Done. ${v.changes.toLocaleString()} row${v.changes === 1 ? "" : "s"} changed.` : "The query has no statements."));
    } else {
      result.replaceChildren(
        h("table", { class: "kit-table sq-table" },
          h("caption", { class: "sr-only" }, `Query result, ${v.total} rows`),
          h("thead", {}, h("tr", {}, ...v.columns.map((c) => h("th", { scope: "col" }, c)))),
          h("tbody", {}, ...v.rows.map((row) => h("tr", {}, ...row.map(cell)))),
        ),
        v.total === 0 ? h("p", { class: "sq-empty" }, "No rows.") : "",
      );
    }
    renderStatus(status, r, ms);
  }

  function cell(v: Cell) {
    if (v === null) return h("td", { class: "data sq-null" }, "NULL");
    const num = typeof v === "number" || typeof v === "bigint";
    return h("td", { class: num ? "data sq-num" : "data" }, String(v));
  }

  function renderTables(v: SqlView) {
    if (!v.tables.length) {
      tables.replaceChildren(h("p", { class: "muted" }, "No tables yet."));
      return;
    }
    tables.replaceChildren(...v.tables.map((t) =>
      h("details", { class: "sq-table-info" },
        h("summary", {}, h("span", { class: "data sq-tname" }, t.name), h("span", { class: "muted" }, t.rows >= 0 ? ` ${t.rows.toLocaleString()} row${t.rows === 1 ? "" : "s"}` : " view")),
        button(`Query ${t.name}`, () => {
          query.value = `SELECT * FROM ${t.name.split(".").map((p) => (/^[A-Za-z_]\w*$/.test(p) ? p : `"${p}"`)).join(".")} LIMIT 100;`;
          query.focus();
        }, "btn quiet sq-use"),
        h("ul", { class: "sq-cols" }, ...t.columns.map(([c, ty]) => h("li", {}, h("span", { class: "data" }, c), " ", h("span", { class: "muted" }, ty.toLowerCase())))),
      ),
    ));
  }

  async function exportAs(kind: "csv" | "json") {
    if (!has) return announce("Run a query first.");
    status.replaceChildren(h("span", {}, `Preparing ${kind.toUpperCase()}…`));
    const r = await runner.run("sql.run", pack(query.value, sources()), { export: kind });
    if (r === null) return;
    if (!r.ok) return renderStatus(status, r);
    download(r.out, r.filename ?? `result.${kind}`);
    status.replaceChildren(h("span", {}, `Saved ${r.filename}.`));
  }

  function goTo(line: number, column: number) {
    const lines = query.value.split("\n");
    let at = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) at += lines[i].length + 1;
    at += column - 1;
    query.focus();
    query.setSelectionRange(at, at + (/^\w+/.exec(query.value.slice(at))?.[0].length ?? 1));
  }

  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) addFiles([...fileInput.files]);
    fileInput.value = "";
  });
  view.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    drop.classList.add("over");
  });
  view.addEventListener("dragleave", (e) => {
    if (!view.contains(e.relatedTarget as Node)) drop.classList.remove("over");
  });
  view.addEventListener("drop", (e) => {
    drop.classList.remove("over");
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    addFiles([...e.dataTransfer.files]);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      void run();
    }
  });
  addEventListener("collet:set-input", ((e: CustomEvent<{ text?: string; file?: File }>) => {
    if (e.detail.file) addFiles([e.detail.file]);
    else {
      paste.value = e.detail.text ?? "";
      if (!query.value.trim()) query.value = `SELECT * FROM ${pasteName.value || "data"} LIMIT 100;`;
      void run();
    }
  }) as EventListener);
  tables.replaceChildren(h("p", { class: "muted" }, "Tables appear after the first run."));
  result.replaceChildren(h("p", { class: "sq-empty" }, "Add a file or paste data on the left, write a query above, then press Run. Sample loads a small orders table."));
}
