import type { BenchApi } from "../app/workbench";
import { BUSY_AFTER, bytesLabel, renderStatus } from "../app/workbench";
import { announce, button, copyText, debounce, dl, h, sampleBtn, textPane } from "../app/kit";
import type { Data, Result } from "../core/types";
import type { CertView, Item } from "../ops/cert";
import "../styles/views/cert.css";

export default function mount({ tool, runner, view }: BenchApi) {
  let file: { name: string; bytes: Uint8Array } | null = null;
  let busy = 0;

  const picker = h("input", { type: "file", accept: tool.accept, hidden: true });
  const input = textPane({
    label: "Certificate, chain, CSR or key",
    placeholder: "-----BEGIN CERTIFICATE-----\n…\n-----END CERTIFICATE-----",
    onInput: () => {
      file = null;
      schedule();
    },
    actions: [
      sampleBtn(() => trySample()),
      button("Open file", () => picker.click(), "btn quiet"),
      picker,
    ],
  });
  input.area.setAttribute("aria-describedby", "cert-in-status");
  input.area.wrap = "off"; // PEM lines are 64 characters; wrapping them hides the block's shape
  input.status.id = "cert-in-status";

  const results = h("div", { class: "cert-results" });
  const outStatus = h("div", { class: "status", role: "status" });
  const out = h("section", { class: "pane", "aria-labelledby": "cert-out-title" },
    h("div", { class: "pane-head" }, h("h2", { id: "cert-out-title" }, "What it is")),
    h("div", { class: "pane-body kit-scroll" }, results),
    outStatus,
  );
  view.append(h("div", { class: "kit-cols cert-cols" }, input.el, out));
  empty();

  function trySample() {
    file = null;
    input.area.value = tool.sample;
    void run();
  }

  function empty() {
    results.replaceChildren(h("p", { class: "cert-empty" }, "Paste a PEM certificate, chain, CSR or key on the left, or open a .crt, .cer, .der or .pem file. ", h("button", { class: "btn quiet", type: "button", onclick: trySample }, "Try a sample")));
    outStatus.replaceChildren();
    input.status.replaceChildren();
  }

  const schedule = debounce(() => void run(), 150);

  async function run() {
    const data: Data | null = file ? file.bytes : input.area.value.trim() ? input.area.value : null;
    if (data === null) {
      runner.cancel();
      return empty();
    }
    clearTimeout(busy);
    busy = window.setTimeout(() => outStatus.replaceChildren(h("span", {}, "Reading…")), BUSY_AFTER);
    const started = performance.now();
    const r = await runner.run("cert.inspect", data, {}, { timeout: 5000 });
    clearTimeout(busy);
    if (r === null) return;
    show(r, performance.now() - started);
  }

  function show(r: Result, ms: number) {
    if (!r.ok) {
      results.classList.toggle("stale", results.childElementCount > 0 && !results.querySelector(".cert-empty"));
      renderStatus(input.status, r);
      outStatus.replaceChildren(h("span", {}, results.classList.contains("stale") ? "Out of date: showing the last good result." : ""));
      return;
    }
    results.classList.remove("stale");
    input.status.replaceChildren(h("span", {}, file ? `${file.name}, ${bytesLabel(file.bytes.length)}` : `${input.area.value.length.toLocaleString()} characters`));
    const v = r.view as CertView;
    const nodes: Node[] = [];
    if (v.chain.length) {
      nodes.push(h("section", { class: "kit-section cert-chain", "aria-labelledby": "cert-chain-title" },
        h("h3", { id: "cert-chain-title" }, "Chain order"),
        h("ul", {}, ...v.chain.map((c) => h("li", { class: `tone-${c.tone}` }, h("span", { class: `badge ${c.tone}` }, c.tone === "good" ? "Matches" : c.tone === "warn" ? "Check" : "Mismatch"), " ", c.text))),
        h("p", { class: "muted cert-caveat" }, "Names and key IDs only. Signatures, revocation and trust are not checked."),
      ));
    }
    v.items.forEach((it, i) => nodes.push(item(it, i)));
    results.replaceChildren(...nodes);
    renderStatus(outStatus, r, ms);
    announce(`${v.items.length} item${v.items.length === 1 ? "" : "s"} read.`);
  }

  function item(it: Item, i: number) {
    const id = `cert-item-${i}`;
    const head = h("div", { class: "cert-head" },
      h("h3", { id }, it.title),
      it.badge ? h("span", { class: `badge ${it.badge.tone}` }, it.badge.text) : null,
      it.pem ? h("button", { class: "btn quiet", type: "button", "aria-describedby": id, onclick: (e: Event) => void copyText(it.pem!, e.currentTarget as HTMLElement, announce) }, "Copy PEM") : null,
    );
    const tree = h("pre", { class: "cert-asn1" }, it.asn1);
    return h("section", { class: "kit-section cert-item", "aria-labelledby": id },
      head,
      dl(it.fields),
      it.notes.length ? h("ul", { class: "cert-notes" }, ...it.notes.map((n) => h("li", {}, n))) : null,
      h("details", { class: "cert-raw" }, h("summary", {}, "Raw ASN.1"), tree),
    );
  }

  async function takeFile(f: File) {
    if (f.size > 2_000_000) {
      input.status.replaceChildren(h("span", { class: "err" }, `${f.name} is ${bytesLabel(f.size)}. Certificates and keys are a few kilobytes; this is probably not one.`));
      return;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    if (/-----BEGIN /.test(text)) {
      file = null;
      input.area.value = text;
    } else {
      file = { name: f.name, bytes };
      input.area.value = "";
    }
    void run();
  }

  picker.addEventListener("change", () => {
    const f = picker.files?.[0];
    if (f) void takeFile(f);
    picker.value = "";
  });
  view.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  view.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    void takeFile(f);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      void run();
    }
  });
  addEventListener("collet:set-input", ((e: CustomEvent<{ text?: string; file?: File }>) => {
    if (e.detail.file) void takeFile(e.detail.file);
    else {
      file = null;
      input.area.value = e.detail.text ?? "";
      void run();
    }
  }) as EventListener);
}
