import type { Control } from "../core/tool";

// What Collet keeps. localStorage: non-text option values, pane split, pins, recents, theme.
// sessionStorage: the current input for this tab's session. Nothing else is written.

const LS = "collet:";
const get = (s: Storage, k: string) => {
  try {
    return s.getItem(LS + k);
  } catch {
    return null;
  }
};
const set = (s: Storage, k: string, v: string | null) => {
  try {
    if (v === null) s.removeItem(LS + k);
    else s.setItem(LS + k, v);
  } catch {
    /* storage full or blocked: keeping state is optional */
  }
};

const rememberable = (c: Control) => c.remember && !c.secret && (c.type === "select" || c.type === "toggle" || c.type === "number");

export function saveOptions(toolId: string, controls: Control[], values: Record<string, unknown>) {
  const keep: Record<string, unknown> = {};
  for (const c of controls) if (rememberable(c) && c.id in values) keep[c.id] = values[c.id];
  set(localStorage, `opts:${toolId}`, JSON.stringify(keep));
}

export function loadOptions(toolId: string, controls: Control[]): Record<string, unknown> {
  try {
    const raw = JSON.parse(get(localStorage, `opts:${toolId}`) ?? "{}") as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const c of controls) {
      if (!rememberable(c) || !(c.id in raw)) continue;
      const v = raw[c.id];
      if (c.type === "toggle" && typeof v === "boolean") out[c.id] = v;
      if (c.type === "number" && typeof v === "number" && Number.isFinite(v)) out[c.id] = v;
      if (c.type === "select" && typeof v === "string" && c.choices?.some(([x]) => x === v)) out[c.id] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export const SESSION_LIMIT = 1_000_000;
export const saveInput = (toolId: string, text: string) => set(sessionStorage, `in:${toolId}`, text && text.length <= SESSION_LIMIT ? text : null);
export const loadInput = (toolId: string) => get(sessionStorage, `in:${toolId}`) ?? "";

export const getSplit = (toolId: string) => Number(get(localStorage, `split:${toolId}`)) || 50;
export const setSplit = (toolId: string, pct: number) => set(localStorage, `split:${toolId}`, String(Math.round(pct)));

const list = (k: string): string[] => {
  try {
    const v = JSON.parse(get(localStorage, k) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string" && /^[a-z0-9-]+$/.test(x)).slice(0, 12) : [];
  } catch {
    return [];
  }
};
export const recents = () => list("recent");
export const pins = () => list("pins");
export function touchRecent(id: string) {
  set(localStorage, "recent", JSON.stringify([id, ...recents().filter((x) => x !== id)].slice(0, 8)));
}
export function togglePin(id: string) {
  const p = pins();
  const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
  set(localStorage, "pins", JSON.stringify(next));
  return next.includes(id);
}

export type Theme = "system" | "light" | "dark";
export function setTheme(t: Theme) {
  set(localStorage, "theme", t === "system" ? null : t);
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

/** Deletes everything Collet stored in this browser. */
export function clearAll() {
  for (const s of [localStorage, sessionStorage]) {
    try {
      for (const k of Object.keys(s)) if (k.startsWith(LS)) s.removeItem(k);
    } catch {
      /* blocked storage has nothing to clear */
    }
  }
  delete document.documentElement.dataset.theme;
  // Large values and files carried between tools wait here, encrypted. The site's cached files hold no data of yours and stay.
  try {
    indexedDB.deleteDatabase("collet-carry");
  } catch {
    /* no IndexedDB, nothing stored there */
  }
}
