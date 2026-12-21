import { defineTool } from "../core/tool";

export default defineTool({
  id: "json-viewer",
  name: "JSON viewer",
  group: "data",
  title: "JSON viewer: tree view for large JSON files",
  description: "Browse JSON as a collapsible tree, search keys and values, and copy any node's path as jq or JSONPath. Opens files of hundreds of megabytes.",
  blurb: "Collapsible tree with search and jq/JSONPath paths, for big files too",
  aliases: ["json tree", "json explorer", "json browser", "view json", "json visualizer", "large json viewer", "json path finder", "jsonpath"],
  kind: "bench",
  modes: [{ id: "index", label: "View", op: "json-viewer.index" }],
  options: [],
  sample: `{
  "service": "billing",
  "version": "2.4.1",
  "owner": { "team": "payments", "oncall": ["ada@example.com", "grace@example.com"] },
  "regions": [
    { "name": "eu-west-1", "replicas": 3, "primary": true },
    { "name": "us-east-1", "replicas": 2, "primary": false, "flags": { "canary": true } }
  ],
  "limits": { "cpu": "500m", "memory": "1Gi", "requestsPerMinute": 12000 },
  "lastDeploy": "2024-11-03T09:14:00Z",
  "ledgerId": 9007199254740993
}`,
  check: "ledgerId: 9007199254740993",
  accept: ".json,.jsonc,.geojson,.har,application/json,text/plain",
  related: ["json", "jq", "json-diff", "convert", "sql"],
  prose: `Paste JSON or open a file, and it appears as a tree with the top level expanded. Select a row to see its path; **Copy jq** and **Copy JSONPath** put that path on the clipboard as \`.regions[1].flags.canary\` or \`$.regions[1].flags.canary\`. **Copy value** copies the selected node as formatted JSON.

## Keyboard

The tree is one tab stop. Up and Down move between rows, Right opens a node or moves into it, Left closes it or moves to its parent, Home and End go to the first and last row, and Enter or Space opens and closes.

## Search

Type in **Search** and press Enter. Keys and values that contain the text, in any case, are marked, the tree opens to the first match, and Enter or **Next** moves to the next one; Shift+Enter or **Previous** goes back. Values are matched as written in the file, so a string matches with its escapes (\`\\u00e9\`) as they appear.

## Large files

Opened files are parsed in a worker, not in the page, and the page draws only the rows on screen, so an array of a million items scrolls like a short one. A 30 MB file takes a few seconds to open; files of a few hundred megabytes work if the browser tab has the memory, roughly ten times the file size. Pasting is fine for small documents; for anything over a few megabytes use **Open file**, which skips the text box.

Numbers and strings are shown exactly as written in the file, so a 64-bit ID such as \`9007199254740993\` is not rounded. Comments and trailing commas are accepted. A key that appears twice in one object is shown twice and noted, since most parsers keep only the last one.`,
});
