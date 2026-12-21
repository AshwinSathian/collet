import type { BenchApi } from "../app/workbench";
import { renderStatus } from "../app/workbench";
import { announce, button, copyText, debounce, h, sampleBtn, textPane } from "../app/kit";
import { bytesLabel, type Data, type Result } from "../core/types";
import { jqPath, jsonPath, pathOf, valueText, type JsonIndex } from "../ops/json-viewer";
import css from "../styles/views/json-viewer.css?url";

const ROW = 24;
/** Browsers cap element height (Firefox near 17.9 million px); past this the scroll position is scaled. */
const MAX_HEIGHT = 8_000_000;
const MAX_MATCHES = 10_000;
const PASTE_LIMIT = 2_000_000;

export default function mount({ tool, runner, view }: BenchApi) {
  // Loaded here rather than imported, so this view's styles reach only this page.
  const sheet = h("link", { rel: "stylesheet", href: css });
  view.style.visibility = "hidden";
  const reveal = () => view.style.removeProperty("visibility");
  sheet.addEventListener("load", reveal);
  sheet.addEventListener("error", reveal);
  document.head.append(sheet);
  const fileInput = h("input", { type: "file", accept: tool.accept, hidden: true });
  const input = textPane({
    label: "JSON",
    placeholder: "Paste JSON here, or open a file.",
    onInput: () => schedule(),
    actions: [sampleBtn(() => { setFile(null); input.area.value = tool.sample; void load(); }), button("Open file", () => fileInput.click(), "btn quiet"), fileInput],
  });
  const chip = h("div", { class: "file-chip", hidden: true });
  input.area.parentElement!.prepend(chip);

  const search = h("input", { id: "jv-search", type: "search", placeholder: "Key or value", spellcheck: "false", autocomplete: "off", enterkeyhint: "search" });
  const count = h("span", { class: "jv-count", "aria-live": "polite" });
  const pathOut = h("output", { class: "jv-path data", for: "jv-tree", "aria-label": "Path of the selected row" }, "");
  const tree = h("div", { id: "jv-tree", class: "jv-tree", role: "tree", "aria-label": "JSON tree", "aria-describedby": "jv-help" });
  const spacer = h("div", { class: "jv-spacer", role: "none" });
  tree.append(spacer);
  const status = h("div", { class: "status", role: "status" });
  const empty = h("p", { class: "jv-empty" }, "Paste JSON on the left or open a file, or press Sample.");

  view.append(
    h("div", { class: "jv-grid" },
      h("div", { class: "jv-in" }, input.el),
      h("section", { class: "pane jv-out", "aria-labelledby": "jv-title" },
        h("div", { class: "pane-head" }, h("h2", { id: "jv-title" }, "Tree"),
          button("Expand all", () => setAll(true), "btn quiet"), button("Collapse all", () => setAll(false), "btn quiet")),
        h("div", { class: "kit-row jv-tools" },
          h("label", { for: "jv-search" }, "Search"), search,
          button("Previous", () => step(-1), "btn quiet"), button("Next", () => step(1), "btn quiet"), count),
        h("div", { class: "kit-row jv-pathrow" }, pathOut,
          button("Copy jq", () => copyPath("jq")), button("Copy JSONPath", () => copyPath("jsonpath")), button("Copy value", copyValue, "btn quiet")),
        h("p", { id: "jv-help", class: "sr-only" }, "Arrow keys move and open rows; Home and End jump to the ends."),
        h("div", { class: "jv-body" }, empty, tree),
        status,
      ),
    ),
  );

  let ix: JsonIndex | null = null;
  let file: File | null = null;
  let open = new Uint8Array(0);
  let rows: number[] = [];
  let rowOf = new Int32Array(0);
  let active = 0;
  let matches: number[] = [];
  let isMatch = new Uint8Array(0);
  let at = -1;
  let busy = 0;
  tree.hidden = true;

  // ---- loading ----

  function setFile(f: File | null) {
    file = f;
    input.area.hidden = f !== null;
    chip.hidden = f === null;
    if (f) chip.replaceChildren(h("span", {}, `${f.name} (${bytesLabel(f.size)})`), button("Remove file", () => { setFile(null); input.area.focus(); void load(); }, "btn quiet"));
  }

  const schedule = debounce(() => {
    if (input.area.value.length > PASTE_LIMIT) {
      input.status.replaceChildren(h("span", { class: "note" }, "Large paste: use Open file for big documents. Loading…"));
    }
    void load();
  }, 300);

  async function load() {
    const data: Data | null = file ?? (input.area.value.trim() ? input.area.value : null);
    if (data === null) {
      ix = null;
      tree.hidden = true;
      empty.hidden = false;
      status.replaceChildren();
      input.status.replaceChildren();
      return;
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => {
      status.replaceChildren(h("span", { id: "jv-progress" }, "Reading…"), button("Cancel", () => { runner.cancel(); clearTimeout(busy); status.replaceChildren(h("span", {}, "Cancelled.")); }, "btn quiet"));
    }, 150);
    const started = performance.now();
    const r = await runner.run("json-viewer.index", data, {}, {
      onProgress: (f) => {
        const p = document.getElementById("jv-progress");
        if (p) p.textContent = `Reading… ${Math.round(f * 100)}%`;
      },
    });
    clearTimeout(busy);
    if (r === null) return;
    if (!r.ok) return showError(r);
    input.status.replaceChildren();
    ix = r.view as JsonIndex;
    open = new Uint8Array(ix.n);
    open[0] = 1;
    isMatch = new Uint8Array(ix.n);
    matches = [];
    at = -1;
    active = 0;
    count.textContent = "";
    empty.hidden = true;
    tree.hidden = false;
    relayout();
    tree.scrollTop = 0;
    render();
    renderStatus(status, r, performance.now() - started);
    if (search.value.trim()) find();
  }

  function showError(r: Extract<Result, { ok: false }>) {
    const acts: Node[] = [];
    if (r.error.line && !file) {
      acts.push(button("Go to error", () => {
        const lines = input.area.value.split("\n");
        let p = 0;
        for (let i = 0; i < r.error.line! - 1; i++) p += lines[i].length + 1;
        p += (r.error.column ?? 1) - 1;
        input.area.focus();
        input.area.setSelectionRange(p, p + 1);
      }, "btn quiet"));
    }
    if (r.error.hint === "retry") acts.push(button("Try again", () => void load(), "btn quiet"));
    renderStatus(input.status, r, undefined, acts);
    status.replaceChildren(h("span", {}, ix ? "Out of date: showing the last good document." : "No tree yet: fix the input first."));
    tree.classList.toggle("stale", ix !== null);
  }

  // ---- layout ----

  /** Visible rows in order. A node's subtree is skipped in one jump when it is closed. */
  function relayout() {
    if (!ix) return;
    rows = [];
    rowOf = new Int32Array(ix.n).fill(-1);
    for (let i = 0; i < ix.n; ) {
      rowOf[i] = rows.length;
      rows.push(i);
      i = open[i] && ix.type[i] < 2 ? i + 1 : ix.end[i];
    }
    spacer.style.height = `${Math.min(rows.length * ROW, MAX_HEIGHT)}px`;
    tree.classList.remove("stale");
  }

  const scaled = () => rows.length * ROW > MAX_HEIGHT;
  const visibleCount = () => Math.ceil(tree.clientHeight / ROW) + 1;
  function firstRow() {
    if (!scaled()) return Math.floor(tree.scrollTop / ROW);
    const ratio = tree.scrollTop / Math.max(1, MAX_HEIGHT - tree.clientHeight);
    return Math.floor(ratio * Math.max(0, rows.length - visibleCount() + 1));
  }
  function topOf(r: number, first: number) {
    if (!scaled()) return r * ROW;
    return Math.max(0, Math.min(MAX_HEIGHT - ROW, tree.scrollTop + (r - first) * ROW));
  }

  function render() {
    if (!ix) return;
    const first = Math.max(0, firstRow() - 2);
    const last = Math.min(rows.length, first + visibleCount() + 4);
    const els: HTMLElement[] = [];
    const activeRow = rowOf[active];
    for (let r = first; r < last; r++) els.push(rowEl(r, first));
    // The focused row stays in the DOM even when scrolled away, so focus is never lost to the page.
    if (activeRow >= 0 && (activeRow < first || activeRow >= last)) els.push(rowEl(activeRow, first));
    const hadFocus = tree.contains(document.activeElement) && document.activeElement !== tree;
    spacer.replaceChildren(...els);
    if (hadFocus) spacer.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    const p = pathOf(ix, active);
    pathOut.textContent = jqPath(p);
  }

  function rowEl(r: number, first: number) {
    const x = ix!;
    const i = rows[r];
    const t = x.type[i];
    const parent = x.parent[i];
    const container = t < 2;
    const el = h("div", {
      class: `jv-row${isMatch[i] ? " match" : ""}${i === active ? " active" : ""}`,
      role: "treeitem",
      id: `jv-${i}`,
      tabindex: i === active ? "0" : "-1",
      "aria-level": String(x.depth[i] + 1),
      "aria-setsize": String(parent >= 0 ? x.count[parent] : 1),
      "aria-posinset": String(x.pos[i] + 1),
      "aria-expanded": container && x.count[i] ? String(open[i] === 1) : null,
      "aria-selected": i === active ? "true" : "false",
      "data-node": String(i),
    });
    el.style.top = `${topOf(r, first)}px`;
    el.style.paddingLeft = `${8 + x.depth[i] * 16}px`;
    const label = x.kStart[i] >= 0 ? (JSON.parse(x.keys.slice(x.kStart[i], x.kStart[i] + x.kLen[i])) as string) : parent >= 0 ? String(x.pos[i]) : null;
    el.append(
      h("span", { class: "jv-tog", "aria-hidden": "true" }, container && x.count[i] ? (open[i] ? "▾" : "▸") : ""),
      label !== null ? h("span", { class: x.kStart[i] >= 0 ? "jv-key" : "jv-idx" }, label) : "",
      label !== null ? h("span", { class: "jv-colon" }, ": ") : "",
      container ? h("span", { class: "jv-sum" }, t === 0 ? `{ ${x.count[i].toLocaleString()} key${x.count[i] === 1 ? "" : "s"} }` : `[ ${x.count[i].toLocaleString()} item${x.count[i] === 1 ? "" : "s"} ]`) : leaf(i, t),
    );
    return el;
  }

  function leaf(i: number, t: number) {
    const x = ix!;
    const len = x.vLen[i];
    const text = x.text.slice(x.vStart[i], x.vStart[i] + Math.min(len, 300)) + (len > 300 ? "…" : "");
    return h("span", { class: t === 2 ? "jv-str" : t === 3 ? "jv-num" : "jv-lit" }, text);
  }

  // ---- movement ----

  function scrollToRow(r: number) {
    const ch = tree.clientHeight;
    if (!scaled()) {
      const top = r * ROW;
      if (top < tree.scrollTop) tree.scrollTop = top;
      else if (top + ROW > tree.scrollTop + ch) tree.scrollTop = top + ROW - ch;
    } else {
      const f = firstRow();
      if (r < f || r >= f + visibleCount() - 2) tree.scrollTop = (Math.max(0, r - 2) / Math.max(1, rows.length - visibleCount() + 1)) * (MAX_HEIGHT - ch);
    }
  }

  function focusNode(i: number) {
    active = i;
    scrollToRow(rowOf[i]);
    render();
    spacer.querySelector<HTMLElement>(`#jv-${i}`)?.focus({ preventScroll: true });
  }

  function toggle(i: number, to = !open[i]) {
    if (!ix || ix.type[i] >= 2 || !ix.count[i]) return;
    open[i] = to ? 1 : 0;
    relayout();
    focusNode(i);
  }

  function setAll(to: boolean) {
    if (!ix) return;
    for (let i = 0; i < ix.n; i++) if (ix.type[i] < 2) open[i] = to ? 1 : 0;
    open[0] = 1;
    relayout();
    focusNode(to ? active : 0);
    announce(to ? `Expanded all: ${rows.length.toLocaleString()} rows.` : "Collapsed to the top level.");
  }

  tree.addEventListener("keydown", (e) => {
    if (!ix || e.altKey || e.ctrlKey || e.metaKey) return;
    const r = rowOf[active];
    const i = active;
    const container = ix.type[i] < 2 && ix.count[i] > 0;
    const page = Math.max(1, visibleCount() - 2);
    let to = -1;
    switch (e.key) {
      case "ArrowDown": to = rows[Math.min(rows.length - 1, r + 1)]; break;
      case "ArrowUp": to = rows[Math.max(0, r - 1)]; break;
      case "PageDown": to = rows[Math.min(rows.length - 1, r + page)]; break;
      case "PageUp": to = rows[Math.max(0, r - page)]; break;
      case "Home": to = rows[0]; break;
      case "End": to = rows[rows.length - 1]; break;
      case "ArrowRight":
        if (container && !open[i]) return (e.preventDefault(), toggle(i, true));
        if (container) to = i + 1;
        break;
      case "ArrowLeft":
        if (container && open[i] && i !== 0) return (e.preventDefault(), toggle(i, false));
        if (ix.parent[i] >= 0) to = ix.parent[i];
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        return toggle(i);
      default:
        return;
    }
    e.preventDefault();
    if (to >= 0) focusNode(to);
  });

  tree.addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".jv-row");
    if (!row) return;
    const i = Number(row.dataset.node);
    if ((e.target as HTMLElement).classList.contains("jv-tog") || e.detail === 2) toggle(i);
    else focusNode(i);
  });

  let frame = 0;
  tree.addEventListener("scroll", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  });
  new ResizeObserver(() => render()).observe(tree);

  // ---- search ----

  function find() {
    if (!ix) return;
    const q = search.value.trim().toLowerCase();
    for (const m of matches) isMatch[m] = 0;
    matches = [];
    at = -1;
    if (!q) {
      count.textContent = "";
      render();
      return;
    }
    const x = ix;
    for (let i = 0; i < x.n && matches.length < MAX_MATCHES; i++) {
      const key = x.kStart[i] >= 0 && x.keys.slice(x.kStart[i] + 1, x.kStart[i] + x.kLen[i] - 1).toLowerCase().includes(q);
      const val = x.type[i] >= 2 && x.text.slice(x.vStart[i], x.vStart[i] + x.vLen[i]).toLowerCase().includes(q);
      if (key || val) {
        matches.push(i);
        isMatch[i] = 1;
      }
    }
    if (!matches.length) {
      count.textContent = "No matches";
      render();
      return;
    }
    step(1);
  }

  function step(dir: number) {
    if (!ix) return;
    if (!matches.length) return find();
    at = (at + dir + matches.length) % matches.length;
    const i = matches[at];
    for (let p = ix.parent[i]; p >= 0; p = ix.parent[p]) open[p] = 1;
    relayout();
    active = i;
    scrollToRow(rowOf[i]);
    render();
    count.textContent = `${(at + 1).toLocaleString()} of ${matches.length.toLocaleString()}${matches.length >= MAX_MATCHES ? "+" : ""}`;
  }

  search.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (matches.length && search.dataset.q === search.value) step(e.shiftKey ? -1 : 1);
    else {
      search.dataset.q = search.value;
      find();
    }
  });
  search.addEventListener("search", () => {
    if (!search.value) {
      search.dataset.q = "";
      find();
    }
  });

  // ---- copy ----

  function copyPath(kind: "jq" | "jsonpath") {
    if (!ix) return announce("Load JSON first.");
    const p = pathOf(ix, active);
    void copyText(kind === "jq" ? jqPath(p) : jsonPath(p), null, announce);
  }

  function copyValue() {
    if (!ix) return announce("Load JSON first.");
    if (ix.end[active] - active > 2_000_000) return announce("This node is too large to copy; select a smaller one.");
    void copyText(valueText(ix, active), null, announce);
  }

  // ---- files ----

  fileInput.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    fileInput.value = "";
    if (f) take(f);
  });
  function take(f: File) {
    setFile(f);
    void load();
  }
  view.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  view.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    take(f);
  });
  addEventListener("collet:set-input", ((e: CustomEvent<{ text?: string; file?: File }>) => {
    if (e.detail.file) take(e.detail.file);
    else {
      setFile(null);
      input.area.value = e.detail.text ?? "";
      void load();
    }
  }) as EventListener);
}
