import { $, isMac, loadFailed } from "./ui";

// Chrome shared by every page: shortcut labels, the tools list, the palette and the Local panel.

if (isMac()) for (const k of document.querySelectorAll<HTMLElement>("kbd[data-mod]")) k.textContent = "⌘";

const frame = $("frame")!;
const toggle = $<HTMLButtonElement>("side-toggle")!;
const drawer = $<HTMLDialogElement>("drawer")!;
const narrow = matchMedia("(max-width: 899px)");

try {
  if (localStorage.getItem("collet:side") === "0") frame.classList.add("no-side");
} catch {
  /* storage blocked: sidebar stays open */
}
// On phones the button opens the drawer; on wider screens it shows and hides the sidebar.
const syncToggle = () => {
  toggle.setAttribute("aria-controls", narrow.matches ? "drawer" : "side");
  toggle.setAttribute("aria-expanded", String(narrow.matches ? drawer.open : !frame.classList.contains("no-side")));
};
syncToggle();
narrow.addEventListener("change", syncToggle);
drawer.addEventListener("close", syncToggle);

toggle.addEventListener("click", () => {
  if (narrow.matches) {
    drawer.showModal();
    syncToggle();
    (drawer.querySelector<HTMLElement>("a[aria-current]") ?? drawer.querySelector<HTMLElement>("a"))?.focus();
    return;
  }
  const hidden = frame.classList.toggle("no-side");
  syncToggle();
  try {
    localStorage.setItem("collet:side", hidden ? "0" : "1");
  } catch {
    /* not remembered */
  }
});
drawer.addEventListener("click", (e) => {
  if (e.target === drawer || (e.target as HTMLElement).closest("[data-close]")) drawer.close();
});

let palette: Promise<typeof import("./palette")> | null = null;
const openPalette = (query = "") => {
  palette ??= import("./palette");
  palette.then(
    (m) => m.open(query),
    () => ((palette = null), loadFailed()),
  );
};
$("open-palette")!.addEventListener("click", () => openPalette());
document.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "k" && (isMac() ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    openPalette();
  }
});
// Browser search (opensearch.xml) puts the query after #, so what is typed never reaches the server.
const q = /^#q=(.*)$/.exec(location.hash)?.[1];
if (q !== undefined) {
  history.replaceState(null, "", location.pathname + location.search);
  let query = q.replace(/\+/g, " ");
  try {
    query = decodeURIComponent(query);
  } catch {
    /* a stray % is kept as typed */
  }
  openPalette(query);
}

$("local-btn")!.addEventListener("click", () => void import("./local").then((m) => m.open(), loadFailed));

if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  // Offline support is optional; a failure here only means the next visit is not cached.
  void import("./tt").then(({ scriptURL }) => navigator.serviceWorker.register(scriptURL("/sw.js"), { scope: "/" })).catch(() => {});
}
