// Moves the current value to the next page in this tab. Up to 1 MB of text goes through
// sessionStorage; anything larger, and files, go through IndexedDB encrypted with AES-GCM under a
// key held in sessionStorage. Either way the value is deleted when the next page takes it, and
// leftovers older than a day are swept on load.

const SMALL = 1_000_000;
const KEY = "collet:carry";
const DB = "collet-carry";

interface Small { tool: string; text: string; at: number }
interface Big { tool: string; id: string; at: number; key: JsonWebKey; iv: number[]; name?: string; type?: string; kind: "text" | "file" }

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("v");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("v", mode);
    const r = f(t.objectStore("v"));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function put(tool: string, value: string | File) {
  if (typeof value === "string" && value.length <= SMALL) {
    sessionStorage.setItem(KEY, JSON.stringify({ tool, text: value, at: Date.now() } satisfies Small));
    return;
  }
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(await value.arrayBuffer());
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  const id = crypto.randomUUID();
  await idb("readwrite", (s) => s.put({ sealed, at: Date.now() }, id));
  const meta: Big = { tool, id, at: Date.now(), key: await crypto.subtle.exportKey("jwk", key), iv: [...iv], kind: typeof value === "string" ? "text" : "file" };
  if (value instanceof File) Object.assign(meta, { name: value.name, type: value.type });
  sessionStorage.setItem(KEY, JSON.stringify(meta));
}

/** Takes the carried value if it was meant for this tool. Returns null otherwise. */
export async function take(tool: string): Promise<string | File | null> {
  void sweep();
  let meta: Small | Big;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    meta = JSON.parse(raw);
  } catch {
    return null;
  }
  if (meta.tool !== tool) return null;
  sessionStorage.removeItem(KEY);
  if ("text" in meta) return meta.text;
  try {
    const rec = await idb<{ sealed: ArrayBuffer } | undefined>("readonly", (s) => s.get(meta.id));
    await idb("readwrite", (s) => s.delete(meta.id));
    if (!rec) return null;
    const key = await crypto.subtle.importKey("jwk", meta.key, "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(meta.iv) }, key, rec.sealed);
    return meta.kind === "text" ? new TextDecoder().decode(plain) : new File([plain], meta.name ?? "file", { type: meta.type });
  } catch {
    return null;
  }
}

async function sweep() {
  try {
    const d = await db();
    const t = d.transaction("v", "readwrite");
    const s = t.objectStore("v");
    const cur = s.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      if (Date.now() - ((c.value as { at: number }).at ?? 0) > 86_400_000) c.delete();
      c.continue();
    };
  } catch {
    /* no IndexedDB: nothing to sweep */
  }
}

/** Puts the value in the carry and opens the tool. */
export async function openIn(tool: string, value: string | File, hash = "") {
  await put(tool, value);
  location.href = `/${tool}${hash}`;
}
