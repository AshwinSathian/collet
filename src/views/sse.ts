import type { BenchApi } from "../app/workbench";
import { renderStatus, store } from "../app/workbench";
import { announce, button, copyText, debounce, dl, h, paint, sampleBtn, section, textPane } from "../app/kit";
import type { LlmResult, Parsed } from "../ops/sse";
import "../styles/views/sse.css";

const ROWS = 1000;

export default function mount({ tool, runner, view }: BenchApi) {
  const file = h("input", { type: "file", accept: tool.accept, hidden: true });
  const input = textPane({
    label: "Event stream",
    placeholder: "event: message\ndata: {\"text\": \"hi\"}\n\ndata: …",
    onInput: () => schedule(),
    actions: [
      sampleBtn(() => {
        input.area.value = tool.sample;
        schedule();
        input.area.focus();
        input.area.setSelectionRange(0, 0);
        input.area.scrollTop = 0;
      }),
      button("Open file", () => file.click(), "btn quiet"),
      file,
    ],
  });
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    input.area.value = await f.text();
    file.value = "";
    void run();
  });
  input.area.addEventListener("dragover", (e) => e.preventDefault());
  input.area.addEventListener("drop", async (e) => {
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    input.area.value = await f.text();
    void run();
  });

  const body = h("div", { class: "se-body", tabindex: "0", "aria-label": "Events" });
  const status = h("div", { class: "status", role: "status" });
  let joined = "";
  const copy = button("Copy text", () => (joined ? copyText(joined, copy, announce) : announce("No joined text to copy.")), "btn quiet");
  copy.hidden = true;
  view.append(h("div", { class: "kit-cols se" }, input.el, h("section", { class: "pane se-out", "aria-labelledby": "se-title" }, h("div", { class: "pane-head" }, h("h2", { id: "se-title" }, "Events"), copy), body, status)));

  let shown = false;
  const empty = () => {
    shown = false;
    joined = "";
    copy.hidden = true;
    body.replaceChildren(h("p", { class: "se-empty" }, "Paste the raw body of a text/event-stream response (for example from curl -N), or open a saved one. Events appear here; streamed model output is joined into text."));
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
    const r = await runner.run("sse.parse", text, {}, { timeout: 10_000 });
    clearTimeout(busy);
    if (!r) return;
    if (!r.ok) {
      body.classList.toggle("stale", shown);
      if (!shown) body.replaceChildren(h("p", { class: "se-empty" }, "No result yet: fix the input first."));
      renderStatus(input.status, r);
      status.replaceChildren();
      return;
    }
    shown = true;
    body.classList.remove("stale");
    input.status.replaceChildren();
    render(r.view as Parsed & { llm: LlmResult | null });
    renderStatus(status, r, performance.now() - t0);
  }
  const schedule = debounce(run, 150);

  function render(v: Parsed & { llm: LlmResult | null }) {
    const parts: Node[] = [];
    const llm = v.llm;
    joined = llm?.text ?? "";
    copy.hidden = !llm;
    if (llm) {
      const meta = [llm.model, llm.stop ? `stopped: ${llm.stop}` : "", `${llm.deltas} deltas joined`].filter(Boolean).join(" · ");
      const text = h("pre", { class: "se-text", tabindex: "0", "aria-label": "Joined text" });
      if (llm.text) text.textContent = llm.text;
      else text.append(h("span", { class: "muted" }, "No text deltas in this stream."));
      parts.push(h("div", { class: "se-llm" }, h("p", { class: "se-format" }, h("strong", {}, `Recognised: ${llm.format}`), meta ? h("span", { class: "muted" }, ` ${meta}`) : null), text));
      if (llm.usage) {
        const u = llm.usage;
        const rows: [string, string][] = [];
        const add = (k: string, n?: number) => n !== undefined && rows.push([k, n.toLocaleString("en")]);
        add("Input tokens", u.input);
        add("Output tokens", u.output);
        add("Reasoning tokens", u.reasoning);
        add("Cache read", u.cacheRead);
        add("Cache write", u.cacheWrite);
        add("Total", u.total);
        parts.push(section("Token usage, as the API reported it", dl(rows)));
      } else parts.push(h("p", { class: "se-note" }, "The stream reports no token usage."));
      if (llm.tools.length) {
        parts.push(section("Tool calls", ...llm.tools.map((t) => {
          const pre = h("pre", { class: "se-json" });
          let args = t.args;
          try {
            args = JSON.stringify(JSON.parse(t.args), null, 2);
          } catch {
            /* partial JSON: shown as streamed */
          }
          paint(pre, args, "json");
          return h("div", { class: "se-tool" }, h("code", {}, t.name), pre);
        })));
      }
      if (llm.thinking) parts.push(h("details", { class: "se-think" }, h("summary", {}, `Reasoning text (${llm.thinking.length.toLocaleString("en")} characters)`), h("pre", { class: "se-text" }, llm.thinking)));
    } else parts.push(h("p", { class: "se-format muted" }, "No model API format recognised; showing the events as sent."));

    const shownRows = v.events.slice(0, ROWS);
    const ids = v.events.some((e) => e.id);
    const table = h("table", { class: `kit-table se-table${ids ? "" : " no-id"}` },
      h("caption", { class: "sr-only" }, "Events in order"),
      h("thead", {}, h("tr", {}, ...["#", "Line", "Event", "ID", "Data"].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, ...shownRows.map((e, i) => {
        let data: Node | string = e.data;
        if (e.json !== undefined) {
          const pre = h("pre", { class: "se-json" });
          paint(pre, JSON.stringify(e.json, null, 2), "json");
          data = h("details", {}, h("summary", { class: "data" }, e.data.length > 300 ? e.data.slice(0, 300) + "…" : e.data), pre);
        }
        return h("tr", { class: e.incomplete ? "se-incomplete" : undefined },
          h("td", { class: "data" }, String(i + 1)),
          h("td", { class: "data" }, String(e.line)),
          h("td", { class: "data" }, e.type, e.incomplete ? h("span", { class: "badge warn" }, "no blank line after") : null),
          h("td", { class: "data" }, e.id),
          h("td", { class: "data se-data" }, data),
        );
      })),
    );
    parts.push(section(`Events (${v.events.length.toLocaleString("en")})`, h("div", { class: "se-scroll" }, table), v.events.length > ROWS ? h("p", { class: "se-note" }, `Showing the first ${ROWS} of ${v.events.length.toLocaleString("en")} events. The joined text above uses all of them.`) : null));
    body.replaceChildren(...parts);
  }

  const saved = store.loadInput(tool.id);
  if (saved) {
    input.area.value = saved;
    void run();
  } else empty();
}
