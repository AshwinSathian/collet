import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

/** A run of text inside one line, and whether it differs from the other side. */
export type Seg = [text: string, changed: boolean];

export type Block =
  | { kind: "same"; aStart: number; bStart: number; a: string[]; b: string[] }
  /** Rows of a changed stretch: a removed line, an added line, or a pair shown side by side. */
  | { kind: "change"; aStart: number; bStart: number; rows: [del: Seg[] | null, add: Seg[] | null][] }
  /** Lines a patch leaves out between two hunks. */
  | { kind: "gap" };

export interface TextDiffView {
  kind: "diff";
  blocks: Block[];
  added: number;
  removed: number;
  patch: string;
}

export interface PatchView {
  kind: "patch";
  files: { name: string; blocks: Block[]; added: number; removed: number }[];
}

const splitLines = (t: string) => {
  const lines = t.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return t === "" ? [] : lines;
};

export async function textDiff(a: string, b: string, o: Opts): Promise<Result> {
  if (!a && !b) return fail("Both sides are empty", { hint: "Paste text on each side." });
  const { diffArrays, diffChars, diffWordsWithSpace, createTwoFilesPatch, FILE_HEADERS_ONLY } = await import("diff");
  const al = splitLines(a);
  const bl = splitLines(b);
  const key = (l: string) => {
    let k = o.ws === true ? l.replace(/\s+/g, "") : l;
    if (o.case === true) k = k.toLowerCase();
    return k;
  };
  const changes = diffArrays(al.map(key), bl.map(key), { timeout: 10_000 });
  if (!changes) return fail("These texts are too different to compare line by line within 10 seconds", { hint: "Compare smaller parts, or check that the right files are on each side." });

  /** True when at least half the characters of two lines are shared, in order. */
  const similar = (x: string, y: string) => {
    if (x === y) return true;
    if (!x || !y) return false;
    let common = 0;
    for (const p of diffChars(x, y)) if (!p.added && !p.removed) common += p.value.length;
    return (2 * common) / (x.length + y.length) >= 0.5;
  };
  const level = o.level === "char" ? "char" : o.level === "word" ? "word" : "line";
  const inline = (x: string, y: string): [Seg[], Seg[]] => {
    if (level === "line") return [[[x, true]], [[y, true]]];
    const parts = level === "char" ? diffChars(x, y, { ignoreCase: o.case === true }) : diffWordsWithSpace(x, y, { ignoreCase: o.case === true });
    const l: Seg[] = [];
    const r: Seg[] = [];
    // With ignoreCase, an unchanged part carries the right side's text, so the left side is rebuilt by position.
    let ai = 0;
    for (const p of parts) {
      if (p.added) r.push([p.value, true]);
      else if (p.removed) {
        l.push([x.slice(ai, ai + p.value.length), true]);
        ai += p.value.length;
      } else {
        l.push([x.slice(ai, ai + p.value.length), false]);
        r.push([p.value, false]);
        ai += p.value.length;
      }
    }
    return [l, r];
  };

  const blocks: Block[] = [];
  let ai = 0;
  let bi = 0;
  let added = 0;
  let removed = 0;
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    if (!c.added && !c.removed) {
      blocks.push({ kind: "same", aStart: ai + 1, bStart: bi + 1, a: al.slice(ai, ai + c.count), b: bl.slice(bi, bi + c.count) });
      ai += c.count;
      bi += c.count;
      continue;
    }
    // A removal followed by an addition is one change block; lines are paired top to bottom.
    const delN = c.removed ? c.count : 0;
    const next = changes[i + 1];
    const addN = c.added ? c.count : next?.added ? next.count : 0;
    if (c.removed && next?.added) i++;
    const dl = al.slice(ai, ai + delN);
    const ad = bl.slice(bi, bi + addN);
    const rows: [Seg[] | null, Seg[] | null][] = [];
    // Pair each removed line with the next added line that resembles it, keeping order, so an
    // inserted line does not push every later pair out of line.
    let m = 0;
    for (let k = 0; k < dl.length; k++) {
      let match = -1;
      if (dl.length * ad.length <= 4000) {
        for (let j = m; j < ad.length; j++) if (similar(key(dl[k]), key(ad[j]))) { match = j; break; }
      } else if (m < ad.length) match = m;
      if (match < 0) {
        rows.push([[[dl[k], true]], null]);
        continue;
      }
      for (; m < match; m++) rows.push([null, [[ad[m], true]]]);
      const [l, r] = inline(dl[k], ad[match]);
      rows.push([l, r]);
      m = match + 1;
    }
    for (; m < ad.length; m++) rows.push([null, [[ad[m], true]]]);
    blocks.push({ kind: "change", aStart: ai + 1, bStart: bi + 1, rows });
    ai += delN;
    bi += addN;
    removed += delN;
    added += addN;
  }

  const patch = createTwoFilesPatch(String(o.nameA || "left"), String(o.nameB || "right"), a, b, undefined, undefined, { context: 3, headerOptions: FILE_HEADERS_ONLY });
  const view: TextDiffView = { kind: "diff", blocks, added, removed, patch };
  const notes: string[] = [];
  if ((o.ws === true || o.case === true) && (added || removed || a !== b)) notes.push("The patch lists every difference, including whitespace and case, so that it applies cleanly.");
  if (!added && !removed && a !== b) notes.push(o.ws === true || o.case === true ? "The texts differ only in what the ignore options leave out." : "The texts differ only in line endings.");
  return ok(patch, {
    view,
    notes,
    stats: added || removed ? [["Added", `${added} line${added === 1 ? "" : "s"}`], ["Removed", `${removed} line${removed === 1 ? "" : "s"}`]] : [["Changes", "none"]],
    filename: "changes.patch",
  });
}

/** Reads a unified diff into blocks, so a pasted patch can be shown like a comparison. */
export async function readPatch(text: string): Promise<Result> {
  const { parsePatch } = await import("diff");
  let parsed;
  try {
    parsed = parsePatch(text);
  } catch (e) {
    return fail(`This patch could not be read: ${(e as Error).message}`);
  }
  const files: PatchView["files"] = parsed
    .filter((p) => p.hunks.length)
    .map((p) => {
      const blocks: Block[] = [];
      let added = 0;
      let removed = 0;
      for (const hk of p.hunks) {
        let a = hk.oldStart;
        let b = hk.newStart;
        let cur: Block | null = null;
        for (const line of hk.lines) {
          const sign = line[0];
          const body = line.slice(1);
          if (sign === "\\") continue;
          if (sign === " ") {
            if (cur?.kind !== "same") blocks.push((cur = { kind: "same", aStart: a, bStart: b, a: [], b: [] }));
            cur.a.push(body);
            cur.b.push(body);
            a++;
            b++;
          } else {
            if (cur?.kind !== "change") blocks.push((cur = { kind: "change", aStart: a, bStart: b, rows: [] }));
            if (sign === "-") (cur.rows.push([[[body, true]], null]), a++, removed++);
            else (cur.rows.push([null, [[body, true]]]), b++, added++);
          }
        }
        blocks.push({ kind: "gap" });
      }
      blocks.pop();
      const name = p.newFileName && p.newFileName !== "/dev/null" ? p.newFileName : (p.oldFileName ?? "file");
      return { name: name.replace(/^[ab]\//, ""), blocks, added, removed };
    });
  if (!files.length) return fail("No hunks found: a unified diff has lines starting with @@ -a,b +c,d @@.");
  const view: PatchView = { kind: "patch", files };
  return ok(text, { view, stats: [["Files", String(files.length)], ["Added", String(files.reduce((s, f) => s + f.added, 0))], ["Removed", String(files.reduce((s, f) => s + f.removed, 0))]] });
}

export const ops: Record<string, Op> = {
  compare: { label: "Compare two texts", in: "text", out: "view", cost: "live", run: async (i, o) => textDiff(await asText(i), String(o.other ?? ""), o) },
  patch: { label: "Read a unified diff", in: "text", out: "view", cost: "live", run: async (i) => readPatch(await asText(i)) },
};
