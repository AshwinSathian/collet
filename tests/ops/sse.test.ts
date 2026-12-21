import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { joinLlm, ops, parseStream } from "../../src/ops/sse";

const read = (f: string) => readFileSync(join(import.meta.dirname, "../fixtures/sse", f), "utf8");
const ctx = { signal: new AbortController().signal, progress() {} };

describe("parseStream follows the HTML standard", () => {
  it("joins multi-line data with LF and defaults the type to message", () => {
    const p = parseStream("data: one\ndata: two\n\n");
    expect(p.events).toEqual([{ line: 1, type: "message", data: "one\ntwo", id: "" }]);
  });
  it("treats CRLF, LF and CR alike", () => {
    const a = parseStream("data: a\r\n\r\ndata: b\r\rdata: c\n\n");
    expect(a.events.map((e) => e.data)).toEqual(["a", "b", "c"]);
  });
  it("strips one leading space only, and reads a field with no colon", () => {
    const p = parseStream("data:  two spaces\ndata\ndata:x\n\n");
    expect(p.events[0].data).toBe(" two spaces\n\nx");
  });
  it("counts comments and ignores them", () => {
    const p = parseStream(": keep-alive\n:\ndata: x\n\n");
    expect(p.comments).toBe(2);
    expect(p.events).toHaveLength(1);
  });
  it("carries the last event id forward and ignores ids containing NULL", () => {
    const p = parseStream("id: 7\ndata: a\n\ndata: b\n\nid: x\0y\ndata: c\n\nid\ndata: d\n\n");
    expect(p.events.map((e) => e.id)).toEqual(["7", "7", "7", ""]);
  });
  it("accepts retry only when it is all digits", () => {
    expect(parseStream("retry: 3000\ndata: a\n\n").retry).toBe(3000);
    expect(parseStream("retry: 3s\ndata: a\n\n").retry).toBeUndefined();
  });
  it("dispatches nothing for a block without data, and keeps an empty data line", () => {
    const p = parseStream("event: ping\n\ndata:\n\n");
    expect(p.skipped).toBe(1);
    expect(p.events).toEqual([{ line: 3, type: "message", data: "", id: "" }]);
  });
  it("marks a final event with no blank line after it", () => {
    const p = parseStream("data: a\n\ndata: b");
    expect(p.events[1]).toMatchObject({ data: "b", incomplete: true });
  });
  it("strips a BOM and lists unknown fields", () => {
    const p = parseStream("\uFEFFdata: a\nfoo: 1\n\n");
    expect(p.events[0].data).toBe("a");
    expect(p.unknown).toEqual(["foo"]);
  });
  it("parses JSON data and leaves other data as text", () => {
    const p = parseStream('data: {"a":1}\n\ndata: [DONE]\n\n');
    expect(p.events[0].json).toEqual({ a: 1 });
    expect(p.events[1].json).toBeUndefined();
  });
});

describe("LLM streams", () => {
  it("joins Anthropic text deltas and reads usage and stop reason", () => {
    const r = joinLlm(parseStream(read("anthropic.txt")).events)!;
    expect(r).toMatchObject({ format: "Anthropic Messages stream", model: "claude-sonnet-4-5", text: "Hello, Ada. The kettle is on.", stop: "end_turn", deltas: 3 });
    expect(r.usage).toMatchObject({ input: 25, output: 15, total: 40 });
  });
  it("joins Anthropic tool input and thinking", () => {
    const ev = (o: object) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;
    const t = [
      ev({ type: "message_start", message: { model: "m", usage: { input_tokens: 1, output_tokens: 1 } } }),
      ev({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }),
      ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Hmm." } }),
      ev({ type: "content_block_start", index: 1, content_block: { type: "tool_use", name: "get_weather", input: {} } }),
      ev({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"city":' } }),
      ev({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"Kochi"}' } }),
    ].join("");
    const r = joinLlm(parseStream(t).events)!;
    expect(r.thinking).toBe("Hmm.");
    expect(r.tools).toEqual([{ name: "get_weather", args: '{"city":"Kochi"}' }]);
  });
  it("joins OpenAI Chat Completions chunks and reads the usage chunk", () => {
    const r = joinLlm(parseStream(read("openai-chat.txt")).events)!;
    expect(r).toMatchObject({ format: "OpenAI Chat Completions stream", model: "gpt-4o-mini-2024-07-18", text: "Tea for two", stop: "stop" });
    expect(r.usage).toMatchObject({ input: 12, output: 3, total: 15 });
  });
  it("joins OpenAI Responses deltas", () => {
    const r = joinLlm(parseStream(read("openai-responses.txt")).events)!;
    expect(r).toMatchObject({ format: "OpenAI Responses stream", model: "gpt-4.1-2025-04-14", text: "Milk first.", stop: "completed" });
    expect(r.usage).toMatchObject({ input: 37, output: 3, total: 40 });
  });
  it("joins Gemini chunks", () => {
    const t = 'data: {"candidates":[{"content":{"parts":[{"text":"Hi"}],"role":"model"}}],"modelVersion":"gemini-2.5-flash"}\r\n\r\ndata: {"candidates":[{"content":{"parts":[{"text":" there"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2,"totalTokenCount":6}}\r\n\r\n';
    expect(joinLlm(parseStream(t).events)).toMatchObject({ text: "Hi there", stop: "STOP", usage: { input: 4, output: 2, total: 6 } });
  });
  it("recognises nothing in a plain stream", () => {
    expect(joinLlm(parseStream("data: tick 1\n\ndata: tick 2\n\n").events)).toBeNull();
  });
});

describe("sse.parse op", () => {
  it("outputs the joined text for an LLM stream", async () => {
    const r = await ops.parse.run(read("anthropic.txt"), {}, ctx);
    expect(r.ok && r.out).toBe("Hello, Ada. The kettle is on.");
    expect(r.ok && r.stats).toContainEqual(["Events", "9"]);
  });
  it("fails clearly on empty input and on text with no data lines", async () => {
    const a = await ops.parse.run("  ", {}, ctx);
    const b = await ops.parse.run("event: ping\n\n", {}, ctx);
    expect(!a.ok && a.error.message).toContain("Paste a text/event-stream");
    expect(!b.ok && b.error.message).toContain("no data: field");
  });
});

describe("sse detector", async () => {
  const { detectors } = await import("../../src/detect/sse");
  const d = detectors[0];
  it("recognises streams and names the format", () => {
    expect(d.test(read("anthropic.txt").trim())).toEqual({ summary: "Event stream, 9 events, Anthropic stream", certain: true });
    expect(d.test(read("openai-chat.txt").trim())?.summary).toBe("Event stream, 6 events, OpenAI chat stream");
  });
  it("ignores one event and prose", () => {
    expect(d.test("data: only one")).toBeNull();
    expect(d.test("The data: field holds the payload.\n\nSee the spec.")).toBeNull();
  });
});
