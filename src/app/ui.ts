// DOM helpers. Text goes in through textContent only; nothing here parses HTML.
type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

export const isMac = () => /mac|iphone|ipad/i.test((navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform ?? navigator.platform);

/** Writes text to the clipboard and confirms on the button itself for two seconds. */
export async function copyText(text: string, btn?: HTMLElement | null, say?: (m: string) => void) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    say?.("Copy failed: the browser refused clipboard access. Select the text and copy it instead.");
    return false;
  }
  if (btn) {
    const was = btn.dataset.label ?? btn.textContent ?? "";
    btn.dataset.label = was;
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = was), 2000);
  }
  // The button already says "Copied"; screen readers still hear it.
  if (btn) announce("Copied to the clipboard.", false);
  else say?.("Copied to the clipboard.");
  return true;
}

export function download(data: string | Uint8Array | Blob, filename: string) {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: typeof data === "string" ? "text/plain;charset=utf-8" : "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Says something that has no status line of its own: shown for four seconds at the foot of the page
 * and read by screen readers. `show: false` only announces, for when the control itself already shows it.
 */
export function announce(text: string, show = true) {
  let el = document.getElementById("announce");
  if (!el) {
    el = h("div", { id: "announce", class: "sr-only", role: "status" });
    document.body.append(el);
  }
  const box = el;
  box.textContent = "";
  // Never `hidden`: a hidden live region is not read out.
  box.className = show ? "toast" : "sr-only";
  clearTimeout(Number(box.dataset.timer));
  setTimeout(() => (box.textContent = text), 30);
  if (show) box.dataset.timer = String(setTimeout(() => (box.className = "sr-only"), 4000));
}

/** Resolves once the page is shown, so a prerendered page reads storage only after activation. */
export const activated = () =>
  new Promise<void>((r) => ((document as Document & { prerendering?: boolean }).prerendering ? document.addEventListener("prerenderingchange", () => r(), { once: true }) : r()));

/** For a lazily loaded module that failed (offline, or a deploy replaced its file): say so instead of leaving a dead button. */
export const loadFailed = () => announce("Part of Collet failed to load. Check your connection and reload the page.");
