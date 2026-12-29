import type { BenchApi } from "../app/workbench";
import type { RegexView } from "../ops/regex";
import type { Opts, Result } from "../core/types";
import { copyText, announce, debounce, h, sampleBtn, section, table } from "../app/kit";
import { renderStatus } from "../app/workbench";

const SAMPLE = { pattern: String.raw`INV-(?<year>\d{4})-(?<num>\d{4})`, flags: "g", replacement: "$<num>/$<year>" };
const HIGHLIGHT_LIMIT = 200_000;

export default function mount({ tool, runner, view, readOpts, onOptions }: BenchApi) {
  const field = (id: string, label: string, attrs: Record<string, string>) => {
    const input = h("input", { id, type: "text", class: "data", spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", ...attrs });
    input.addEventListener("input", () => schedule());
    return { input, label: h("label", { for: id }, label) };
  };
  const pattern = field("rx-pattern", "Pattern", { placeholder: String.raw`\b\w+@\w+\.\w+\b`, "aria-describedby": "rx-err" });
  const err = h("p", { id: "rx-err", class: "field-err regex-err" });
  const flags = field("rx-flags", "Flags", { value: "g", placeholder: "gimsuvyd", size: "6", maxlength: "8", "aria-describedby": "rx-flags-help" });
  const repl = field("rx-repl", "Replace with", { placeholder: "$1, $<name>, $& (optional)" });
  const text = h("textarea", { id: "rx-text", class: "data", spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", placeholder: "Text to search" });
  text.addEventListener("input", () => schedule());

  const head = h("div", { class: "regex-inputs" },
    h("div", { class: "regex-pattern" },
      h("div", { class: "regex-cell grow" }, pattern.label, h("div", { class: "regex-slashes" }, h("span", { "aria-hidden": "true" }, "/"), pattern.input, h("span", { "aria-hidden": "true" }, "/"))),
      h("div", { class: "regex-cell" }, flags.label, flags.input),
    ),
    err,
    h("p", { id: "rx-flags-help", class: "regex-help" }, "g all matches, i ignore case, m ^ and $ per line, s dot matches newlines, u or v Unicode, y sticky, d indices"),
    h("div", { class: "regex-cell" }, repl.label, repl.input),
  );
  const inPane = h("section", { class: "pane" },
    h("div", { class: "pane-head" }, h("label", { class: "title", for: "rx-text" }, tool.inputLabel ?? "Test text"), sampleBtn(() => {
      pattern.input.value = SAMPLE.pattern;
      flags.input.value = SAMPLE.flags;
      repl.input.value = SAMPLE.replacement;
      text.value = tool.sample;
      void run();
    })),
    head,
    h("div", { class: "pane-body" }, text),
  );

  const marked = h("pre", { class: "out regex-marked", tabindex: "0", "aria-labelledby": "rx-marked-h" });
  const matchesBox = h("div", {});
  const replaced = h("pre", { class: "out regex-replaced", tabindex: "0", "aria-labelledby": "rx-repl-h" });
  const copyRepl = h("button", { class: "btn", type: "button", onclick: () => (replaced.textContent ? copyText(replaced.textContent, copyRepl, announce) : announce("Nothing to copy yet.")) }, "Copy");
  const replSection = h("section", { class: "kit-section", hidden: true }, h("div", { class: "regex-sub" }, h("h3", { id: "rx-repl-h" }, "After replace"), copyRepl), replaced);
  const status = h("div", { class: "status", role: "status" });
  const body = h("div", { class: "kit-scroll regex-body" },
    h("section", { class: "kit-section" }, h("h3", { id: "rx-marked-h" }, "Matches in the text"), marked),
    replSection,
    matchesBox,
  );
  const outPane = h("section", { class: "pane", "aria-labelledby": "rx-out" }, h("div", { class: "pane-head" }, h("h2", { id: "rx-out" }, "Result")), body, status);
  view.append(h("div", { class: "kit-cols" }, inPane, outPane));

  let busy = 0;
  function empty(msg: string) {
    marked.replaceChildren(h("span", { class: "empty" }, msg));
    matchesBox.replaceChildren();
    replSection.hidden = true;
    status.replaceChildren();
  }

  async function run() {
    if (!pattern.input.value) {
      runner.cancel();
      return empty("Type a pattern and some text, or press Sample.");
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Working…"), h("button", { class: "btn quiet", type: "button", onclick: () => { runner.cancel(); clearTimeout(busy); status.replaceChildren(h("span", {}, "Cancelled.")); } }, "Cancel")), 150);
    const opts: Opts = { ...readOpts(), pattern: pattern.input.value, flags: flags.input.value, replacement: repl.input.value };
    const subject = text.value;
    const r = await runner.run("regex.test", subject, opts, { timeout: 2000, strict: opts.flavor !== "re2" } /* RE2 runs in linear time; its first run may download re2js */);
    clearTimeout(busy);
    if (r === null) return;
    show(r, subject, opts.flavor === "re2");
  }

  function show(r: Result, subject: string, re2: boolean) {
    // A bad pattern is reported next to the pattern, and the result pane says where to look.
    const bad = !r.ok && r.error.hint !== "timeout" && r.error.hint !== "retry" && !r.error.bug;
    pattern.input.setAttribute("aria-invalid", String(bad));
    err.replaceChildren();
    body.classList.toggle("regex-stale", !r.ok && !bad);
    if (bad) {
      renderStatus(err, r);
      status.replaceChildren();
      marked.replaceChildren(h("span", { class: "empty" }, "No matches: fix the pattern first. The problem is shown under it."));
      matchesBox.replaceChildren();
      replSection.hidden = true;
      return;
    }
    if (!r.ok && r.error.hint === "timeout") {
      status.replaceChildren(h("span", { class: "err" }, `Stopped after 2 seconds: the pattern was still running. Nested quantifiers such as (a+)+ are the usual cause${re2 ? "." : "; RE2 cannot take this long, so try that flavour to check the pattern."}`));
      return;
    }
    renderStatus(status, r);
    if (!r.ok) return;
    const v = r.view as RegexView;
    paintMatches(subject, v);
    replSection.hidden = v.replaced === undefined;
    replaced.textContent = v.replaced ?? "";
    if (!v.matches.length) {
      matchesBox.replaceChildren(h("p", { class: "regex-none" }, subject ? "No match." : "Type some text to search."));
      return;
    }
    const groupCols = Array.from({ length: v.groupCount }, (_, k) => v.matches[0].groups[k]?.name ?? `Group ${k + 1}`);
    const rows = v.matches.map((m, i) => [String(i + 1), `${m.start}–${m.end}`, show0(m.text), ...m.groups.map((g) => (g.text === null ? h("span", { class: "regex-unset" }, "not set") : show0(g.text)))]);
    matchesBox.replaceChildren(section(`${v.total.toLocaleString("en-US")} match${v.total === 1 ? "" : "es"}`, h("div", { class: "regex-table" }, table(["#", "Position", "Match", ...groupCols], rows, { caption: "Matches and capture groups", mono: [2, ...groupCols.map((_, k) => k + 3)] }))));
  }

  const show0 = (s: string) => (s === "" ? h("span", { class: "regex-unset" }, "empty") : s);

  function paintMatches(subject: string, v: RegexView) {
    if (!subject) return marked.replaceChildren(h("span", { class: "empty" }, "Type some text to search."));
    if (subject.length > HIGHLIGHT_LIMIT) return marked.replaceChildren(subject);
    const parts: Node[] = [];
    let at = 0;
    v.matches.forEach((m, i) => {
      if (m.start > at) parts.push(document.createTextNode(subject.slice(at, m.start)));
      parts.push(h("mark", { class: m.start === m.end ? "regex-empty" : i % 2 ? "alt" : undefined, title: `Match ${i + 1}` }, subject.slice(m.start, m.end)));
      at = Math.max(at, m.end);
    });
    if (at < subject.length) parts.push(document.createTextNode(subject.slice(at)));
    marked.replaceChildren(...parts);
  }

  const schedule = debounce(() => void run(), 150);
  onOptions(schedule);
  empty("Type a pattern and some text, or press Sample.");
}
