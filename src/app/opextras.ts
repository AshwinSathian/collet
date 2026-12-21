import { tool, readOpts, setOpts } from "./workbench";
import { hold, load, workbench } from "./opbench";
import * as carry from "./carry";
import { encode, MAX_LINK, readToolState, ShareError } from "./share";
import { redact, scan } from "../detect/secrets";
import { register } from "./actions";
import { $, announce, copyText, h } from "./ui";
import * as store from "./store";
import { bytesLabel } from "../core/types";

// What the op bench does beyond running: arriving from a link or another tool, sharing, sending
// the output on, and suggesting a better tool for a paste.

const inStatus = $("in-status")!;

/** Applies a share link or a carried value. Returns true when one was used. */
export async function arrive(): Promise<boolean> {
  try {
    const st = await readToolState(location.hash, tool);
    if (st) {
      history.replaceState(null, "", location.pathname);
      setOpts({ ...(st.mode ? { mode: st.mode } : {}), ...st.opts });
      if (st.input !== undefined) hold(st.input, st.second);
      if (st.dropped.length) announce(`Ignored ${st.dropped.length} setting${st.dropped.length > 1 ? "s" : ""} from the link that this tool does not accept.`);
      if (st.input !== undefined) return true;
    }
  } catch (e) {
    if (e instanceof ShareError) {
      history.replaceState(null, "", location.pathname);
      inStatus.replaceChildren(h("span", { class: "err" }, e.message));
    }
  }
  const carried = await carry.take(tool.id);
  if (carried !== null) {
    load(carried);
    return true;
  }
  return false;
}

// ---- share ----

let dialog: HTMLDialogElement | null = null;

export async function openShare() {
  const text = typeof workbench.input === "string" ? workbench.input : "";
  const opts = readOpts();
  const o: Record<string, string | number | boolean> = {};
  for (const c of tool.options) if (!c.secret && c.id in opts && opts[c.id] !== c.default) o[c.id] = opts[c.id];
  const second = tool.secondInput && !tool.secondInput.secret ? ($<HTMLTextAreaElement>("second")?.value ?? "") : "";
  const found = scan(text + "\n" + second);

  dialog ??= document.body.appendChild(h("dialog", { class: "sharebox", "aria-labelledby": "share-title" }));
  const include = h("input", { type: "checkbox", id: "share-in" }) as HTMLInputElement;
  const useRedacted = h("input", { type: "checkbox", id: "share-red", checked: true }) as HTMLInputElement;
  const out = h("output", { id: "share-url", "aria-live": "polite" });
  const msg = h("p", { class: "muted", role: "status" });
  const copy = h("button", { class: "btn primary", type: "button" }, "Copy link");
  let url = "";
  const warn = found.length
    ? h("div", { class: "warn" },
        h("p", {}, `The input contains ${found.length} thing${found.length > 1 ? "s" : ""} that look${found.length > 1 ? "" : "s"} like ${found.length > 1 ? "credentials" : "a credential"}: ${[...new Set(found.map((f) => f.label))].join(", ")}. Found by Collet's short list of rules, which will miss some.`),
        h("label", {}, useRedacted, "Replace them with [REDACTED] in the link"))
    : null;

  const build = async () => {
    const withInput = include.checked && text !== "";
    // The credential warning matters only when the input goes into the link.
    if (warn) warn.hidden = !withInput;
    const i = withInput ? (useRedacted.checked && found.length ? redact(text, scan(text)) : text) : undefined;
    const s = withInput && second ? (useRedacted.checked && found.length ? redact(second) : second) : undefined;
    const frag = await encode({ v: 1, t: tool.id, m: String(opts.mode ?? ""), o, ...(i !== undefined ? { i } : {}), ...(s ? { s } : {}) });
    url = `${location.origin}/${tool.id}#s=${frag}`;
    if (url.length > MAX_LINK) {
      out.textContent = "";
      msg.textContent = `The link would be ${bytesLabel(url.length)}, over the ${bytesLabel(MAX_LINK)} that links can safely carry. Share the input as a file instead, or leave it out.`;
      copy.disabled = true;
      return;
    }
    copy.disabled = false;
    out.textContent = url;
    msg.textContent = withInput
      ? "The input is in the part of the link after #, which browsers do not send to Collet's server. It is still kept in browser history and in whatever app you paste the link into."
      : "The link holds the tool and its settings, not your input. Key and password options are never put in links.";
  };

  dialog.replaceChildren(
    h("div", { class: "local-head" }, h("h2", { id: "share-title" }, "Share a link to this tool"), h("button", { class: "btn quiet", type: "button", onclick: () => dialog!.close() }, "Close")),
    h("div", { class: "local-body" },
      text ? h("label", {}, include, "Include the input") : null,
      warn,
      out, msg,
      h("div", { class: "row" }, copy),
    ),
  );
  include.addEventListener("change", build);
  useRedacted.addEventListener("change", build);
  copy.addEventListener("click", () => void copyText(url, copy, announce));
  const dlg = dialog;
  dlg.onclick = (e) => {
    if (e.target === dlg) dlg.close();
  };
  await build();
  dialog.showModal();
  (text ? include : copy).focus();
}

// ---- then ----

export async function sendOn() {
  const r = workbench.output;
  if (!r) return announce("There is no output to send yet.");
  const value = typeof r.out === "string" ? r.out : new File([r.out as BlobPart], r.filename ?? "output.bin");
  const pal = await import("./palette");
  void pal.open("", (id) => void carry.openIn(id, value));
}

// ---- paste suggestions ----

$("input")!.addEventListener("paste", (e) => {
  const text = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
  if (!text) return;
  void import("../detect/index").then(({ detect }) => {
    const d = detect(text);
    const best = d.matches.find((m) => m.certain);
    if (!best || best.tool === tool.id || d.matches.some((m) => m.tool === tool.id)) return;
    setTimeout(() => {
      inStatus.append(
        h("span", { class: "suggest" }, `This looks like ${best.summary}. `,
          h("a", { href: `/${best.tool}`, onclick: (ev: Event) => { ev.preventDefault(); void carry.openIn(best.tool, text); } }, `Open it in the right tool`)),
      );
    }, 50);
  });
});

register(
  { id: "copy", label: "Copy output", aliases: ["copy result"], run: () => workbench.copy() },
  { id: "share", label: "Share a link to this tool", aliases: ["permalink", "url"], run: openShare },
  { id: "then", label: "Send the output to another tool", aliases: ["then", "chain", "pipe", "open in"], run: sendOn },
  { id: "pipe", label: "Build a pipeline starting with this tool", aliases: ["chain", "recipe"], run: () => void (location.href = `/pipe#start=${tool.id}`) },
  {
    id: "pin", label: store.pins().includes(tool.id) ? `Unpin ${tool.name}` : `Pin ${tool.name} to the home page`, aliases: ["favourite", "favorite", "bookmark"],
    run: () => announce(store.togglePin(tool.id) ? `${tool.name} pinned.` : `${tool.name} unpinned.`),
  },
);
