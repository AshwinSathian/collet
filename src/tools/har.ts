import { defineTool } from "../core/tool";

export default defineTool({
  id: "har",
  name: "HAR viewer",
  group: "web",
  title: "HAR file viewer and sanitiser",
  description: "Open a .har file to see every request with timings, filter and sort it, then remove cookies, tokens and keys before you share it. Read in your browser.",
  blurb: "Browse a HAR file and strip credentials before sharing",
  aliases: ["har", "har viewer", "har analyzer", "har sanitizer", "har sanitiser", "redact har", "http archive", "network log", "save all as har", "har file"],
  kind: "bench",
  modes: [{ id: "table", label: "Requests", op: "har.table", cost: "run" }],
  options: [],
  sample: '{"log":{"version":"1.2","entries":[]}}',
  check: "api.shop.example",
  accept: ".har,.json,application/json",
  related: ["headers", "json-viewer", "sse", "url", "secrets"],
  prose: `Open a HAR file saved from the network panel (Chrome and Edge: **Export HAR**; Firefox and Safari: **Save All As HAR**), or paste one. Files of tens of megabytes work: the file is parsed in a worker and the table shows only the rows on screen.

## Reading it

Each request shows method, status, type, host and path, size and time, with a bar for when it started and how long it took. Filter by status class, resource type or text in the URL, and sort by any column. Select a row to see its request and response headers, query parameters, request body, response body (the first 200 KB) and the timing phases.

## Sanitising before you share

A HAR file holds everything the browser sent and received, including session cookies and access tokens, which is why support teams ask for one and why sharing one as-is can hand over your login. **Find credentials** searches for:

- Cookie, Set-Cookie and Authorization headers, and headers named like tokens, keys or sessions
- every cookie value
- query parameters and form or JSON fields named like tokens, keys, secrets, passwords or codes
- known key formats (cloud provider keys, GitHub tokens, private keys, JWTs) anywhere in headers, URLs and bodies
- any other place the same value appears

It lists every item with where it was found, and **Save sanitised HAR** writes a copy with each value replaced by \`[REDACTED]\`. The rules are patterns and will miss things: a password in a field named \`p\`, or personal data in a response. Read the list, and skim the file, before you send it.

Cloudflare publishes a HAR sanitiser that also runs in the browser; this one adds the viewer and the list of what is removed.`,
});
