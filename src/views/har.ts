import type { BenchApi } from "../app/workbench";
import { bytesLabel, renderStatus, store } from "../app/workbench";
import { announce, button, debounce, dl, download, h, paint, sampleBtn, section, textPane } from "../app/kit";
import type { Data, Result } from "../core/types";
import type { Detail, Item, Row } from "../ops/har";

// A small HAR in the shape Chrome exports (tests/fixtures/har/shop.har). Its credentials are made up.
const SAMPLE = "{\"log\":{\"version\":\"1.2\",\"creator\":{\"name\":\"WebInspector\",\"version\":\"537.36\"},\"pages\":[{\"startedDateTime\":\"2026-12-20T09:14:03.112Z\",\"id\":\"page_1\",\"title\":\"https://shop.example/account\",\"pageTimings\":{\"onContentLoad\":412.6,\"onLoad\":688.1}}],\"entries\":[{\"_connectionId\":\"41023\",\"_initiator\":{\"type\":\"other\"},\"_priority\":\"High\",\"_resourceType\":\"document\",\"cache\":{},\"connection\":\"443\",\"pageref\":\"page_1\",\"request\":{\"method\":\"GET\",\"url\":\"https://shop.example/account\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\":authority\",\"value\":\"shop.example\"},{\"name\":\":method\",\"value\":\"GET\"},{\"name\":\":path\",\"value\":\"/account\"},{\"name\":\"accept\",\"value\":\"text/html\"},{\"name\":\"cookie\",\"value\":\"sid=demo-session-7f3a9c2e41b8d605; theme=dark\"},{\"name\":\"user-agent\",\"value\":\"Mozilla/5.0\"}],\"queryString\":[],\"cookies\":[{\"name\":\"sid\",\"value\":\"demo-session-7f3a9c2e41b8d605\",\"path\":\"/\",\"domain\":\"shop.example\",\"expires\":\"2027-01-20T09:14:03.000Z\",\"httpOnly\":true,\"secure\":true},{\"name\":\"theme\",\"value\":\"dark\"}],\"headersSize\":-1,\"bodySize\":0},\"response\":{\"status\":200,\"statusText\":\"\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\"content-type\",\"value\":\"text/html; charset=utf-8\"},{\"name\":\"cache-control\",\"value\":\"no-store\"}],\"cookies\":[],\"content\":{\"size\":58,\"mimeType\":\"text/html\",\"text\":\"<!doctype html><title>Account</title><h1>Your account</h1>\"},\"redirectURL\":\"\",\"headersSize\":-1,\"bodySize\":-1,\"_transferSize\":4211,\"_error\":null,\"_fetchedViaServiceWorker\":false},\"serverIPAddress\":\"203.0.113.24\",\"startedDateTime\":\"2026-12-20T09:14:03.112Z\",\"time\":152.7,\"timings\":{\"blocked\":2.1,\"dns\":11.4,\"ssl\":24.9,\"connect\":38.2,\"send\":0.3,\"wait\":96.5,\"receive\":4.2,\"_blocked_queueing\":1.05,\"_workerStart\":-1,\"_workerReady\":-1,\"_workerFetchStart\":-1,\"_workerRespondWithSettled\":-1}},{\"_connectionId\":\"41023\",\"_initiator\":{\"type\":\"parser\"},\"_priority\":\"High\",\"_resourceType\":\"script\",\"cache\":{},\"connection\":\"443\",\"pageref\":\"page_1\",\"request\":{\"method\":\"GET\",\"url\":\"https://shop.example/assets/index-4f2a9c.js\",\"httpVersion\":\"http/2.0\",\"headers\":[],\"queryString\":[],\"cookies\":[],\"headersSize\":-1,\"bodySize\":0},\"response\":{\"status\":200,\"statusText\":\"\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\"content-type\",\"value\":\"application/javascript\"},{\"name\":\"cache-control\",\"value\":\"public, max-age=31536000, immutable\"}],\"cookies\":[],\"content\":{\"size\":11,\"mimeType\":\"application/javascript\",\"text\":\"(()=>{})();\"},\"redirectURL\":\"\",\"headersSize\":-1,\"bodySize\":-1,\"_transferSize\":48213,\"_error\":null,\"_fetchedViaServiceWorker\":false},\"serverIPAddress\":\"203.0.113.24\",\"startedDateTime\":\"2026-12-20T09:14:03.232Z\",\"time\":46,\"timings\":{\"blocked\":1.2,\"dns\":-1,\"ssl\":-1,\"connect\":-1,\"send\":0.2,\"wait\":31.7,\"receive\":12.9,\"_blocked_queueing\":0.6,\"_workerStart\":-1,\"_workerReady\":-1,\"_workerFetchStart\":-1,\"_workerRespondWithSettled\":-1}},{\"_connectionId\":\"41023\",\"_initiator\":{\"type\":\"script\"},\"_priority\":\"High\",\"_resourceType\":\"fetch\",\"cache\":{},\"connection\":\"443\",\"pageref\":\"page_1\",\"request\":{\"method\":\"POST\",\"url\":\"https://api.shop.example/v1/session/refresh?client=web&access_token=f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\"authorization\",\"value\":\"Bearer f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3\"},{\"name\":\"content-type\",\"value\":\"application/json\"},{\"name\":\"origin\",\"value\":\"https://shop.example\"},{\"name\":\"referer\",\"value\":\"https://shop.example/account\"}],\"queryString\":[{\"name\":\"client\",\"value\":\"web\"},{\"name\":\"access_token\",\"value\":\"f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3\"}],\"cookies\":[],\"headersSize\":-1,\"bodySize\":110,\"postData\":{\"mimeType\":\"application/json\",\"text\":\"{\\\"grant_type\\\":\\\"refresh_token\\\",\\\"refresh_token\\\":\\\"demo-refresh-6c1d2e3f4a5b6c7d8e9f\\\",\\\"device\\\":\\\"Firefox on Linux\\\"}\"}},\"response\":{\"status\":200,\"statusText\":\"\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\"content-type\",\"value\":\"application/json\"},{\"name\":\"set-cookie\",\"value\":\"sid=demo-session-7f3a9c2e41b8d605; Path=/; Secure; HttpOnly; SameSite=Lax\"},{\"name\":\"access-control-allow-origin\",\"value\":\"https://shop.example\"}],\"cookies\":[{\"name\":\"sid\",\"value\":\"demo-session-7f3a9c2e41b8d605\",\"path\":\"/\",\"httpOnly\":true,\"secure\":true,\"sameSite\":\"Lax\"}],\"content\":{\"size\":101,\"mimeType\":\"application/json\",\"text\":\"{\\\"access_token\\\":\\\"f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3\\\",\\\"expires_in\\\":3600,\\\"user\\\":{\\\"id\\\":4471,\\\"name\\\":\\\"Ada\\\"}}\"},\"redirectURL\":\"\",\"headersSize\":-1,\"bodySize\":-1,\"_transferSize\":512,\"_error\":null,\"_fetchedViaServiceWorker\":false},\"serverIPAddress\":\"203.0.113.24\",\"startedDateTime\":\"2026-12-20T09:14:03.413Z\",\"time\":174.99999999999997,\"timings\":{\"blocked\":0.8,\"dns\":9.1,\"ssl\":15,\"connect\":22.4,\"send\":0.4,\"wait\":141.2,\"receive\":1.1,\"_blocked_queueing\":0.4,\"_workerStart\":-1,\"_workerReady\":-1,\"_workerFetchStart\":-1,\"_workerRespondWithSettled\":-1}},{\"_connectionId\":\"41023\",\"_initiator\":{\"type\":\"other\"},\"_priority\":\"High\",\"_resourceType\":\"image\",\"cache\":{},\"connection\":\"443\",\"pageref\":\"page_1\",\"request\":{\"method\":\"GET\",\"url\":\"https://cdn.shop.example/img/logo.png\",\"httpVersion\":\"http/2.0\",\"headers\":[],\"queryString\":[],\"cookies\":[],\"headersSize\":-1,\"bodySize\":0},\"response\":{\"status\":404,\"statusText\":\"\",\"httpVersion\":\"http/2.0\",\"headers\":[{\"name\":\"content-type\",\"value\":\"text/plain\"}],\"cookies\":[],\"content\":{\"size\":8,\"mimeType\":\"image/png\",\"text\":\"aGVsbG8=\",\"encoding\":\"base64\"},\"redirectURL\":\"\",\"headersSize\":-1,\"bodySize\":-1,\"_transferSize\":0,\"_error\":null,\"_fetchedViaServiceWorker\":false},\"serverIPAddress\":\"203.0.113.24\",\"startedDateTime\":\"2026-12-20T09:14:03.567Z\",\"time\":53.9,\"timings\":{\"blocked\":0.5,\"dns\":8,\"ssl\":12.2,\"connect\":19.9,\"send\":0.1,\"wait\":25,\"receive\":0.4,\"_blocked_queueing\":0.25,\"_workerStart\":-1,\"_workerReady\":-1,\"_workerFetchStart\":-1,\"_workerRespondWithSettled\":-1}}]}}";

const RH = 28; // row height in px; matches .har-table tbody tr in har.css
const COLS: [key: keyof Row | "name", label: string][] = [["method", "Method"], ["status", "Status"], ["type", "Type"], ["name", "Name"], ["size", "Size"], ["time", "Time"]];
const nodes = (...a: (Node | string | null)[]) => a.filter((x): x is Node | string => x !== null);
const ms = (n: number) => (n < 0 ? "–" : n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`);

export default function mount({ tool, runner, view }: BenchApi) {
  let source: Data | null = null;
  let all: Row[] = [];
  let rows: Row[] = [];
  let span = 1;
  let selected = -1;
  let sort: { key: (typeof COLS)[number][0] | "start"; dir: 1 | -1 } = { key: "start", dir: 1 };
  let items: Omit<Item, "path" | "span">[] | null = null;

  // ---------- empty state: paste or open ----------
  const picker = h("input", { type: "file", accept: tool.accept, hidden: true });
  const openBtn = button("Open file", () => picker.click(), "btn quiet");
  const paste = textPane({
    label: "HAR file",
    placeholder: "Open a .har file, drop it here, or paste its JSON.",
    onInput: () => schedulePaste(),
    actions: [sampleBtn(() => {
      paste.area.value = SAMPLE;
      void load(SAMPLE, "sample.har");
    }), openBtn, picker],
  });
  picker.addEventListener("change", () => {
    const f = picker.files?.[0];
    picker.value = "";
    if (f) void load(f, f.name);
  });
  view.addEventListener("dragover", (e) => e.preventDefault());
  view.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    void load(f, f.name);
  });
  const schedulePaste = debounce(() => {
    const t = paste.area.value;
    store.saveInput(tool.id, t.length < 1_000_000 ? t : "");
    if (t.trim()) void load(t, "pasted.har");
    else paste.status.replaceChildren();
  }, 300);

  // ---------- loaded state ----------
  const fileName = h("span", { class: "har-file data" });
  const fStatus = h("select", { id: "har-status" }, ...[["", "All"], ["2", "2xx"], ["3", "3xx"], ["4", "4xx"], ["5", "5xx"], ["0", "Failed"]].map(([v, l]) => h("option", { value: v }, l)));
  const fType = h("select", { id: "har-type" });
  const fText = h("input", { id: "har-text", type: "search", placeholder: "host or path", autocomplete: "off", spellcheck: "false" });
  const scanBtn = button("Find credentials", () => void findCredentials(), "btn primary");
  const close = button("Close file", () => reset(), "btn quiet");
  const bar = h("div", { class: "kit-row har-bar" },
    fileName,
    h("label", { class: "opt", for: "har-status" }, h("span", {}, "Status"), fStatus),
    h("label", { class: "opt", for: "har-type" }, h("span", {}, "Type"), fType),
    h("label", { class: "opt", for: "har-text" }, h("span", {}, "Filter"), fText),
    h("span", { class: "har-spacer" }),
    scanBtn,
    close,
  );
  const thead = h("thead", {});
  const tbody = h("tbody", {});
  const table = h("table", { class: "har-table", "aria-label": "Requests" }, thead, tbody);
  const scroller = h("div", { class: "har-scroll", tabindex: "0", "aria-label": "Requests. Use the arrow keys to move between rows." }, table);
  const count = h("div", { class: "status", role: "status" });
  const side = h("div", { class: "har-side", tabindex: "-1" });
  const loaded = h("div", { class: "har-main" }, bar, h("div", { class: "kit-cols har-cols" }, h("section", { class: "pane har-list", "aria-label": "Requests" }, scroller, count), h("section", { class: "pane har-detail", "aria-label": "Details" }, side)));
  loaded.hidden = true;
  view.append(paste.el, loaded);
  paste.el.classList.add("har-paste");

  for (const el of [fStatus, fType]) el.addEventListener("change", () => applyFilter());
  fText.addEventListener("input", debounce(() => applyFilter(), 120));

  function reset() {
    runner.cancel();
    source = null;
    all = rows = [];
    items = null;
    selected = -1;
    loaded.hidden = true;
    paste.el.hidden = false;
    paste.area.value = "";
    store.saveInput(tool.id, "");
    paste.status.replaceChildren();
    paste.area.focus();
  }

  // ---------- running ops ----------
  async function op(id: string, opts: Record<string, string | number> = {}, where: HTMLElement): Promise<Result | null> {
    const busy = window.setTimeout(() => {
      where.replaceChildren(h("span", { "data-progress": "" }, "Working…"), button("Cancel", () => {
        runner.cancel();
        where.replaceChildren(h("span", {}, "Cancelled."));
      }, "btn quiet"));
    }, 150);
    const r = await runner.run(id, source!, opts, {
      onProgress: (f) => {
        const p = where.querySelector("[data-progress]");
        if (p) p.textContent = `Working… ${Math.round(f * 100)}%`;
      },
    });
    clearTimeout(busy);
    return r;
  }

  async function load(data: Data, name: string) {
    source = data;
    const t0 = performance.now();
    const r = await op("har.table", {}, paste.status);
    if (!r) return;
    if (!r.ok) {
      // A file that is not a HAR stays out of the textarea; say what it was.
      if (typeof data !== "string") paste.area.value = "";
      renderStatus(paste.status, r);
      if (typeof data !== "string") paste.status.prepend(h("span", {}, `${name}:`));
      loaded.hidden = true;
      paste.el.hidden = false;
      return;
    }
    const v = r.view as { rows: Row[]; creator: string; version: string };
    all = v.rows;
    span = all.reduce((a, x) => Math.max(a, x.start + Math.max(0, x.time)), 1);
    items = null;
    selected = -1;
    fileName.textContent = `${name}${typeof data === "string" ? "" : `, ${bytesLabel((data as Blob).size)}`}`;
    fileName.title = [v.creator, v.version && `HAR ${v.version}`].filter(Boolean).join(", ");
    const types = [...new Set(all.map((x) => x.type))].sort();
    fType.replaceChildren(h("option", { value: "" }, "All"), ...types.map((t) => h("option", { value: t }, t)));
    fStatus.value = "";
    fText.value = "";
    paste.el.hidden = true;
    loaded.hidden = false;
    paste.status.replaceChildren();
    applyFilter();
    renderStatus(count, r, performance.now() - t0, [h("span", { "data-shown": "" })]);
    updateCount();
    side.replaceChildren(h("p", { class: "har-hint" }, all.length ? "Select a request to see its headers, body and timings." : "This file has no requests."), h("p", { class: "har-hint" }, "Sharing this file? Press Find credentials first: a HAR holds cookies and tokens that can sign someone in as you."));
    // The paste pane that had focus is gone; the request list is where the arrow keys work next.
    scroller.focus();
  }

  // ---------- table ----------
  const sortValue = (r: Row, k: typeof sort.key) => (k === "name" ? r.host + r.path : r[k]);
  function applyFilter() {
    const st = fStatus.value;
    const ty = fType.value;
    const q = fText.value.trim().toLowerCase();
    rows = all.filter((r) => (!st || (st === "0" ? r.status <= 0 : Math.floor(r.status / 100) === Number(st))) && (!ty || r.type === ty) && (!q || (r.host + r.path).toLowerCase().includes(q)));
    const k = sort.key;
    if (k !== "start" || sort.dir !== 1) {
      rows = rows.slice().sort((a, b) => {
        const x = sortValue(a, k);
        const y = sortValue(b, k);
        return (x < y ? -1 : x > y ? 1 : a.i - b.i) * sort.dir;
      });
    }
    table.setAttribute("aria-rowcount", String(rows.length + 1));
    renderHead();
    scroller.scrollTop = 0;
    paintRows();
    updateCount();
  }
  function updateCount() {
    const el = count.querySelector("[data-shown]");
    if (el) el.textContent = rows.length === all.length ? "" : `Showing ${rows.length.toLocaleString("en")} of ${all.length.toLocaleString("en")}`;
  }

  function renderHead() {
    thead.replaceChildren(h("tr", { "aria-rowindex": "1" }, ...COLS.map(([k, label]) => {
      const active = sort.key === k;
      return h("th", { scope: "col", class: `c-${k}`, "aria-sort": active ? (sort.dir === 1 ? "ascending" : "descending") : undefined },
        h("button", { type: "button", class: "har-sort", onclick: () => {
          sort = active ? (sort.dir === 1 ? { key: k, dir: -1 } : { key: "start", dir: 1 }) : { key: k, dir: 1 };
          applyFilter();
        } }, label, h("span", { "aria-hidden": "true" }, active ? (sort.dir === 1 ? " ▲" : " ▼") : "")),
      );
    })));
  }

  function paintRows() {
    const top = scroller.scrollTop;
    const height = scroller.clientHeight || 400;
    const from = Math.max(0, Math.floor(top / RH) - 10);
    const to = Math.min(rows.length, Math.ceil((top + height) / RH) + 10);
    const spacer = (px: number) => {
      const tr = h("tr", { class: "har-spacer-row", "aria-hidden": "true" });
      tr.style.setProperty("height", `${px}px`);
      return tr;
    };
    const out: Node[] = [];
    if (from > 0) out.push(spacer(from * RH));
    for (let n = from; n < to; n++) out.push(rowEl(rows[n], n));
    if (to < rows.length) out.push(spacer((rows.length - to) * RH));
    if (!rows.length) out.push(h("tr", {}, h("td", { colspan: "6", class: "har-none" }, all.length ? "No requests match these filters." : "No requests.")));
    tbody.replaceChildren(...out);
  }
  scroller.addEventListener("scroll", () => requestAnimationFrame(paintRows), { passive: true });
  new ResizeObserver(() => paintRows()).observe(scroller);

  function rowEl(r: Row, n: number) {
    const cls = r.status <= 0 || r.status >= 400 ? "bad" : r.status >= 300 ? "redirect" : "";
    const wf = h("span", { class: "har-wf", "aria-hidden": "true" }, h("span", { class: "har-wf-bar" }));
    if (r.start >= 0) {
      const bar = wf.firstChild as HTMLElement;
      bar.style.setProperty("--l", `${(r.start / span) * 100}%`);
      bar.style.setProperty("--w", `${(Math.max(0, r.time) / span) * 100}%`);
    }
    const tr = h("tr", { "aria-rowindex": String(n + 2), "aria-selected": r.i === selected ? "true" : "false", class: cls },
      h("td", { class: "c-method" }, r.method),
      h("td", { class: "c-status" }, r.status <= 0 ? "failed" : String(r.status)),
      h("td", { class: "c-type" }, r.type),
      h("td", { class: "c-name" }, h("button", { type: "button", class: "har-name", title: r.host + r.path, tabindex: "-1", onclick: () => select(r.i) }, h("span", { class: "har-host" }, r.host), r.path)),
      h("td", { class: "c-size" }, r.size < 0 ? "–" : bytesLabel(r.size)),
      h("td", { class: "c-time" }, h("div", { class: "har-tcell" }, h("span", {}, ms(r.time)), wf)),
    );
    tr.addEventListener("click", (e) => {
      if (!(e.target as Element).closest("button")) select(r.i);
    });
    return tr;
  }

  scroller.addEventListener("keydown", (e) => {
    if (!rows.length) return;
    const at = rows.findIndex((r) => r.i === selected);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -1e9, End: 1e9 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(rows.length - 1, (at < 0 ? -1 : at) + step));
    const y = next * RH;
    if (y < scroller.scrollTop + RH) scroller.scrollTop = Math.max(0, y - RH);
    else if (y > scroller.scrollTop + scroller.clientHeight - 2 * RH) scroller.scrollTop = y - scroller.clientHeight + 2 * RH;
    select(rows[next].i, false);
    // The rows are a plain table, so say which request is selected.
    const r = rows[next];
    announce(`${r.method} ${r.status <= 0 ? "failed" : r.status} ${r.host}${r.path}`, false);
  });

  // ---------- detail ----------
  async function select(i: number, focus = true) {
    selected = i;
    paintRows();
    const r = await op("har.entry", { index: i }, side);
    if (!r || selected !== i) return;
    if (!r.ok) {
      side.replaceChildren(h("p", { class: "har-hint" }, r.error.message));
      return;
    }
    showDetail(r.view as Detail);
    if (focus && window.matchMedia("(max-width: 899px)").matches) side.focus();
  }

  const pairs = (title: string, list: [string, string][]) =>
    list.length ? section(`${title} (${list.length})`, h("table", { class: "kit-table har-kv" }, h("tbody", {}, ...list.map(([k, v]) => h("tr", {}, h("th", { scope: "row" }, k), h("td", { class: "data" }, v)))))) : null;

  function body(text: string, mime: string, note?: string) {
    const pre = h("pre", { class: "har-body" });
    let t = text;
    if (/json/.test(mime)) {
      try {
        t = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* shown as sent */
      }
      paint(pre, t, "json");
    } else pre.textContent = t;
    return [note ? h("p", { class: "har-hint" }, note) : null, pre];
  }

  function showDetail(d: Detail) {
    // HAR 1.2: ssl time is already counted inside connect.
    const total = d.timings.reduce((a, [k, v]) => a + (k === "ssl" ? 0 : Math.max(0, v)), 0) || 1;
    const timing = h("ul", { class: "har-timing" }, ...d.timings.filter(([, v]) => v >= 0).map(([k, v]) => {
      const b = h("span", { class: `har-tb t-${k}` });
      b.style.setProperty("--w", `${(v / total) * 100}%`);
      return h("li", { class: k === "ssl" ? "har-sub" : undefined }, h("span", { class: "har-tk" }, k === "ssl" ? "ssl (in connect)" : k), h("span", { class: "har-tbar" }, b), h("span", { class: "har-tv" }, ms(v)));
    }));
    const c = d.content;
    const resBody = c.text
      ? c.base64
        ? [h("p", { class: "har-hint" }, `Base64-encoded ${c.mime || "data"}, ${bytesLabel(Math.max(0, c.size))}. Not shown.`)]
        : body(c.text, c.mime, c.truncated ? `Showing the first ${bytesLabel(c.text.length)} of ${bytesLabel(c.truncated)}.` : undefined)
      : [h("p", { class: "har-hint" }, "The file does not include this response's body. Chrome leaves bodies out unless you export with content.")];
    side.replaceChildren(...nodes(
      h("h3", { class: "har-url data" }, d.url),
      dl([
        ["Status", `${d.status <= 0 ? "failed" : d.status} ${d.statusText}`.trim()],
        ["Method", d.method],
        ...(d.httpVersion ? ([["Protocol", d.httpVersion]] as [string, string][]) : []),
        ...(d.serverIP ? ([["Remote address", d.serverIP]] as [string, string][]) : []),
        ["Started", d.started],
        ["Time", ms(d.time)],
      ]),
      section("Timing", timing),
      pairs("Request headers", d.requestHeaders),
      pairs("Query", d.query),
      d.post.text || d.post.params.length ? section("Request body", ...(d.post.params.length ? [pairs("Form fields", d.post.params)] : body(d.post.text, d.post.mime))) : null,
      pairs("Response headers", d.responseHeaders),
      section("Response body", ...resBody),
    ));
  }

  // ---------- sanitising ----------
  async function findCredentials() {
    if (!source) return;
    const r = await op("har.scan", {}, side);
    if (!r) return;
    if (!r.ok) {
      side.replaceChildren(h("p", { class: "har-hint" }, r.error.message));
      return;
    }
    items = (r.view as { items: typeof items }).items;
    const list = items!;
    const saveStatus = h("div", { class: "har-saved", role: "status" });
    const save = button("Save sanitised HAR", () => void saveSanitised(saveStatus), "btn primary");
    const path = (i: number) => all[i] ? `${all[i].host}${all[i].path}` : "elsewhere in the file";
    side.replaceChildren(...nodes(
      h("h3", { class: "har-title" }, list.length ? `${list.length} item${list.length > 1 ? "s" : ""} to remove` : "Nothing found by these rules"),
      h("p", { class: "har-warn" }, "Review this list before you share the file. These are pattern rules: they miss passwords in oddly named fields, personal data in responses and anything they do not know. Saving replaces each value below with [REDACTED] and keeps everything else."),
      ...(r.notes ?? []).map((n) => h("p", { class: "har-hint" }, n)),
      ...(r.warnings ?? []).map((n) => h("p", { class: "har-hint warn" }, n)),
      h("div", { class: "kit-row har-save" }, save, button("Back to requests", () => (selected >= 0 ? select(selected) : side.replaceChildren(h("p", { class: "har-hint" }, "Select a request to see its headers, body and timings."))), "btn quiet")),
      saveStatus,
      list.length
        ? h("div", { class: "har-items-wrap" }, h("table", { class: "kit-table har-items" },
            h("caption", { class: "sr-only" }, "Values that will be replaced"),
            h("thead", {}, h("tr", {}, ...["Request", "Item", "Value"].map((c) => h("th", { scope: "col" }, c)))),
            h("tbody", {}, ...list.map((it) => h("tr", {},
              h("td", {}, it.entry >= 0 ? h("button", { type: "button", class: "har-link", title: path(it.entry), onclick: () => select(it.entry) }, `#${it.entry + 1}`) : "–"),
              h("td", {}, it.name ? h("code", { class: "har-iname" }, it.name) : null, h("span", { class: "har-rule" }, `${it.where} · ${it.rule}`)),
              h("td", { class: "data har-prev" }, it.preview),
            ))),
          ))
        : null,
    ));
    side.focus();
  }

  async function saveSanitised(where: HTMLElement) {
    const r = await op("har.sanitise", {}, where);
    if (!r) return;
    if (!r.ok) return renderStatus(where, r);
    const base = fileName.textContent?.split(",")[0].replace(/\.har$/i, "") || "file";
    download(r.out, `${base}.sanitised.har`);
    where.replaceChildren(h("span", {}, `Saved ${base}.sanitised.har with ${r.stats?.[0]?.[1] ?? 0} values replaced.`));
    announce("Sanitised HAR saved.");
  }

  const saved = store.loadInput(tool.id);
  if (saved) {
    paste.area.value = saved;
    void load(saved, "pasted.har");
  }
}
