import type { BenchApi } from "../app/workbench";
import type { CronView } from "../ops/cron";
import type { Result } from "../core/types";
import { debounce, h, sampleBtn, section, table, textPane } from "../app/kit";
import { renderStatus } from "../app/workbench";

const EXAMPLES: [string, string][] = [
  ["*/5 * * * *", "every 5 minutes"],
  ["0 9 * * 1-5", "weekdays at 9"],
  ["0 0 1 * *", "monthly"],
  ["0 0 12 ? * MON#1", "Quartz: first Monday"],
  ["cron(0 18 ? * FRI *)", "AWS: Fridays 18:00"],
];

export default function mount({ tool, runner, view, readOpts, onOptions }: BenchApi) {
  const input = textPane({ label: tool.inputLabel ?? "Cron expression", placeholder: "*/15 9-17 * * 1-5", rows: 2, onInput: () => schedule(), actions: [sampleBtn(() => set(tool.sample))] });
  input.area.classList.add("cron-input");
  const examples = h("div", { class: "cron-examples" }, h("span", {}, "Examples:"), ...EXAMPLES.map(([e, label]) => h("button", { class: "btn quiet", type: "button", title: label, onclick: () => set(e) }, h("code", {}, e))));
  input.el.querySelector(".pane-body")!.after(examples);

  const reading = h("p", { class: "cron-reading", "aria-live": "polite" });
  const body = h("div", { class: "kit-scroll cron-body" });
  const status = h("div", { class: "status", role: "status" });
  const result = h("section", { class: "pane", "aria-labelledby": "cron-out" }, h("div", { class: "pane-head" }, h("h2", { id: "cron-out" }, "Reading and next runs")), reading, body, status);
  view.append(h("div", { class: "kit-cols cron-cols" }, input.el, result));

  function set(v: string) {
    input.area.value = v;
    void run();
  }

  let busy = 0;
  function empty() {
    reading.replaceChildren(h("span", { class: "cron-muted" }, "Type a cron expression, or pick an example."));
    body.replaceChildren();
    status.replaceChildren();
  }

  async function run() {
    const text = input.area.value;
    if (!text.trim()) {
      runner.cancel();
      return empty();
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Working…")), 150);
    const r = await runner.run("cron.explain", text, readOpts(), { timeout: 5000 });
    clearTimeout(busy);
    if (r === null) return;
    show(r);
  }

  function show(r: Result) {
    result.classList.toggle("cron-stale", !r.ok);
    input.area.setAttribute("aria-invalid", String(!r.ok));
    // The error sits under the expression, which names it as its description; the result pane points there.
    renderStatus(r.ok ? status : input.status, r);
    (r.ok ? input.status : status).replaceChildren();
    if (!r.ok) return reading.replaceChildren(h("span", { class: "cron-muted" }, "No reading: fix the expression first. The problem is shown under it."));
    const v = r.view as CronView;
    reading.replaceChildren(v.reading);
    const runs = v.runs.map((x, i) => [
      String(i + 1),
      `${x.local} ${x.offset}`,
      x.utc,
      x.rel,
      x.flag ? h("span", { class: "badge warn", title: x.flag === "gap" ? "This wall-clock time does not exist on this day" : "This wall-clock time happens twice on this day" }, x.flag === "gap" ? "DST gap: shown after the jump" : "DST overlap: first of two") : "",
    ]);
    body.replaceChildren(
      h("p", { class: "cron-meta" }, h("span", { class: "badge" }, v.dialectName), ` ${v.why}.`, v.expanded ? ` Expands to ${v.expanded}.` : ""),
      section("Next runs", runs.length ? table(["#", v.zone, "UTC", "From now", "Note"], runs, { caption: "Next run times", mono: [1, 2] }) : h("p", { class: "cron-meta" }, "No upcoming runs.")),
      section("Fields", table(["Field", "Value", "Meaning"], v.fields.map(([a, b, c]) => [a, b, c]), { caption: "Fields", mono: [1] })),
    );
  }

  const schedule = debounce(() => void run(), 150);
  onOptions(schedule);
  empty();
}
