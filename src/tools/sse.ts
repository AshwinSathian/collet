import { defineTool } from "../core/tool";

export default defineTool({
  id: "sse",
  name: "Event stream",
  group: "web",
  title: "Server-sent events viewer for text/event-stream and LLM streams",
  description: "Paste a raw text/event-stream response. Events in a table, JSON payloads parsed, and OpenAI, Anthropic or Gemini deltas joined into the final text.",
  blurb: "Read SSE transcripts and join streamed LLM output",
  aliases: ["sse", "server-sent events", "event-stream", "eventsource", "text/event-stream", "sse parser", "openai stream", "anthropic stream", "streaming response", "chat completion chunk"],
  kind: "bench",
  modes: [{ id: "parse", label: "Parse", op: "sse.parse" }],
  options: [],
  sample: `event: message_start
data: {"type":"message_start","message":{"model":"claude-sonnet-4-5","usage":{"input_tokens":25,"output_tokens":1}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, Ada."}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" The kettle is on."}}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":15}}

event: message_stop
data: {"type":"message_stop"}

`,
  check: "Hello, Ada. The kettle is on.",
  inLang: "plain",
  accept: ".txt,.sse,.log,text/event-stream,text/plain",
  related: ["json", "har", "headers", "jq"],
  prose: `Paste the body of a \`text/event-stream\` response: what \`curl -N\` prints, or a saved log. Each event becomes a row with its type, id and data, and data that is JSON is parsed so you can read it.

## Parsed the way a browser parses it

The parser follows the HTML standard's rules for EventSource: lines end in CRLF, LF or CR; \`data:\` lines in one event are joined with line breaks; one space after the colon is dropped; lines starting with a colon are comments; \`id\` carries forward to later events; \`retry\` counts only when it is all digits. A block with no \`data:\` line dispatches nothing, and a last event with no blank line after it is dropped by browsers. Collet shows both cases and says so, because they are common reasons a client misses an event.

## Streamed model output

If the events come from a model API, the deltas are joined into the final text, with tool-call arguments, reasoning text where the stream carries it, the stop reason and token usage when the stream reports it. Recognised formats:

- Anthropic Messages (\`content_block_delta\` with \`text_delta\`)
- OpenAI Chat Completions (\`chat.completion.chunk\`; usage needs \`stream_options.include_usage\`)
- OpenAI Responses (\`response.output_text.delta\`)
- Google Gemini with \`alt=sse\`

The page names the format it recognised. A stream that matches none is still shown as events. Token counts are the ones the API reported; Collet does not count tokens itself.`,
});
