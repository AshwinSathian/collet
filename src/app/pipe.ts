import { applies, type Control } from "../core/tool";
import type { Opts, Result } from "../core/types";
import { bytesLabel } from "../core/types";
import { Runner } from "../engine/client";
import { paint } from "./highlight";
import { renderStatusLite } from "./status";
import { encode, cleanOptions, decode, MAX_LINK } from "./share";
import { redact, scan } from "../detect/secrets";
import { $, activated, announce, copyText, h } from "./ui";
import { register } from "./actions";

interface OpTool { id: string; name: string; modes: { id: string; label: string; op: string; cost?: string }[]; options: Control[]; secondInput?: { id: string; label: string; secret: boolean } }
interface Step { tool: OpTool; mode: string; values: Record<string, string | number | boolean>; el?: HTMLLIElement; out?: HTMLPreElement; status?: HTMLElement }

const input = $<HTMLTextAreaElement>("pipe-input")!;
const list = $<HTMLOListElement>("steps")!;
const status = $("pipe-status")!;
const runner = new Runner();
let tools: OpTool[] = [];
let steps: Step[] = [];

const loaded = fetch("/ops.json").then((r) => r.json() as Promise<OpTool[]>).then((t) => (tools = t));

function defaults(t: OpTool) {
  const v: Record<string, string | number | boolean> = {};
  for (const c of t.options) v[c.id] = c.default;
  if (t.secondInput) v[t.secondInput.id] = "";
  return v;
}

function add(id: string, mode?: string, values?: Record<string, string | number | boolean>) {
  const t = tools.find((x) => x.id === id);
  if (!t) return;
  steps.push({ tool: t, mode: mode && t.modes.some((m) => m.id === mode) ? mode : t.modes[0].id, values: { ...defaults(t), ...values } });
  render();
}

function control(s: Step, c: Control) {
  const mode = s.mode;
  if (!applies(c, { ...s.values, mode })) return null;
  // Other options may depend on this one, so redraw the steps when it changes.
  const drives = s.tool.options.some((x) => x.when && c.id in x.when);
  const set = (v: string | number | boolean) => ((s.values[c.id] = v), drives && render());
  if (c.type === "toggle") {
    const el = h("input", { type: "checkbox", checked: s.values[c.id] === true, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) });
    return h("label", { class: "opt" }, el, h("span", {}, c.label));
  }
  if (c.type === "select") {
    const sel = h("select", { onchange: (e: Event) => set((e.target as HTMLSelectElement).value) }, ...c.choices!.map(([v, l]) => h("option", { value: v, selected: v === s.values[c.id] }, l)));
    return h("label", { class: "opt" }, h("span", {}, c.label), sel);
  }
  const inp = h("input", { type: c.type === "number" ? "number" : c.secret ? "password" : "text", value: String(s.values[c.id] ?? ""), min: c.min, max: c.max, autocomplete: "off", spellcheck: "false",
    oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value; set(c.type === "number" ? Number(v) : v); } });
  return h("label", { class: "opt" }, h("span", {}, c.label), inp);
}

function render() {
  list.replaceChildren(
    ...steps.map((s, i) => {
      const modeSel = s.tool.modes.length > 1
        ? h("label", { class: "opt" }, h("span", {}, "Mode"), h("select", { onchange: (e: Event) => { s.mode = (e.target as HTMLSelectElement).value; render(); } }, ...s.tool.modes.map((m) => h("option", { value: m.id, selected: m.id === s.mode }, m.label))))
        : null;
      const second = s.tool.secondInput
        ? h("label", { class: "opt" }, h("span", {}, s.tool.secondInput.label), h("input", { type: s.tool.secondInput.secret ? "password" : "text", value: String(s.values[s.tool.secondInput.id] ?? ""), autocomplete: "off", spellcheck: "false", oninput: (e: Event) => (s.values[s.tool.secondInput!.id] = (e.target as HTMLInputElement).value) }))
        : null;
      s.out = h("pre", { class: "out", tabindex: "0", "aria-label": `Output of step ${i + 1}` });
      s.status = h("div", { class: "status", role: "status" });
      s.el = h("li", { class: "step" },
        h("div", { class: "step-head" },
          h("strong", {}, `${i + 1}. ${s.tool.name}`),
          h("div", { class: "opts" }, modeSel, ...s.tool.options.map((c) => control(s, c)), second),
          h("div", { class: "step-move" },
            h("button", { class: "btn quiet", type: "button", "aria-label": `Move step ${i + 1} up`, disabled: i === 0, onclick: () => move(i, -1) }, "↑"),
            h("button", { class: "btn quiet", type: "button", "aria-label": `Move step ${i + 1} down`, disabled: i === steps.length - 1, onclick: () => move(i, 1) }, "↓"),
            h("button", { class: "btn quiet", type: "button", "aria-label": `Remove step ${i + 1}`, onclick: () => remove(i) }, "Remove")),
        ),
        s.out, s.status);
      return s.el;
    }),
  );
  if (!steps.length) list.append(h("li", { class: "step empty muted" }, "No steps yet. Add one, such as Base64 decode or JSON format."));
}

function move(i: number, d: number) {
  const [s] = steps.splice(i, 1);
  steps.splice(i + d, 0, s);
  render();
  // Keep focus on the step: on the same arrow, or on the other one once the step reaches an end.
  const btns = list.querySelectorAll<HTMLButtonElement>(".step-move button");
  const up = btns[(i + d) * 3], down = btns[(i + d) * 3 + 1];
  const same = d < 0 ? up : down;
  (same.disabled ? (d < 0 ? down : up) : same)?.focus();
}
function remove(i: number) {
  const [s] = steps.splice(i, 1);
  render();
  list.querySelector(".step.empty")?.remove();
  // The removed step leaves a line in its place with Undo, so a slip costs one click.
  const undo = h("button", { class: "btn quiet", type: "button", onclick: () => {
    steps.splice(i, 0, s);
    render();
    list.querySelectorAll<HTMLButtonElement>(".step-move button")[i * 3 + 2]?.focus();
  } }, "Undo");
  list.children[i] ? list.children[i].before(h("li", { class: "step muted" }, `Step ${i + 1} (${s.tool.name}) removed. `, undo)) : list.append(h("li", { class: "step muted" }, `Step ${i + 1} (${s.tool.name}) removed. `, undo));
  undo.focus();
}

async function run() {
  if (!steps.length) return announce("Add a step first.");
  let data: string | Uint8Array = input.value;
  status.replaceChildren("Running… ", h("button", { class: "btn quiet", type: "button", onclick: () => { runner.cancel(); status.textContent = "Cancelled."; } }, "Cancel"));
  for (const [i, s] of steps.entries()) {
    const m = s.tool.modes.find((x) => x.id === s.mode)!;
    const started = performance.now();
    // A step that runs as you type in its own tool gets a time limit here too, so a link with a runaway regex cannot hang the worker.
    const r: Result | null = await runner.run(m.op, data, { ...s.values, mode: s.mode } as Opts, { timeout: m.cost === "run" ? 0 : 10_000, strict: m.op.startsWith("regex.") && s.values.flavor !== "re2" });
    if (!r) return;
    renderStatusLite(s.status!, r, performance.now() - started);
    if (!r.ok) {
      s.out!.replaceChildren();
      status.textContent = `Stopped at step ${i + 1}.`;
      for (const later of steps.slice(i + 1)) { later.out!.replaceChildren(); later.status!.replaceChildren(); }
      return;
    }
    data = r.out;
    const last = i === steps.length - 1;
    if (typeof data === "string") paint(s.out!, last ? data.slice(0, 2_000_000) : data.slice(0, 2000) + (data.length > 2000 ? "\n…" : ""), r.lang);
    else paint(s.out!, `${bytesLabel(data.length)} of binary data`);
  }
  status.textContent = `Done: ${steps.length} step${steps.length > 1 ? "s" : ""}.`;
}

async function share() {
  const p = steps.map((s) => {
    const dropped: string[] = [];
    const o = cleanOptions([...s.tool.options, ...(s.tool.secondInput && !s.tool.secondInput.secret ? [{ id: s.tool.secondInput.id, label: "", type: "text", default: "" } as Control] : [])], s.values, dropped);
    return { op: `${s.tool.id}:${s.mode}`, o };
  });
  const withInput = input.value && confirmInput();
  const secrets = withInput && scan(input.value).length > 0;
  const i = withInput ? (secrets ? redact(input.value) : input.value) : undefined;
  const url = `${location.origin}/pipe#p=${await encode({ v: 1, p, ...(i !== undefined ? { i } : {}) })}`;
  if (url.length > MAX_LINK) return announce("The link would be too long. Leave the input out, or share it as a file.");
  if ((await copyText(url, $("pipe-share"), announce)) && secrets) announce("Link copied. Values in the input that look like secrets were replaced with [REDACTED].");
}
const confirmInput = () => (document.getElementById("pipe-share-input") as HTMLInputElement | null)?.checked ?? false;

async function arrive() {
  const hash = location.hash;
  const start = /^#start=([a-z0-9-]+)$/.exec(hash);
  if (start) {
    add(start[1]);
    history.replaceState(null, "", "/pipe");
    return;
  }
  const m = /^#p=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!m) return;
  history.replaceState(null, "", "/pipe");
  try {
    const st = (await decode(m[1])) as { v: number; p: { op: string; o?: unknown }[]; i?: string };
    if (st.v !== 1 || !Array.isArray(st.p)) throw new Error();
    for (const x of st.p.slice(0, 20)) {
      const [id, mode] = String(x.op).split(":");
      const t = tools.find((y) => y.id === id);
      if (!t) continue;
      const dropped: string[] = [];
      add(id, mode, cleanOptions([...t.options, ...(t.secondInput && !t.secondInput.secret ? [{ id: t.secondInput.id, label: "", type: "text", default: "" } as Control] : [])], x.o, dropped));
    }
    if (typeof st.i === "string") input.value = st.i;
    status.textContent = "Loaded from a link. Check the steps and input, then press Run.";
  } catch {
    status.textContent = "This link is damaged or incomplete, so nothing from it was loaded.";
  }
}

$("add-step")!.addEventListener("click", async () => {
  await loaded;
  const pal = await import("./palette");
  void pal.open("", (id) => {
    add(id);
    list.querySelector<HTMLElement>(".step:last-child select, .step:last-child input")?.focus();
  });
});
$("pipe-run")!.addEventListener("click", () => void run());
$("pipe-share")!.insertAdjacentElement("beforebegin", h("label", { class: "opt share-btn" }, h("input", { type: "checkbox", id: "pipe-share-input" }), h("span", {}, "Include input in link")));
$("pipe-share")!.classList.remove("share-btn");
$("pipe-share")!.addEventListener("click", () => void share());
$("pipe-sample")!.addEventListener("click", async () => {
  await loaded;
  const before = { steps, text: input.value };
  steps = [];
  input.value = "H4sIAAAAAAAAE6tWKi1OLVKyqlbKS8xNVbJSckxJVNJRKsrPSS1WsopWSkzJzcxT0lFKSS1Tiq3VUcrPVrIqKSpNrQUADgAiODkAAAA=";
  add("base64", "decode");
  add("compress", "decompress");
  add("jq", undefined, { filter: ".user.name" });
  await run();
  if (before.steps.length || before.text)
    status.append(" ", h("button", { class: "btn quiet", type: "button", onclick: () => {
      steps = before.steps;
      input.value = before.text;
      render();
      status.textContent = "Your steps and input are back.";
    } }, "Undo sample"));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    void run();
  }
});
register({ id: "pipe-run", label: "Run the pipeline", run }, { id: "pipe-share", label: "Copy a link to this pipeline", run: share });

activated().then(async () => {
  await loaded;
  await arrive();
  render();
});
