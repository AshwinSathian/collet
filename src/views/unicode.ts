import type { BenchApi } from "../app/workbench";
import { renderStatus } from "../app/workbench";
import { announce, button, copyText, debounce, dl, h, sampleBtn, section, table, textPane } from "../app/kit";
import type { Point, UnicodeView, Warning } from "../ops/unicode";
import { stripHidden } from "../ops/unicode";
import "../styles/views/unicode.css";

export default function mount(api: BenchApi) {
  const { tool, runner, view } = api;
  const op = tool.modes[0].op;
  const input = textPane({
    label: "Text",
    placeholder: "Paste text, an identifier or a line of code",
    rows: 6,
    onInput: () => schedule(),
    actions: [sampleBtn(() => setText(tool.sample)), button("Copy without hidden characters", () => copyClean(), "btn quiet")],
  });
  input.area.setAttribute("aria-describedby", "uni-status");
  const status = h("div", { class: "status", role: "status", id: "uni-status" });
  const body = h("div", { class: "kit-scroll uni-out" });
  const results = h("section", { class: "pane", "aria-labelledby": "uni-title" },
    h("div", { class: "pane-head" }, h("h2", { id: "uni-title" }, "What the text contains")),
    body,
    status,
  );
  view.append(h("div", { class: "kit-cols uni" }, input.el, results));

  let busy = 0;

  function setText(t: string) {
    input.area.value = t;
    void run();
    input.area.focus();
  }

  function empty() {
    body.replaceChildren(h("p", { class: "uni-empty" }, "Paste text on the left to see each code point, its bytes and any invisible, reordering or look-alike characters."));
    status.replaceChildren();
  }

  async function run() {
    const text = input.area.value;
    if (!text) {
      clearTimeout(busy);
      results.removeAttribute("aria-busy");
      runner.cancel();
      return empty();
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => {
      results.setAttribute("aria-busy", "true");
      status.replaceChildren(h("span", {}, "Working…"));
    }, 150);
    const started = performance.now();
    const r = await runner.run(op, text, {}, { timeout: 10_000 });
    if (r === null) return;
    clearTimeout(busy);
    results.removeAttribute("aria-busy");
    if (!r.ok) {
      body.classList.add("stale");
      renderStatus(status, r);
      return;
    }
    body.classList.remove("stale");
    render(r.view as UnicodeView);
    renderStatus(status, r, performance.now() - started);
  }
  const schedule = debounce(run, 120);

  function select(w: Warning) {
    if (w.at === undefined) return;
    input.area.focus();
    input.area.setSelectionRange(w.at, w.at + (w.len ?? 1));
  }

  function copyClean() {
    const t = input.area.value;
    if (!t) return announce("Nothing to copy yet.");
    const clean = stripHidden(t);
    void copyText(clean).then((done) => done && announce(`Copied without ${[...t].length - [...clean].length} hidden characters.`));
  }

  function render(v: UnicodeView) {
    const parts: Node[] = [];
    if (v.warnings.length) {
      parts.push(
        section(
          `Warnings (${v.warnings.length})`,
          h("ul", { class: "uni-warn" }, ...v.warnings.map((w) =>
            h("li", {},
              h("span", { class: `badge ${w.kind === "norm" || w.kind === "lines" || w.kind === "space" ? "" : "warn"}` }, LABEL[w.kind]),
              h("span", {}, w.text),
              w.at !== undefined ? button("Select", () => select(w), "btn quiet") : null,
            ),
          )),
        ),
      );
    } else parts.push(section("Warnings", h("p", { class: "uni-none" }, "None: no invisible characters, bidi controls or mixed-script words.")));

    parts.push(section("Counts", dl(v.counts)));

    parts.push(
      section("Normal forms",
        table(["Form", "Compared with your text", "Code points", ""], v.forms.map((f) => [
          f.form,
          f.same ? "Same" : "Different",
          f.points.toLocaleString("en"),
          f.same ? "" : button(`Copy ${f.form}`, () => void copyText(f.text, null, announce), "btn quiet"),
        ]), { caption: "Unicode normal forms" }),
      ),
    );

    const rows = v.points.map((p) => [
      h("span", { class: `uni-ch${p.flag ? " flag" : ""}`, title: p.flag ? FLAG_TITLE[p.flag] : undefined }, p.show),
      `U+${p.cp.toString(16).toUpperCase().padStart(4, "0")}`,
      p.name || p.cat,
      p.name ? p.cat : "",
      p.script,
      p.utf8,
      p.utf16,
    ]);
    parts.push(
      section(`Code points${v.truncated ? ` (first ${v.points.length.toLocaleString("en")}; ${v.truncated.toLocaleString("en")} more not listed)` : ""}`,
        table(["Char", "Code point", "Name", "Category", "Script", "UTF-8", "UTF-16"], rows, { caption: "Code points in the text", mono: [1, 5, 6] }),
      ),
    );
    body.replaceChildren(...parts);
  }

  empty();
}

const LABEL: Record<Warning["kind"], string> = {
  invisible: "Invisible", bidi: "Bidi", confusable: "Look-alike", mixed: "Look-alike", control: "Control", space: "Space", lone: "Surrogate", tag: "Hidden", lines: "Lines", norm: "Form",
};
const FLAG_TITLE: Record<NonNullable<Point["flag"]>, string> = {
  invisible: "Invisible", bidi: "Bidirectional control", confusable: "Looks like a Latin letter", control: "Control character", space: "Not an ordinary space", lone: "Lone surrogate", tag: "Tag character",
};
