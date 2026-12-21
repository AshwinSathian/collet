import type { BenchApi } from "../app/workbench";
import { renderStatus, store } from "../app/workbench";
import { announce, button, copyText, debounce, h, sampleBtn, section, textPane } from "../app/kit";
import type { Flag, HeadersView } from "../ops/headers";
import "../styles/views/headers.css";

const LABEL = { bad: "Problem", warn: "Check", info: "Note" } as const;

const flags = (fs: Flag[]) =>
  fs.length ? h("ul", { class: "hd-flags" }, ...fs.map((f) => h("li", { class: f.level }, h("span", { class: `badge ${f.level === "info" ? "" : f.level === "bad" ? "bad" : "warn"}` }, LABEL[f.level]), " ", f.text))) : null;

export default function mount({ tool, runner, view }: BenchApi) {
  const input = textPane({
    label: "Headers",
    placeholder: "HTTP/2 200\ncontent-type: text/html\ncache-control: max-age=600\n…",
    onInput: () => schedule(),
    actions: [sampleBtn(() => {
      input.area.value = tool.sample;
      schedule();
      input.area.focus();
    })],
  });
  const body = h("div", { class: "hd-body", tabindex: "0", "aria-label": "Explanation" });
  const status = h("div", { class: "status", role: "status" });
  let report = "";
  const copy = button("Copy report", () => (report ? copyText(report, copy, announce) : announce("Nothing to copy yet.")), "btn quiet");
  const out = h("section", { class: "pane hd-out", "aria-labelledby": "hd-title" }, h("div", { class: "pane-head" }, h("h2", { id: "hd-title" }, "Explanation"), copy), body, status);
  view.append(h("div", { class: "kit-cols hd" }, input.el, out));

  const empty = () => {
    report = "";
    body.replaceChildren(h("p", { class: "hd-empty" }, "Paste response or request headers on the left, one “Name: value” per line. The status line is optional. Or try the sample."));
    status.replaceChildren();
    input.status.replaceChildren();
  };

  let busy = 0;
  async function run() {
    const text = input.area.value;
    store.saveInput(tool.id, text.length < 200_000 ? text : "");
    if (!text.trim()) {
      runner.cancel();
      return empty();
    }
    const t0 = performance.now();
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Working…")), 150);
    const r = await runner.run("headers.explain", text, {}, { timeout: 5000 });
    clearTimeout(busy);
    if (!r) return;
    if (!r.ok) {
      body.classList.toggle("stale", report !== "");
      if (!report) body.replaceChildren(h("p", { class: "hd-empty" }, "No result yet: fix the input first."));
      renderStatus(input.status, r);
      status.replaceChildren();
      return;
    }
    input.status.replaceChildren();
    body.classList.remove("stale");
    report = String(r.out);
    render(r.view as HeadersView);
    renderStatus(status, r, performance.now() - t0);
  }
  const schedule = debounce(run, 120);

  function render(v: HeadersView) {
    const parts: (Node | null)[] = [];
    parts.push(h("p", { class: "hd-start" }, v.start ? h("code", {}, v.start) : null, v.start ? " " : null, `${v.kind === "response" ? "Response" : "Request"} headers, ${v.headers.length}.`));

    // The serious ones first, with where they come from; details follow in each section.
    const bad: Flag[] = [
      ...v.headers.flatMap((x) => x.flags.map((f) => ({ ...f, text: `${x.name}: ${f.text}` }))),
      ...v.csp.flatMap((c) => [...c.flags.map((f) => ({ ...f, text: `CSP: ${f.text}` })), ...c.directives.flatMap((d) => d.flags.map((f) => ({ ...f, text: `CSP ${d.name}: ${f.text}` })))]),
      ...v.cookies.flatMap((c) => c.flags.map((f) => ({ ...f, text: `Cookie ${c.name}: ${f.text}` }))),
      ...v.cors.map((f) => ({ ...f, text: `CORS: ${f.text}` })),
    ].filter((f) => f.level === "bad");
    if (bad.length) parts.push(section(`Problems (${bad.length})`, flags(bad)));
    if (v.missing.length) parts.push(section("Missing (commonly recommended)", flags(v.missing)));
    for (const c of v.csp) {
      parts.push(
        section(
          c.reportOnly ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy",
          flags(c.flags),
          h("div", { class: "hd-scroll" }, h("table", { class: "kit-table" },
            h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Directive"), h("th", { scope: "col" }, "Allows"))),
            h("tbody", {}, ...c.directives.map((d) => h("tr", {},
              h("th", { scope: "row", class: "data" }, d.name),
              h("td", {},
                h("p", { class: "hd-about" }, d.about),
                d.sources.length ? h("dl", { class: "hd-src" }, ...d.sources.flatMap(([s, a]) => [h("dt", {}, h("code", {}, s)), h("dd", {}, a)])) : d.values.length ? h("p", {}, h("code", {}, d.values.join(" "))) : null,
                flags(d.flags),
              ),
            ))),
          )),
        ),
      );
    }
    if (v.cookies.length) {
      parts.push(section(`Cookies set (${v.cookies.length})`, ...v.cookies.map((c) => h("div", { class: "hd-cookie" },
        h("p", {}, h("code", {}, c.name || "(no name)"), " ", c.attrs.length ? h("span", { class: "muted" }, c.attrs.map(([k, x]) => (x ? `${k}=${x}` : k)).join("; ")) : h("span", { class: "muted" }, "no attributes")),
        h("p", { class: "hd-about" }, `Expires: ${c.expiry}.`),
        flags(c.flags),
      ))));
    }
    if (v.cors.length) parts.push(section("CORS", flags(v.cors)));
    if (v.caching.length) parts.push(section("Caching", flags(v.caching)));

    parts.push(section("Every header", h("div", { class: "hd-scroll" }, h("table", { class: "kit-table hd-all" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Header"), h("th", { scope: "col" }, "What it does"))),
      h("tbody", {}, ...v.headers.map((x) => h("tr", {},
        h("th", { scope: "row" }, h("code", {}, x.name), h("span", { class: "hd-group" }, x.group), h("span", { class: "hd-value data" }, x.value)),
        h("td", {}, x.about, flags(x.flags)),
      ))),
    ))));
    body.replaceChildren(...parts.filter((p): p is Node => p !== null));
  }

  const saved = store.loadInput(tool.id);
  if (saved) {
    input.area.value = saved;
    void run();
  } else empty();
}
