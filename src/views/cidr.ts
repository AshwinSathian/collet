import type { BenchApi } from "../app/workbench";
import type { CidrView } from "../ops/cidr";
import type { Result } from "../core/types";
import { debounce, dl, h, sampleBtn, section, table, textPane } from "../app/kit";
import { renderStatus } from "../app/workbench";

export default function mount({ tool, runner, view, readOpts, onOptions }: BenchApi) {
  const input = textPane({ label: tool.inputLabel ?? "Block", placeholder: "10.0.0.0/8, 2001:db8::/32 or 192.168.1.0 255.255.255.0", rows: 3, onInput: () => schedule(), actions: [sampleBtn(() => { input.area.value = tool.sample; void run(); })] });
  const body = h("div", { class: "kit-scroll cidr-body", tabindex: "0", "aria-labelledby": "cidr-out" });
  const status = h("div", { class: "status", role: "status" });
  const result = h("section", { class: "pane", "aria-labelledby": "cidr-out" }, h("div", { class: "pane-head" }, h("h2", { id: "cidr-out" }, "Result")), body, status);
  view.append(h("div", { class: "kit-cols" }, input.el, result));

  let busy = 0;
  const empty = () => body.replaceChildren(h("p", { class: "cidr-msg" }, "Type a block such as 10.0.0.0/8 or 2001:db8::/32, or press Sample."));

  async function run() {
    const text = input.area.value;
    if (!text.trim()) {
      runner.cancel();
      empty();
      status.replaceChildren();
      return;
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => status.replaceChildren(h("span", {}, "Working…")), 150);
    const r = await runner.run("cidr.calc", text, readOpts(), { timeout: 5000 });
    clearTimeout(busy);
    if (r === null) return;
    show(r);
  }

  function show(r: Result) {
    input.area.setAttribute("aria-invalid", String(!r.ok));
    renderStatus(r.ok ? status : input.status, r);
    (r.ok ? input.status : status).replaceChildren();
    if (!r.ok) {
      body.classList.add("stale");
      status.replaceChildren(h("span", {}, "Out of date: fix the block first. The problem is shown under it."));
      return;
    }
    body.classList.remove("stale");
    const v = r.view as CidrView;
    const parts: Node[] = [dl(v.rows)];
    if (v.check) parts.push(section("Address test", h("p", { class: "cidr-msg" }, h("span", { class: v.check.inside ? "badge good" : "badge bad" }, v.check.inside ? "Inside" : "Outside"), " ", v.check.text)));
    parts.push(section("Reserved ranges", v.special.length
      ? table(["Range", "Use", "Reference", "Relation"], v.special.map((s) => [s.cidr, s.name, s.ref, s.relation === "inside" ? "this block is inside it" : "inside this block"]), { caption: "Special-purpose ranges", mono: [0] })
      : h("p", { class: "cidr-msg" }, `Not in any special-purpose IPv${v.family} range: ${v.family === 4 ? "public address space" : "global unicast or unassigned"}.`)));
    if (v.subnets) parts.push(section(`Subnets (/${v.subnets.prefix}, ${v.subnets.total} in all)`, table(["#", "Subnet"], v.subnets.shown.map((s, i) => [String(i + 1), s]), { caption: "Subnets", mono: [1] })));
    body.replaceChildren(...parts);
  }

  const schedule = debounce(() => void run(), 120);
  onOptions(schedule);
  empty();
}
