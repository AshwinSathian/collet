import type { Op } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { fromBase64 } from "../core/bytes";

// Resolves minified stack frames through source maps with source-map-js. Maps arrive as
// opts.files, a JSON string of [{ name, text }], so the stack trace stays the op's input.

export interface Frame {
  /** 1-based line in the pasted trace. */
  at: number;
  raw: string;
  fn: string;
  url: string;
  file: string;
  line: number;
  column: number;
}

const V8 = /^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/;
const BUILTIN = /^\s*at\s+(.*?)\s+\((<anonymous>|native|index \d+)\)\s*$/;
const GECKO = /^\s*(.*?)@(.*?):(\d+):(\d+)\s*$/;

export function parseTrace(text: string): { frames: Frame[]; other: string[] } {
  const frames: Frame[] = [];
  const other: string[] = [];
  text.split(/\r\n|\r|\n/).forEach((raw, n) => {
    const b = BUILTIN.exec(raw);
    if (b) {
      frames.push({ at: n + 1, raw: raw.trim(), fn: b[1], url: b[2], file: "", line: 0, column: 0 });
      return;
    }
    const m = V8.exec(raw) ?? GECKO.exec(raw);
    if (!m) {
      if (raw.trim()) other.push(raw);
      return;
    }
    const url = m[2];
    frames.push({ at: n + 1, raw: raw.trim(), fn: (m[1] ?? "").replace(/^async\s+/, "").trim(), url, file: baseName(url), line: Number(m[3]), column: Number(m[4]) });
  });
  return { frames, other };
}

export function baseName(u: string): string {
  const clean = u.replace(/[?#].*$/, "");
  return clean.slice(Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\")) + 1);
}

export interface InFile {
  name: string;
  text: string;
}

interface MapEntry {
  /** Where the map came from, for messages. */
  from: string;
  raw: Record<string, unknown>;
  /** Generated file names this map covers. */
  covers: string[];
}

function inlineMap(js: string): { map?: string; ref?: string } {
  const m = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/.exec(js.trimEnd());
  if (!m) return {};
  const url = m[1];
  const d = /^data:application\/json(?:;charset=[\w-]+)?(;base64)?,(.*)$/i.exec(url);
  if (!d) return { ref: baseName(url) };
  return { map: d[1] ? new TextDecoder().decode(fromBase64(d[2])) : decodeURIComponent(d[2]) };
}

export interface Resolved {
  frame: Frame;
  ok: boolean;
  reason?: string;
  map?: string;
  source?: string;
  line?: number;
  column?: number;
  name?: string;
  /** Lines around the original line: [lineNumber, text]. */
  excerpt?: [number, string][];
}

export async function resolve(trace: string, files: InFile[]) {
  const { SourceMapConsumer } = (await import("source-map-js")) as typeof import("source-map-js");
  const { frames, other } = parseTrace(trace);
  const problems: string[] = [];
  const maps: MapEntry[] = [];
  const refs = new Map<string, string>(); // js file name -> map file name it points at
  for (const f of files) {
    if (/\.map$/i.test(f.name) || /^\s*\{/.test(f.text)) {
      try {
        const raw = JSON.parse(f.text) as Record<string, unknown>;
        if (String(raw.version) !== "3") {
          problems.push(`${f.name}: not a version 3 source map.`);
          continue;
        }
        const covers = [f.name.replace(/\.map$/i, "")];
        if (typeof raw.file === "string" && raw.file) covers.push(baseName(raw.file));
        maps.push({ from: f.name, raw, covers });
      } catch {
        problems.push(`${f.name}: not valid JSON, so not a source map.`);
      }
    } else {
      try {
        const r = inlineMap(f.text);
        if (r.map) maps.push({ from: `${f.name} (inline map)`, raw: JSON.parse(r.map), covers: [f.name] });
        else if (r.ref) refs.set(f.name, r.ref);
        else problems.push(`${f.name}: has no sourceMappingURL comment. Add its .map file instead.`);
      } catch {
        problems.push(`${f.name}: its inline source map could not be decoded.`);
      }
    }
  }
  const consumers = new Map<MapEntry, InstanceType<typeof SourceMapConsumer> | string>();
  const consumer = (m: MapEntry) => {
    if (!consumers.has(m)) {
      try {
        consumers.set(m, new SourceMapConsumer(m.raw as never));
      } catch (e) {
        consumers.set(m, `${m.from} could not be read: ${(e as Error).message}`);
      }
    }
    return consumers.get(m)!;
  };
  const find = (file: string) => {
    const ref = refs.get(file);
    return maps.find((m) => m.covers.includes(file)) ?? (ref ? maps.find((m) => m.covers.includes(ref.replace(/\.map$/i, "")) || m.from === ref) : undefined);
  };

  const out: Resolved[] = frames.map((frame) => {
    if (!frame.line) return { frame, ok: false, reason: "A built-in function: there is no source to map to." };
    if (!frame.file) return { frame, ok: false, reason: "No file name in this frame." };
    if (/^eval at |> (eval|Function)$/.test(frame.url)) return { frame, ok: false, reason: "Code run through eval or new Function has no source map." };
    if (/^(native|\[native code\])$/i.test(frame.url)) return { frame, ok: false, reason: "Native browser code has no source map." };
    const m = find(frame.file);
    if (!m) {
      const ref = refs.get(frame.file);
      return { frame, ok: false, reason: ref ? `${frame.file} points at ${ref}, which is not loaded.` : `No map loaded for ${frame.file}. Add ${frame.file}.map, or the .js file if its map is inline.` };
    }
    const c = consumer(m);
    if (typeof c === "string") return { frame, ok: false, reason: c, map: m.from };
    const pos = c.originalPositionFor({ line: frame.line, column: frame.column - 1 });
    if (pos.source == null || pos.line == null) return { frame, ok: false, map: m.from, reason: `${m.from} has no mapping at line ${frame.line}, column ${frame.column}. The map may be from a different build.` };
    const r: Resolved = { frame, ok: true, map: m.from, source: pos.source, line: pos.line, column: (pos.column ?? 0) + 1 };
    if (pos.name) r.name = pos.name;
    const content = c.sourceContentFor(pos.source, true);
    if (content != null) {
      const lines = content.split(/\r\n|\r|\n/);
      const from = Math.max(1, pos.line - 2);
      const to = Math.min(lines.length, pos.line + 2);
      r.excerpt = [];
      for (let n = from; n <= to; n++) r.excerpt.push([n, lines[n - 1]]);
    }
    return r;
  });
  return { frames: out, other, problems, maps: maps.map((m) => m.from) };
}

export function formatTrace(r: Awaited<ReturnType<typeof resolve>>): string {
  const lines = r.other.slice(0, 1);
  for (const f of r.frames) {
    if (!f.frame.line) lines.push(`    ${f.frame.raw}`);
    else if (!f.ok) lines.push(`    at ${f.frame.fn ? f.frame.fn + " " : ""}(${f.frame.url}:${f.frame.line}:${f.frame.column})  [unresolved]`);
    else lines.push(`    at ${f.name ?? (f.frame.fn || "<anonymous>")} (${f.source}:${f.line}:${f.column})`);
  }
  return lines.join("\n");
}

export const ops: Record<string, Op> = {
  resolve: {
    label: "Resolve a stack trace",
    in: "text",
    out: "view",
    cost: "live",
    run: async (i, o) => {
      const trace = await asText(i);
      if (!trace.trim()) return fail("Paste a stack trace from a minified bundle, then add the .map files.");
      let files: InFile[] = [];
      try {
        files = o.files ? (JSON.parse(String(o.files)) as InFile[]) : [];
      } catch {
        return fail("The loaded files could not be read. Remove them and add them again.");
      }
      const r = await resolve(trace, files);
      if (!r.frames.length) return fail("No stack frames found. Collet reads Chrome and Node frames (“at fn (file.js:1:2)”) and Firefox and Safari frames (“fn@file.js:1:2”).", { line: 1, column: 1 });
      const done = r.frames.filter((f) => f.ok).length;
      const warnings = [...r.problems];
      const notes: string[] = [];
      if (!files.length) notes.push("No source maps loaded yet: add .map files, or minified .js files with an inline map.");
      return ok(formatTrace(r), {
        view: r,
        lang: "plain",
        notes,
        warnings,
        stats: [
          ["Frames", String(r.frames.length)],
          ["Resolved", `${done} of ${r.frames.length}`],
          ["Maps", String(r.maps.length)],
        ],
      });
    },
  },
};
