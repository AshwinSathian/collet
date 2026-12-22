import type { Op } from "../core/types";
import { asText, fail, ok } from "../core/types";

// text/event-stream parsing as the HTML standard's EventSource does it
// (https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation).

export interface SseEvent {
  /** 1-based line where the event's first field was. */
  line: number;
  type: string;
  data: string;
  /** The last event ID in effect when this event was dispatched. */
  id: string;
  /** Data parsed as JSON, when it is JSON. */
  json?: unknown;
  /** True for the trailing event with no blank line after it; a browser drops it. */
  incomplete?: boolean;
}

export interface Parsed {
  events: SseEvent[];
  comments: number;
  retry?: number;
  /** Blocks with fields but no data: a browser dispatches nothing for them. */
  skipped: number;
  unknown: string[];
}

export function parseStream(text: string): Parsed {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r\n|\r|\n/);
  // A final line terminator leaves one empty string after it; it is not a line.
  if (lines.length && lines[lines.length - 1] === "" && /[\r\n]$/.test(text)) lines.pop();
  const events: SseEvent[] = [];
  const unknown = new Set<string>();
  let data = "";
  let hasData = false;
  let type = "";
  let lastId = "";
  let startLine = 0;
  let fields = false;
  let comments = 0;
  let skipped = 0;
  let retry: number | undefined;

  const dispatch = (incomplete: boolean) => {
    if (hasData) {
      const ev: SseEvent = { line: startLine, type: type || "message", data: data.endsWith("\n") ? data.slice(0, -1) : data, id: lastId };
      if (incomplete) ev.incomplete = true;
      events.push(ev);
    } else if (fields) skipped++;
    data = "";
    hasData = false;
    type = "";
    fields = false;
    startLine = 0;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (line === "") {
      dispatch(false);
      continue;
    }
    if (line[0] === ":") {
      comments++;
      continue;
    }
    const c = line.indexOf(":");
    const field = c < 0 ? line : line.slice(0, c);
    let value = c < 0 ? "" : line.slice(c + 1);
    if (value[0] === " ") value = value.slice(1);
    if (!startLine) startLine = n + 1;
    fields = true;
    if (field === "event") type = value;
    else if (field === "data") {
      data += value + "\n";
      hasData = true;
    } else if (field === "id") {
      if (!value.includes("\0")) lastId = value;
    } else if (field === "retry") {
      if (/^\d+$/.test(value)) retry = Number(value);
    } else unknown.add(field);
  }
  if (fields) dispatch(true);
  for (const e of events) {
    const d = e.data.trim();
    if (d[0] === "{" || d[0] === "[") {
      try {
        e.json = JSON.parse(d);
      } catch {
        /* not JSON; shown as text */
      }
    }
  }
  return { events, comments, retry, skipped, unknown: [...unknown] };
}

// ---------- streaming LLM formats ----------

export interface Usage {
  input?: number;
  output?: number;
  total?: number;
  cacheRead?: number;
  cacheWrite?: number;
  reasoning?: number;
}
export interface LlmResult {
  format: string;
  model?: string;
  text: string;
  thinking?: string;
  tools: { name: string; args: string }[];
  stop?: string;
  usage?: Usage;
  errors: string[];
  /** Deltas joined. */
  deltas: number;
}

type J = Record<string, unknown>;
const obj = (v: unknown): J | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : undefined);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

function anthropic(evs: SseEvent[]): LlmResult | null {
  const types = (j: J | undefined) => str(j?.type);
  if (!evs.some((e) => ["message_start", "content_block_delta"].includes(types(obj(e.json)) ?? ""))) return null;
  const r: LlmResult = { format: "Anthropic Messages stream", text: "", tools: [], errors: [], deltas: 0 };
  const blocks = new Map<number, { kind: string; text: string; name?: string }>();
  const usage: Usage = {};
  let thinking = "";
  for (const e of evs) {
    const j = obj(e.json);
    if (!j) continue;
    const t = types(j);
    if (t === "message_start") {
      const m = obj(j.message);
      r.model = str(m?.model);
      const u = obj(m?.usage);
      usage.input = num(u?.input_tokens);
      usage.output = num(u?.output_tokens);
      usage.cacheRead = num(u?.cache_read_input_tokens);
      usage.cacheWrite = num(u?.cache_creation_input_tokens);
    } else if (t === "content_block_start") {
      const b = obj(j.content_block);
      blocks.set(num(j.index) ?? blocks.size, { kind: str(b?.type) ?? "text", text: str(b?.text) ?? "", name: str(b?.name) });
    } else if (t === "content_block_delta") {
      const d = obj(j.delta);
      const i = num(j.index) ?? 0;
      const b = blocks.get(i) ?? { kind: "text", text: "" };
      blocks.set(i, b);
      const dt = str(d?.type);
      r.deltas++;
      if (dt === "text_delta") b.text += str(d?.text) ?? "";
      else if (dt === "thinking_delta") thinking += str(d?.thinking) ?? "";
      else if (dt === "input_json_delta") b.text += str(d?.partial_json) ?? "";
    } else if (t === "message_delta") {
      r.stop = str(obj(j.delta)?.stop_reason) ?? r.stop;
      const u = obj(j.usage);
      // message_delta usage is cumulative.
      if (num(u?.output_tokens) !== undefined) usage.output = num(u?.output_tokens);
      if (num(u?.input_tokens) !== undefined) usage.input = num(u?.input_tokens);
    } else if (t === "error") {
      const er = obj(j.error);
      r.errors.push(`${str(er?.type) ?? "error"}: ${str(er?.message) ?? ""}`);
    }
  }
  for (const [, b] of [...blocks].sort((a, b) => a[0] - b[0])) {
    if (b.kind === "text") r.text += b.text;
    else if (b.kind === "tool_use" || b.kind === "server_tool_use") r.tools.push({ name: b.name ?? "tool", args: b.text });
  }
  if (thinking) r.thinking = thinking;
  if (usage.input !== undefined || usage.output !== undefined) r.usage = { ...usage, total: (usage.input ?? 0) + (usage.output ?? 0) };
  return r;
}

function openaiChat(evs: SseEvent[]): LlmResult | null {
  const chunks = evs.map((e) => obj(e.json)).filter((j) => str(j?.object) === "chat.completion.chunk" || (Array.isArray(j?.choices) && obj((j!.choices as unknown[])[0])?.delta !== undefined));
  if (!chunks.length) return null;
  const r: LlmResult = { format: "OpenAI Chat Completions stream", text: "", tools: [], errors: [], deltas: 0 };
  const tools = new Map<number, { name: string; args: string }>();
  const others = new Set<number>();
  for (const j of chunks) {
    r.model ??= str(j!.model);
    for (const c of (j!.choices as unknown[]) ?? []) {
      const ch = obj(c);
      const idx = num(ch?.index) ?? 0;
      if (idx !== 0) {
        others.add(idx);
        continue;
      }
      const d = obj(ch?.delta);
      const content = str(d?.content);
      if (content) {
        r.text += content;
        r.deltas++;
      }
      const reasoning = str(d?.reasoning_content) ?? str(d?.reasoning);
      if (reasoning) r.thinking = (r.thinking ?? "") + reasoning;
      for (const tc of (d?.tool_calls as unknown[]) ?? []) {
        const t = obj(tc);
        const ti = num(t?.index) ?? 0;
        const f = obj(t?.function);
        const cur = tools.get(ti) ?? { name: "", args: "" };
        cur.name += str(f?.name) ?? "";
        cur.args += str(f?.arguments) ?? "";
        tools.set(ti, cur);
        r.deltas++;
      }
      r.stop = str(ch?.finish_reason) ?? r.stop;
    }
    const u = obj(j!.usage);
    if (u) {
      r.usage = { input: num(u.prompt_tokens), output: num(u.completion_tokens), total: num(u.total_tokens) };
      const det = obj(u.completion_tokens_details);
      if (num(det?.reasoning_tokens)) r.usage.reasoning = num(det?.reasoning_tokens);
      const pd = obj(u.prompt_tokens_details);
      if (num(pd?.cached_tokens)) r.usage.cacheRead = num(pd?.cached_tokens);
    }
  }
  r.tools = [...tools.values()];
  if (others.size) r.errors.push(`The stream has ${others.size + 1} choices (n > 1); only choice 0 is joined here.`);
  return r;
}

function openaiResponses(evs: SseEvent[]): LlmResult | null {
  if (!evs.some((e) => /^response\./.test(str(obj(e.json)?.type) ?? e.type))) return null;
  const r: LlmResult = { format: "OpenAI Responses stream", text: "", tools: [], errors: [], deltas: 0 };
  const calls = new Map<string, { name: string; args: string }>();
  let summary = "";
  for (const e of evs) {
    const j = obj(e.json);
    if (!j) continue;
    const t = str(j.type) ?? e.type;
    if (t === "response.output_text.delta") {
      r.text += str(j.delta) ?? "";
      r.deltas++;
    } else if (t === "response.reasoning_summary_text.delta") summary += str(j.delta) ?? "";
    else if (t === "response.output_item.added") {
      const it = obj(j.item);
      if (str(it?.type) === "function_call") calls.set(str(it?.id) ?? String(calls.size), { name: str(it?.name) ?? "function", args: "" });
    } else if (t === "response.function_call_arguments.delta") {
      const c = calls.get(str(j.item_id) ?? "") ?? { name: "function", args: "" };
      c.args += str(j.delta) ?? "";
      calls.set(str(j.item_id) ?? "", c);
      r.deltas++;
    } else if (t === "response.created" || t === "response.completed" || t === "response.incomplete" || t === "response.failed") {
      const resp = obj(j.response);
      r.model ??= str(resp?.model);
      if (t !== "response.created") r.stop = str(resp?.status) ?? r.stop;
      const u = obj(resp?.usage);
      if (u) {
        r.usage = { input: num(u.input_tokens), output: num(u.output_tokens), total: num(u.total_tokens) };
        const od = obj(u.output_tokens_details);
        if (num(od?.reasoning_tokens)) r.usage.reasoning = num(od?.reasoning_tokens);
        const id = obj(u.input_tokens_details);
        if (num(id?.cached_tokens)) r.usage.cacheRead = num(id?.cached_tokens);
      }
      const err = obj(resp?.error);
      if (err) r.errors.push(`${str(err.code) ?? "error"}: ${str(err.message) ?? ""}`);
    } else if (t === "error") r.errors.push(`${str(j.code) ?? "error"}: ${str(j.message) ?? ""}`);
  }
  if (summary) r.thinking = summary;
  r.tools = [...calls.values()];
  return r;
}

function gemini(evs: SseEvent[]): LlmResult | null {
  const chunks = evs.map((e) => obj(e.json)).filter((j) => Array.isArray(j?.candidates));
  if (!chunks.length) return null;
  const r: LlmResult = { format: "Google Gemini stream (alt=sse)", text: "", tools: [], errors: [], deltas: 0 };
  for (const j of chunks) {
    r.model ??= str(j!.modelVersion);
    const c = obj((j!.candidates as unknown[])[0]);
    for (const p of (obj(c?.content)?.parts as unknown[]) ?? []) {
      const part = obj(p);
      const text = str(part?.text);
      if (text !== undefined) {
        if (part?.thought === true) r.thinking = (r.thinking ?? "") + text;
        else r.text += text;
        r.deltas++;
      }
      const fc = obj(part?.functionCall);
      if (fc) r.tools.push({ name: str(fc.name) ?? "function", args: JSON.stringify(fc.args ?? {}) });
    }
    r.stop = str(c?.finishReason) ?? r.stop;
    const u = obj(j!.usageMetadata);
    if (u) r.usage = { input: num(u.promptTokenCount), output: num(u.candidatesTokenCount), total: num(u.totalTokenCount), reasoning: num(u.thoughtsTokenCount), cacheRead: num(u.cachedContentTokenCount) };
  }
  return r;
}

export function joinLlm(evs: SseEvent[]): LlmResult | null {
  return anthropic(evs) ?? openaiResponses(evs) ?? openaiChat(evs) ?? gemini(evs);
}

export const ops: Record<string, Op> = {
  parse: {
    label: "Parse an event stream",
    in: "text",
    out: "view",
    cost: "live",
    run: async (i) => {
      const text = await asText(i);
      if (!text.trim()) return fail("Paste a text/event-stream transcript: “data:” lines, with a blank line after each event.");
      const p = parseStream(text);
      if (!p.events.length) {
        return fail(p.skipped ? "No events: the blocks found have no data: field, so a browser dispatches nothing." : "No events found. Each event needs at least one line starting “data:”.", {
          hint: "Copy the raw response body, for example with curl -N, not the browser's EventStream table.",
        });
      }
      const llm = joinLlm(p.events);
      const notes: string[] = [];
      const warnings: string[] = [];
      const last = p.events[p.events.length - 1];
      if (last.incomplete) warnings.push("The last event has no blank line after it. A browser would drop it; it is shown and marked.");
      if (p.skipped) warnings.push(`${p.skipped} block${p.skipped > 1 ? "s" : ""} had fields but no data, so a browser dispatches nothing for ${p.skipped > 1 ? "them" : "it"}.`);
      if (p.unknown.length) notes.push(`Ignored unknown field${p.unknown.length > 1 ? "s" : ""}: ${p.unknown.slice(0, 5).join(", ")}.`);
      for (const e of llm?.errors ?? []) warnings.push(e);
      const json = p.events.filter((e) => e.json !== undefined).length;
      return ok(llm ? llm.text : p.events.map((e) => e.data).join("\n"), {
        view: { ...p, llm },
        notes,
        warnings,
        lang: "plain",
        stats: [
          ["Events", String(p.events.length)],
          ["JSON", `${json} of ${p.events.length}`],
          ...(p.comments ? ([["Comments", String(p.comments)]] as [string, string][]) : []),
          ...(p.retry !== undefined ? ([["Retry", `${p.retry} ms`]] as [string, string][]) : []),
        ],
      });
    },
  },
};
