import { defineTool } from "../core/tool";

export default defineTool({
  id: "jq",
  name: "jq",
  group: "data",
  title: "jq playground",
  description: "Run jq 1.8 filters on JSON in your browser. The real jq compiled to WebAssembly, with raw, compact and slurp output, and the filter kept in the share link.",
  blurb: "The real jq 1.8, with the filter in the share link",
  aliases: ["jq online", "jq play", "jqplay", "json query", "jq filter", "jq tester", "jsonpath", "select json"],
  kind: "op",
  modes: [{ id: "run", label: "Run", op: "jq.run" }],
  options: [
    { id: "raw", label: "Raw output (-r)", type: "toggle", default: false, remember: true },
    { id: "compact", label: "Compact (-c)", type: "toggle", default: false, remember: true },
    { id: "slurp", label: "Slurp (-s)", type: "toggle", default: false },
    { id: "sort", label: "Sort keys (-S)", type: "toggle", default: false, remember: true },
  ],
  secondInput: {
    id: "filter",
    label: "Filter",
    placeholder: ".items[] | select(.price > 10) | .name",
    sample: '[.orders[] | select(.total > 50) | {id, customer: .customer.name, total}]',
  },
  sample: `{
  "orders": [
    { "id": 9007199254740993, "customer": { "name": "Ada" }, "total": 120.5, "items": ["lamp", "desk"] },
    { "id": 9007199254740994, "customer": { "name": "Grace" }, "total": 18 },
    { "id": 9007199254740995, "customer": { "name": "Linus" }, "total": 64.25, "items": ["chair"] }
  ]
}`,
  check: '"id": 9007199254740993',
  inLang: "json",
  inputLabel: "JSON input",
  accept: ".json,.jsonl,.ndjson,application/json,text/plain",
  related: ["json", "json-viewer", "convert", "json-schema", "sql"],
  prose: `Type a filter in **Filter** and paste JSON below it; the output updates as you type. This is jq 1.8.2 itself, compiled to WebAssembly and run in a worker in this page, so filters behave exactly as on the command line, including \`@csv\`, \`@base64d\`, \`paths\`, \`reduce\`, \`limit\` and \`getpath\`.

## Options

- **Raw output (-r)** prints strings without quotes, one per line, which is what you want before piping to another command.
- **Compact (-c)** prints each result on one line.
- **Slurp (-s)** reads every input value into one array first. Use it with JSON Lines, or with several values pasted one after another.
- **Sort keys (-S)** orders object keys in the output.

## Numbers

jq 1.8 keeps the original text of a number it does not change, so a 64-bit ID such as \`9007199254740993\` passes through \`.id\` intact. Arithmetic on such a number converts it to a double first, as jq does everywhere.

## Errors

A mistake in the filter is reported with the column jq gives, for example "Filter error (filter line 1, column 8): syntax error, unexpected end of file". A problem in the JSON points at its line and column in the input. A runtime error, such as indexing a number with a string, names the value jq could not handle; adding \`?\` after a step skips such values.

The filter travels in the share link; the JSON input does not.`,
});
