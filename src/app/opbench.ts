import type { Data, Result } from "../core/types";
import { BUSY_AFTER, DEBOUNCE_FROM, LIVE_LIMIT, OUT_PREVIEW, readOpts, renderStatus, restoreOptions, runner, saveOptions, setOpts, syncWhen, tool } from "./workbench";
import { paint } from "./highlight";
import { $, activated, announce, copyText, download, h, loadFailed } from "./ui";
import { bytesLabel } from "../core/types";
import * as store from "./store";

// The generic two-pane workbench: input on the left, output on the right.

const input = $<HTMLTextAreaElement>("input")!;
const second = $<HTMLTextAreaElement>("second");
const out = $<HTMLPreElement>("out")!;
const inStatus = $("in-status")!;
const outStatus = $("out-status")!;
const runBtn = $<HTMLButtonElement>("run")!;
const copyBtn = $<HTMLButtonElement>("copy")!;
const saveBtn = $<HTMLButtonElement>("save")!;
const fileInput = $<HTMLInputElement>("file");
const panes = $("panes")!;
const split = $("split")!;
const mPrimary = $<HTMLButtonElement>("m-primary")!;
const form = $<HTMLFormElement>("opts")!;

let file: File | null = null;
let last: Extract<Result, { ok: true }> | null = null;
let timer = 0;
let busyTimer = 0;
/** Set when input arrived from a share link: nothing runs until the person presses Run. */
let held = false;

const mode = () => tool.modes.find((m) => m.id === readOpts().mode) ?? tool.modes[0];
const size = () => (file ? file.size : input.value.length);
const needsRun = () => held || file !== null || mode().cost === "run" || size() > LIVE_LIMIT;

function current(): Data {
  return file ?? input.value;
}

function showMode() {
  const manual = needsRun();
  runBtn.hidden = !manual;
  copyBtn.classList.toggle("primary", !manual);
  mPrimary.textContent = manual ? "Run" : "Copy result";
}

function describeInput() {
  inStatus.replaceChildren();
  if (file) {
    inStatus.append(h("span", {}, `${file.name}, ${bytesLabel(file.size)}`));
  } else if (input.value) {
    const t = input.value;
    const lines = t.split("\n").length;
    inStatus.append(h("span", {}, `${t.length.toLocaleString()} characters`), h("span", {}, `${lines.toLocaleString()} line${lines > 1 ? "s" : ""}`));
  }
  if (needsRun() && (file || input.value)) inStatus.append(h("span", {}, size() > LIVE_LIMIT ? "Large input: press Run" : "Press Run when ready"));
  if (undo) inStatus.append(...undo);
}

/** "Cleared. Undo" after Sample or Clear, kept in the status line until the person edits the input. */
let undo: Node[] | null = null;

function emptyOutput() {
  last = null;
  out.classList.remove("stale");
  out.replaceChildren(h("span", { class: "empty" }, needsRun() ? "Press Run to see the result." : "The result appears here as you type."));
  outStatus.replaceChildren();
}

function schedule() {
  clearTimeout(timer);
  showMode();
  describeInput();
  if (!file && !input.value && !mode().noInput) {
    runner.cancel();
    emptyOutput();
    return;
  }
  if (needsRun()) {
    // The shown result no longer matches the input until the person presses Run.
    if (last) {
      out.classList.add("stale");
      outStatus.replaceChildren(h("span", {}, "Out of date: press Run to update."));
    }
    return;
  }
  const wait = size() < DEBOUNCE_FROM ? 0 : 150;
  timer = window.setTimeout(run, wait);
}

async function run() {
  clearTimeout(timer);
  if (held) {
    held = false;
    document.getElementById("held")?.remove();
    showMode();
  }
  const m = mode();
  const started = performance.now();
  clearTimeout(busyTimer);
  busyTimer = window.setTimeout(() => {
    out.setAttribute("aria-busy", "true");
    outStatus.replaceChildren(
      h("span", { id: "progress" }, "Working…"),
      h("button", { class: "btn quiet", type: "button", onclick: () => { runner.cancel(); done(); outStatus.replaceChildren(h("span", {}, "Cancelled.")); } }, "Cancel"),
    );
  }, BUSY_AFTER);
  const r = await runner.run(m.op, current(), readOpts(), {
    timeout: needsRun() ? 0 : 5000,
    onProgress: (f) => {
      const p = $("progress");
      if (p) p.textContent = `Working… ${Math.round(f * 100)}%`;
    },
  });
  if (r === null) return;
  done();
  show(r, performance.now() - started);
}

function done() {
  clearTimeout(busyTimer);
  out.removeAttribute("aria-busy");
}

function show(r: Result, ms: number) {
  if (!r.ok) {
    out.classList.toggle("stale", last !== null);
    if (last === null) out.replaceChildren(h("span", { class: "empty" }, "No result yet: fix the input first."));
    renderStatus(inStatus, r, undefined, errorActions(r));
    outStatus.replaceChildren(last ? h("span", {}, "Out of date: showing the last good result.") : "");
    return;
  }
  last = r;
  out.classList.remove("stale");
  describeInput();
  if (typeof r.out === "string") {
    const text = r.out.length > OUT_PREVIEW ? r.out.slice(0, OUT_PREVIEW) : r.out;
    out.classList.toggle("nowrap", !!r.nowrap || r.lang === "json" || r.lang === "yaml" || r.lang === "csv");
    paint(out, text, r.lang);
    const extra = r.out.length > OUT_PREVIEW ? [h("span", { class: "note" }, `Showing the first ${bytesLabel(OUT_PREVIEW)}. Save to get all ${bytesLabel(r.out.length)}.`)] : [];
    renderStatus(outStatus, r, ms, extra);
  } else {
    out.classList.add("nowrap");
    paint(out, hexPreview(r.out));
    renderStatus(outStatus, r, ms, [h("span", {}, `${bytesLabel(r.out.length)} of binary data. Save it as a file, or copy it as hex.`)]);
  }
}

function errorActions(r: Extract<Result, { ok: false }>): Node[] {
  const acts: Node[] = [];
  if (r.error.line && !file) {
    acts.push(h("button", { class: "btn quiet", type: "button", onclick: () => goTo(r.error.line!, r.error.column ?? 1) }, "Go to error"));
  }
  if (r.error.hint === "retry" || r.error.hint === "timeout") acts.push(h("button", { class: "btn quiet", type: "button", onclick: run }, "Try again"));
  return acts;
}

function goTo(line: number, column: number) {
  const lines = input.value.split("\n");
  let at = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) at += lines[i].length + 1;
  at += column - 1;
  input.focus();
  input.setSelectionRange(at, Math.min(at + 1, input.value.length));
}

function hexPreview(b: Uint8Array) {
  const rows: string[] = [];
  const n = Math.min(b.length, 4096);
  for (let i = 0; i < n; i += 16) {
    const chunk = b.subarray(i, Math.min(i + 16, n));
    const hex = Array.from(chunk, (x) => x.toString(16).padStart(2, "0")).join(" ");
    const asc = Array.from(chunk, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("");
    rows.push(`${i.toString(16).padStart(8, "0")}  ${hex.padEnd(47)}  ${asc}`);
  }
  if (b.length > n) rows.push(`… ${bytesLabel(b.length - n)} more`);
  return rows.join("\n");
}

const outText = () => (last ? (typeof last.out === "string" ? last.out : Array.from(last.out, (x) => x.toString(16).padStart(2, "0")).join("")) : "");

async function copy() {
  if (!last) return announce("Nothing to copy yet.");
  await copyText(outText(), copyBtn.firstElementChild as HTMLElement, announce);
}

function primary() {
  if (needsRun()) void run();
  else void copy();
}

function setFile(f: File | null) {
  file = f;
  const body = input.parentElement!;
  body.querySelector(".file-chip")?.remove();
  input.hidden = f !== null;
  if (f) {
    body.prepend(
      h("div", { class: "file-chip" }, h("span", {}, `${f.name} (${bytesLabel(f.size)})`), h("button", { class: "btn quiet", type: "button", onclick: () => { setFile(null); input.focus(); schedule(); } }, "Remove file")),
    );
  }
  emptyOutput();
  schedule();
}

async function takeFile(f: File) {
  const head = new Uint8Array(await f.slice(0, 4096).arrayBuffer());
  const binary = head.includes(0);
  if (!binary && f.size <= LIVE_LIMIT && tool.modes.every((m) => !m.op.endsWith("File"))) {
    setFile(null);
    input.value = await f.text();
    onInput();
  } else setFile(f);
}

function onInput() {
  schedule();
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => store.saveInput(tool.id, input.value), 400);
}
let saveTimer = 0;

/** Puts back what Sample or Clear replaced, from an Undo button in the input status line. */
function offerUndo(what: string, before: { text: string; second?: string; file: File | null }) {
  if (!before.text && !before.file && !before.second) return;
  undo = [
    h("span", {}, what),
    h("button", { class: "btn quiet", type: "button", onclick: () => {
      undo = null;
      setFile(before.file);
      if (!before.file) input.value = before.text;
      if (second && before.second !== undefined) second.value = before.second;
      onInput();
      input.focus();
    } }, "Undo"),
  ];
  describeInput();
}

const snapshot = () => ({ text: input.value, second: second?.value, file });

function initSplit() {
  const apply = (pct: number) => {
    pct = Math.max(20, Math.min(80, pct));
    panes.style.setProperty("--split", `minmax(0, ${pct / (100 - pct)}fr)`);
    split.setAttribute("aria-valuenow", String(Math.round(pct)));
    return pct;
  };
  let pct = apply(store.getSplit(tool.id));
  split.addEventListener("pointerdown", (e) => {
    split.setPointerCapture(e.pointerId);
    const box = panes.getBoundingClientRect();
    let moved = false;
    const move = (ev: PointerEvent) => {
      moved ||= Math.abs(ev.clientX - e.clientX) > 3;
      if (!moved) return;
      pct = apply(((ev.clientX - box.left) / box.width) * 100);
    };
    const up = () => {
      split.removeEventListener("pointermove", move);
      // A click without a drag steps through three widths, for people who cannot drag (WCAG 2.5.7).
      if (!moved) pct = apply(pct < 42 ? 50 : pct < 58 ? 65 : 35);
      store.setSplit(tool.id, pct);
    };
    split.addEventListener("pointermove", move);
    split.addEventListener("pointerup", up, { once: true });
  });
  split.addEventListener("keydown", (e) => {
    const to = e.key === "ArrowLeft" ? pct - 5 : e.key === "ArrowRight" ? pct + 5 : e.key === "Home" ? 20 : e.key === "End" ? 80 : null;
    if (to === null) return;
    e.preventDefault();
    pct = apply(to);
    store.setSplit(tool.id, pct);
  });
}

export function start() {
  input.addEventListener("input", () => {
    undo = null;
    onInput();
  });
  second?.addEventListener("input", schedule);
  form.addEventListener("input", () => {
    saveOptions();
    syncWhen();
    if (!needsRun()) schedule();
    else {
      showMode();
      describeInput();
    }
  });
  runBtn.addEventListener("click", () => void run());
  copyBtn.addEventListener("click", () => void copy());
  saveBtn.addEventListener("click", () => {
    if (!last) return announce("Nothing to save yet.");
    download(last.out, last.filename ?? `${tool.id}-output.${typeof last.out === "string" ? "txt" : "bin"}`);
  });
  $("sample")!.addEventListener("click", () => {
    const before = snapshot();
    setFile(null);
    input.value = tool.sample;
    if (second && tool.secondInput?.sample) second.value = tool.secondInput.sample;
    onInput();
    if (needsRun()) void run();
    offerUndo("Sample loaded.", before);
    input.focus();
  });
  $("clear")!.addEventListener("click", () => {
    const before = snapshot();
    // Empty the field first: setFile schedules a run, which must see the empty input.
    input.value = "";
    setFile(null);
    if (second && !tool.secondInput?.sample) second.value = "";
    store.saveInput(tool.id, "");
    runner.cancel();
    emptyOutput();
    describeInput();
    offerUndo("Cleared.", before);
    input.focus();
  });
  $("open")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    if (f) void takeFile(f);
    fileInput.value = "";
  });
  const body = input.closest(".pane")!;
  body.addEventListener("dragover", (e) => {
    const ev = e as DragEvent;
    if (!ev.dataTransfer?.types.includes("Files") || tool.accept === undefined) return;
    ev.preventDefault();
    if (!body.querySelector(".drop-hint")) input.parentElement!.append(h("div", { class: "drop-hint" }, "Drop to open"));
  });
  const unhint = () => body.querySelector(".drop-hint")?.remove();
  body.addEventListener("dragleave", (e) => {
    if (!body.contains((e as DragEvent).relatedTarget as Node)) unhint();
  });
  body.addEventListener("drop", (e) => {
    const f = (e as DragEvent).dataTransfer?.files?.[0];
    unhint();
    if (!f || tool.accept === undefined) return;
    e.preventDefault();
    void takeFile(f);
  });
  $("m-paste")!.addEventListener("click", async () => {
    try {
      input.value = await navigator.clipboard.readText();
      onInput();
    } catch {
      announce("The browser did not allow reading the clipboard. Paste into the input instead.");
      input.focus();
    }
  });
  mPrimary.addEventListener("click", primary);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      primary();
    }
  });
  initSplit();
  // Wired here, not in opextras, so a click before that module loads still works.
  const extras = () => import("./opextras");
  for (const id of ["share", "m-share"]) $(id)!.addEventListener("click", () => void extras().then((m) => m.openShare(), loadFailed));
  $("then")!.addEventListener("click", () => void extras().then((m) => m.sendOn(), loadFailed));
  document.documentElement.dataset.ready = ""; // the controls work from here on; page tests wait for it
  activated().then(async () => {
    store.touchRecent(tool.id);
    restoreOptions();
    // Without opextras a share link or carried value is not applied; the saved input still loads.
    if (await extras().then((m) => m.arrive(), () => false)) return;
    const saved = store.loadInput(tool.id);
    if (saved && !input.value) input.value = saved;
    if (input.value || mode().noInput) onInput();
    else showMode();
  });
}

/** Loads input from a share link without running it. */
export function hold(text: string, second?: string) {
  held = true;
  setFile(null);
  input.value = text;
  if (second !== undefined && $<HTMLTextAreaElement>("second")) $<HTMLTextAreaElement>("second")!.value = second;
  panes.before(h("p", { class: "held", id: "held", role: "status" }, "This input came from a link. Check it, then press Run to see the result."));
  showMode();
  describeInput();
  emptyOutput();
}

/** Replaces the input with carried text or a file. */
export function load(value: string | File) {
  if (typeof value === "string") {
    setFile(null);
    input.value = value;
    onInput();
  } else void takeFile(value);
}

export const workbench = {
  get output() {
    return last;
  },
  get input() {
    return file ?? input.value;
  },
  setOpts,
  run,
  copy,
};
