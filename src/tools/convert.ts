import { defineTool } from "../core/tool";

const FORMATS: [string, string][] = [["json", "JSON"], ["yaml", "YAML"], ["toml", "TOML"], ["csv", "CSV"], ["xml", "XML"], ["jsonl", "JSONL"]];

export default defineTool({
  id: "convert",
  name: "Convert data",
  group: "data",
  title: "Convert JSON, YAML, TOML, CSV, XML and JSONL",
  description: "Convert between JSON, YAML, TOML, CSV, XML and JSONL in your browser. The source format is detected, and the notes say what the target cannot hold.",
  blurb: "JSON, YAML, TOML, CSV, XML and JSONL, both ways",
  aliases: ["json to yaml", "yaml to json", "csv to json", "json to csv", "xml to json", "json to xml", "toml to json", "json to toml", "jsonl", "ndjson", "yml", "transform"],
  kind: "op",
  modes: [{ id: "convert", label: "Convert", op: "convert.convert" }],
  options: [
    { id: "from", label: "From", type: "select", choices: [["auto", "Detect"], ...FORMATS], default: "auto" },
    { id: "to", label: "To", type: "select", choices: FORMATS, default: "json", remember: true },
    { id: "indent", label: "Indent", type: "select", choices: [["2", "2 spaces"], ["4", "4 spaces"]], default: "2", remember: true },
    { id: "typed", label: "Typed CSV", type: "toggle", default: true, remember: true, help: "Read CSV numbers and true/false as JSON values" },
  ],
  sample: `# Service settings
service: billing
replicas: 3
owner_id: 12345678901234567890
defaults: &defaults
  timeout: 30
  retries: 2
endpoints:
  - path: /invoices
    <<: *defaults
  - path: /refunds
    timeout: 60
`,
  check: '"owner_id": 12345678901234567890',
  inLang: "yaml",
  accept: ".json,.jsonl,.ndjson,.yaml,.yml,.toml,.csv,.tsv,.xml,application/json,text/csv,text/xml,text/plain",
  related: ["json", "json-viewer", "jq", "sql", "json-schema"],
  prose: `Paste data in one format and choose the format you want under **To**. The source format is detected from the text; if the guess is wrong, set **From** yourself.

## What each format cannot hold

A conversion is only as good as the target allows, and the notes under the output say what changed:

- **Comments** in YAML, TOML, JSONC and XML are dropped. No target keeps them.
- **YAML anchors and aliases** (\`&name\`, \`*name\`, \`<<:\`) are expanded into copies.
- **TOML dates** become ISO 8601 strings. TOML has no null, so null values are left out, and it writes plain keys before sub-tables, so key order can change.
- **CSV** is flat. Nested objects and arrays become columns with dotted names (\`address.city\`, \`tags.0\`), and null becomes an empty cell. Reading CSV, numbers and \`true\`/\`false\` become JSON values unless you turn off **Typed CSV**; values such as \`007\` stay strings so nothing is lost.
- **XML** has no types. Attributes are written as \`@name\` keys and element text as \`#text\`, and every value read from XML is a string. A value without a single root element is wrapped in \`<root>\`.

## Big numbers

Integers larger than JavaScript can hold exactly, such as 64-bit IDs, are kept digit for digit between JSON, YAML, JSONL, CSV and XML. TOML integers stop at 64 bits, so anything larger is written as a string, and the notes say so. A decimal with more than 17 significant digits is rounded, and that is noted too.

## JSONL

JSON Lines holds one value per line. Reading it gives an array; writing it puts each array item on its own line.`,
});
