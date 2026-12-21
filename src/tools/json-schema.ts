import { defineTool } from "../core/tool";

export default defineTool({
  id: "json-schema",
  name: "JSON Schema",
  group: "data",
  title: "JSON Schema validator and generator",
  description: "Validate JSON against a JSON Schema (draft 2020-12, 2019-09, 7 or 4) with errors linked to paths and lines, or infer a schema from sample JSON.",
  blurb: "Validate against a schema, or infer one from samples",
  aliases: ["json schema validator", "validate json schema", "json schema generator", "infer schema", "ajv", "schema from json", "jsonschema"],
  kind: "op",
  modes: [
    { id: "validate", label: "Validate", op: "json-schema.validate" },
    { id: "infer", label: "Infer", op: "json-schema.infer" },
  ],
  options: [
    { id: "draft", label: "Draft", type: "select", choices: [["auto", "From $schema"], ["2020-12", "2020-12"], ["2019-09", "2019-09"], ["7", "Draft 7"], ["4", "Draft 4"]], default: "auto", remember: true, when: { mode: ["validate"] } },
  ],
  secondInput: {
    id: "schema",
    label: "Schema",
    placeholder: '{"type": "object", "required": ["id"]}',
    sample: `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "email", "plan"],
  "properties": {
    "id": { "type": "integer" },
    "email": { "type": "string", "format": "email" },
    "plan": { "enum": ["free", "team", "enterprise"] },
    "seats": { "type": "integer", "minimum": 1 }
  }
}`,
  },
  sample: `{
  "id": 4821,
  "email": "ada@example.com",
  "plan": "team",
  "seats": 0
}`,
  check: "/seats  (line 5)",
  inLang: "json",
  inputLabel: "JSON document",
  accept: ".json,application/json,text/plain",
  related: ["json", "convert", "jq", "json-diff", "json-viewer"],
  prose: `In **Validate**, paste the document below and the schema in **Schema**. Each error gives the path in the document (\`/items/2/price\`), its line, the keyword that failed and where that keyword sits in the schema. When an error inside a nested object explains a failure, the outer "property does not match" message is left out so the list shows causes.

## Drafts

The draft comes from the schema's \`$schema\` when it names 2020-12, 2019-09, 7 or 4, and is 2020-12 otherwise. Choose a draft under **Draft** to override it; the notes say if that differs from what the schema declares.

Validation uses @cfworker/json-schema, which reads the schema instead of compiling it to code, so it runs under this page's strict content policy. \`format\` is checked as an assertion, so \`"format": "email"\` rejects strings that are not email addresses. \`$ref\` works within the schema; references to other files or URLs are not fetched.

## Infer

**Infer** writes a draft 2020-12 schema from the document. An array of objects is read as samples of one shape:

- A key present in every sample is \`required\`.
- Types seen at one place are combined, so a field that is sometimes null gets \`["string", "null"]\`. Integers and decimals together become \`number\`.
- \`format\` is added for \`date-time\`, \`date\`, \`email\`, \`uuid\` or \`uri\` only when every string sample matches.

An inferred schema describes the samples, not the rules behind them. Read it and tighten it (enums, ranges, patterns) before you rely on it.

## Big numbers

Integers beyond 2^53 are compared as doubles, so \`const\` and \`enum\` cannot tell 9007199254740993 from 9007199254740992.`,
});
