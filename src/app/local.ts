import { $, h } from "./ui";
import { SITE } from "../data/site";

// The Local panel: facts read from this page, each labelled with where it came from.

const dialog = $<HTMLDialogElement>("local")!;
try {
  performance.setResourceTimingBufferSize(2000);
} catch {
  /* older browsers keep the default buffer */
}

async function policy(): Promise<string> {
  try {
    const r = await fetch(location.pathname, { method: "HEAD", cache: "no-store" });
    return r.headers.get("content-security-policy") ?? "No policy header found (this happens in the development server).";
  } catch {
    return "Could not read it: the page is offline.";
  }
}

export async function open() {
  const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const others = entries.filter((e) => new URL(e.name).origin !== location.origin);
  const close = h("button", { class: "btn quiet", type: "button", onclick: () => dialog.close() }, "Close");
  const csp = h("code", { class: "csp" }, "Reading…");
  dialog.replaceChildren(
    h("div", { class: "local-head" }, h("h2", { id: "local-title" }, "What this page sent and received"), close),
    h("div", { class: "local-body" },
      others.length
        ? h("p", {}, `${others.length} request${others.length > 1 ? "s" : ""} went to another site (${[...new Set(others.map((e) => new URL(e.name).host))].join(", ")}). This should not happen. A browser extension can cause it; if it is not that, `, h("a", { href: SITE.issues }, "please report it"), ".")
        : h("p", {}, `All ${entries.length} requests this page made went to ${location.host}. None went to another site.`),
      h("details", {},
        h("summary", {}, "Requests, as the browser's Resource Timing list records them"),
        h("p", { class: "muted" }, "This list does not include the page itself or requests made inside the tool's worker; those load files from the same site."),
        h("ol", { class: "reqs data" }, ...entries.map((e) => h("li", {}, new URL(e.name).pathname + (new URL(e.name).origin === location.origin ? "" : ` (${new URL(e.name).host})`)))),
      ),
      h("details", {},
        h("summary", {}, "The security policy this page was served with"),
        h("p", { class: "muted" }, "Read by requesting this page's address again and showing its Content-Security-Policy header. It blocks requests to any other site."),
        csp,
      ),
      h("p", {}, "Your input stays in this tab. ", h("a", { href: "/docs/privacy" }, "How to check this yourself with the browser's developer tools"), "."),
    ),
  );
  dialog.showModal();
  close.focus();
  csp.textContent = await policy();
}
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
