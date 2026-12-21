import { defineTool } from "../core/tool";

export default defineTool({
  id: "json",
  name: "JSON format",
  group: "data",
  title: "JSON formatter and validator",
  description: "Format, validate and minify JSON in your browser. Exact big numbers, line and column for every error, comments and trailing commas handled. Nothing is uploaded.",
  blurb: "Format, validate and minify, with exact numbers and clear errors",
  aliases: ["json formatter", "prettify", "beautify", "pretty print", "validate json", "json lint", "minify json", "jsonc"],
  kind: "op",
  modes: [
    { id: "format", label: "Format", op: "json.format" },
    { id: "minify", label: "Minify", op: "json.minify" },
  ],
  options: [
    { id: "indent", label: "Indent", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]], default: "2", remember: true, when: { mode: ["format"] } },
    { id: "sort", label: "Sort keys", type: "toggle", default: false, remember: true },
    { id: "loose", label: "Allow comments", type: "toggle", default: true, remember: true },
  ],
  sample: '{"id":9007199254740993,"name":"Ada","tags":["math","engines"],// a comment\n"active":true,"ratio":1.10,}',
  check: '"id": 9007199254740993',
  inLang: "json",
  accept: ".json,.jsonc,application/json,text/plain",
  related: ["json-viewer", "jq", "json-diff", "convert", "json-schema"],
  prose: `Paste JSON on the left and the formatted result appears on the right as you type. Switch to **Minify** to strip every space, or turn on **Sort keys** to order object members alphabetically, which makes two documents easier to compare.

## Numbers stay exactly as written

Most formatters run your text through \`JSON.parse\` and back, which turns \`9007199254740993\` into \`9007199254740992\` and \`1.10\` into \`1.1\`. Collet parses the text itself and keeps every number and string character for character, so IDs from databases and APIs that use 64-bit integers come out unchanged.

## Errors you can act on

An error names the line and column, quotes what was found, and says what would fix it: a missing comma between two members, a key without quotes, a single-quoted string, \`undefined\` or \`NaN\` where JSON has no such value. **Go to error** selects the spot in the input.

## Comments and trailing commas

Configuration files such as \`tsconfig.json\` allow comments and trailing commas (often called JSONC). With **Allow comments** on, Collet accepts them and tells you how many it removed to produce strict JSON. Turn it off to check that a file is strict JSON.

## Duplicate keys

JSON allows an object to repeat a key, and \`JSON.parse\` silently keeps the last value. Collet points out each repeated key and its line.

Everything runs in a worker inside this page. Large files can be opened with **Open file**; above a few megabytes the tool waits for you to press Run instead of updating on every keystroke.`,
});
