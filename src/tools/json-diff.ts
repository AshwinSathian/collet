import { defineTool } from "../core/tool";

export default defineTool({
  id: "json-diff",
  name: "JSON diff",
  group: "data",
  title: "JSON diff: compare two JSON documents",
  description: "Compare two JSON documents by structure, ignoring key order and whitespace. Lists each change with its path and line, and writes an RFC 6902 JSON Patch.",
  blurb: "Structural compare, with a JSON Patch of the changes",
  aliases: ["json compare", "compare json", "json difference", "json patch", "rfc 6902", "jsondiff", "diff json online"],
  kind: "bench",
  modes: [{ id: "diff", label: "Compare", op: "json-diff.diff" }],
  options: [{ id: "show", label: "Show", type: "select", choices: [["changes", "Changes"], ["patch", "JSON Patch"]], default: "changes", remember: true }],
  sample: `{
  "id": 9007199254740993,
  "name": "billing",
  "replicas": 2,
  "tags": ["prod", "eu"],
  "limits": { "cpu": "500m", "memory": "1Gi" }
}`,
  check: ".limits.memory",
  inLang: "json",
  accept: ".json,application/json,text/plain",
  related: ["json", "diff", "json-viewer", "jq", "json-schema"],
  prose: `Paste the old document on the left and the new one on the right. The comparison follows the structure, not the text, so reordered keys, different indentation and \`1.0\` against \`1\` are not reported as changes.

## How values are matched

- Object members are matched by key, in any order.
- Array items are matched by position: item 3 is compared with item 3. Inserting one item near the start of a long array therefore shows every later item as changed, followed by one addition at the end. This is how JSON Patch addresses arrays, and it keeps the patch correct.
- Strings are compared after escapes are decoded, so \`"\\u00e9"\` equals \`"é"\`. Integers of any size are compared exactly, so \`9007199254740993\` and \`9007199254740992\` differ, as they should.

## Output

**Changes** lists each difference with its path written as jq would (\`.limits.memory\`, \`.tags[1]\`), the old and new values, and the line on each side. Select a row to see where it is.

**JSON Patch** writes the same changes as an RFC 6902 patch: \`add\`, \`remove\` and \`replace\` operations with RFC 6901 pointers such as \`/limits/memory\`. Applied to the left document in order, it gives the right one. Removals from an array run from the last index down, so every index is still valid when its turn comes. Values in the patch keep their original text, including big numbers.

Comments and trailing commas are accepted on both sides and ignored.`,
});
