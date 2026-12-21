# Collet: tool catalogue

Date: 2026-12-22. Status: planned, nothing built.

Version 1 has 35 tools. Each tool is one page. Variants that differ only by an option (hash algorithm, case style, encoding) are options on one page, never separate pages, because Google's doorway policy names "substantially similar pages" and Lathe was marked down for exactly that.

"Chainable" means the tool exposes at least one op that can be a pipeline step.

Two kinds of page exist. Most tools use the generic workbench (input pane, options row, output pane). These thirteen are bench tools with their own view inside the same frame: `json-viewer`, `json-diff`, `sql`, `har`, `headers`, `sourcemap`, `sse`, `cert`, `cron`, `diff`, `regex`, `cidr`, `unicode`. A bench tool can still expose a chainable op (`regex` exposes replace).

A second input (a schema, a key, a filter, the other side of a comparison in an op) is a text option on the tool. Options that hold secrets are flagged `secret`: never stored, never put in a share link. A tool with several ops (encode and decode, generate and inspect) has a mode select, and the mode is detected from the input where it can be.

## JSON and data

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `json` | JSON format, validate, minify | Accepts comments and trailing commas (JSONC) and says what it removed. Error points at the line and column with a plain-language cause. Sort keys. Keeps big integers exact by reading source text instead of going through `Number`. | native, jsonc-parser | yes |
| `json-viewer` | JSON tree viewer | Collapsible tree, search, copy the path of any node as jq or JSONPath. Opens files too large for the editor (see large inputs in plan.md). | @streamparser/json | no |
| `json-diff` | JSON diff | Compares structure, ignoring key order and whitespace. Output as a tree or as RFC 6902 JSON Patch. | own code | no |
| `jq` | jq playground | The real jq 1.8, with the filter in the share link. | jq-wasm | yes |
| `json-schema` | JSON Schema validate and infer | Validates a document against a schema with errors linked to paths. Infers a draft 2020-12 schema from samples. | @cfworker/json-schema | yes (validate) |
| `convert` | Convert JSON, YAML, TOML, CSV, XML, JSONL | One tool, source format detected. Reports what the target format cannot carry (comments, dates, key order, nulls in CSV). XML uses one documented mapping (attributes as `@name`, text as `#text`). | yaml, smol-toml, an XML parser and a CSV parser to be chosen in slice 3 | yes |
| `sql` | SQL playground | Drop CSV, JSON or a `.sqlite` file and query it with SQLite. Results as a table, export as CSV or JSON. | sqlite-wasm | no |

No per-pair landing pages (`json-to-yaml` and the like) in version 1. They are the near-duplicate pages the plan rules out. One may be added later if Search Console shows demand and it has something of its own to say.

## Encode and decode

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `base64` | Base64 | Text or file, standard and URL-safe, tolerant of missing padding and line breaks. Decoded bytes are sniffed: an image is shown, JSON is offered to the JSON tool. | native `Uint8Array.fromBase64` behind a helper with a fallback | yes |
| `url` | URL parse and encode | Splits a URL into parts with an editable query table that rewrites the URL. Shows which characters each of `encodeURI`, `encodeURIComponent` and form encoding would change. Shows the ASCII (punycode) form of an international host. | native `URL` | yes |
| `escape` | Escape and unescape | Target chosen by option: JSON string, JavaScript, HTML entities, shell, regex, SQL, CSV. | own code | yes |
| `bytes` | Hex, Base32, Base58, binary | Byte view with offsets, as `xxd` prints it. Text encoding selectable. | own code | yes |
| `unicode` | Unicode inspector | Code points, names, UTF-8 and UTF-16 bytes, normal forms. Flags invisible characters, bidirectional controls and look-alike letters, which is what breaks a pasted identifier. | bundled name table, lazy | no |
| `compress` | gzip, deflate, brotli, zstd | Compress and decompress text or files, with the ratio. gzip and deflate stream at any size; brotli and zstd work in memory and have a size limit set in slice 7. | CompressionStream, brotli-wasm, zstd-wasm | yes |

## Web and HTTP

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `jwt` | JWT decode, verify, sign | Claims with times shown in local and UTC. Verify against a pasted key or JWKS. Warns on `alg: none`, expired tokens and HS256 with a short secret. Sign test tokens. The key is a `secret` option. | jose | yes (decode) |
| `jwk` | JWK and PEM converter | JWK to PEM and back for PKCS#8 and SPKI, RFC 7638 thumbprint, public key from private. Older PKCS#1 and SEC1 PEM files are re-wrapped with the ASN.1 library first. | jose, @peculiar/x509's ASN.1 | yes |
| `har` | HAR viewer and redactor | Request table with timings, filter by status, type and host. Finds cookies, tokens and keys, exports a sanitised HAR, and lists what it removed so the person can review it before sharing. Cloudflare publishes a client-side HAR sanitiser; Collet's adds the viewer and the review list. | own code plus the secret scanner | no |
| `headers` | HTTP header explainer | Paste response headers. Explains CSP directive by directive, CORS, caching and cookies, and lists missing security headers. | own code | no |
| `sourcemap` | Stack trace decoder | Paste a minified stack trace, drop the `.map` files, get the original file, line and column for each frame, and the symbol name where the map records one. | source-map-js (verify at build) | no |
| `sse` | Event-stream viewer | Paste a raw `text/event-stream` transcript. Events as a table, JSON payloads parsed, deltas from streaming LLM APIs joined into the final text. | own code | no |

## Crypto and security

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `hash` | Hash and HMAC | Every digest at once (MD5, SHA-1, SHA-2, SHA-3, BLAKE3) for text or a streamed file of any size. Paste an expected digest and it says which algorithm matches. | hash-wasm (WebCrypto's digest cannot stream) | yes |
| `password-hash` | bcrypt, argon2id, scrypt | Generate and verify. Decodes the parameters inside an existing hash string. | hash-wasm | no |
| `cert` | Certificate inspector | X.509 certificates, chains, CSRs and keys in PEM or DER. Subject, SANs, validity with days left, key usage, fingerprints, and the raw ASN.1 tree. | @peculiar/x509 | no |
| `keys` | Key generator | RSA, P-256, P-384, Ed25519, X25519. Private keys as PKCS#8 PEM or JWK. Public keys also in OpenSSH format for RSA, ECDSA and Ed25519. | WebCrypto, own OpenSSH public-key encoder | no |
| `random` | Passwords, tokens, bytes | `crypto.getRandomValues` only. Shows entropy in bits for the chosen alphabet and length. | native | no |
| `secrets` | Secret scanner | Paste a log, `.env` or config. Lists what looks like a live credential and why, and returns a redacted copy. | own rules | yes (redact) |

## IDs and time

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `uuid` | ID generator and inspector | Generate UUID v4, v7 and v5, ULID, NanoID. Paste any ID and it names the kind and decodes what is inside: UUID version and timestamp, ULID time, Snowflake time, worker and sequence. | native | yes (generate) |
| `time` | Timestamp converter | Epoch seconds, milliseconds, microseconds and nanoseconds, ISO 8601, RFC 2822, detected on paste. Any IANA zone, with offsets and the next daylight-saving change. | Temporal, polyfill loaded only when absent | yes |
| `cron` | Cron explainer | 5-field, 6-field, Quartz and AWS dialects. Plain-language reading and the next 10 runs in a chosen zone. A run that falls in a daylight-saving gap or overlap is marked, with a note that schedulers differ on what happens. AWS expressions are evaluated in UTC, as AWS does. | own code | no |

## Text

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `diff` | Text diff | Line, word and character level. Side by side or unified. Ignore whitespace or case. Export a patch. | diff | no |
| `regex` | Regex tester | JavaScript flavour (native, with the `v` flag) and RE2 flavour (Go's syntax, linear time). Match table with groups, replace preview. Runs in a worker and stops a runaway pattern after 2 seconds, saying that it timed out and that nested quantifiers are the usual cause. | native, re2js | yes (replace) |
| `text` | Text operations | Case styles, sort, dedupe, reverse, trim, number lines, wrap, slugify, count characters, bytes, words and lines. Each is an op, so they chain. | own code | yes |

## Code

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `format` | Code formatter | JavaScript, TypeScript, CSS, HTML, Markdown, YAML, GraphQL through Prettier; SQL through sql-formatter with a dialect option. The language is chosen from a list and remembered; Prettier cannot detect it from content. Each plugin loads on first use. | prettier, sql-formatter | yes |

## Numbers, network, colour

| Slug | Tool | Beyond the basics | Engine | Chainable |
|---|---|---|---|---|
| `number` | Number inspector | Bases 2 to 36 with BigInt. The IEEE 754 bits of a float with sign, exponent and mantissa, and the exact decimal value stored, which answers "why is 0.1 + 0.2 wrong". | native | yes |
| `cidr` | CIDR calculator | IPv4 and IPv6. Range, mask, host count, whether an address is inside, split into subnets, private and reserved ranges named. | own code | no |
| `color` | Colour converter and contrast | Hex, RGB, HSL, OKLCH, Display P3. WCAG 2 contrast for a pair, with the nearest passing colour. | own parser and conversions (workers have no CSS parser) | yes |

## After version 1

Ordered by expected use. Search Console decides the real order.

| Tool | Note |
|---|---|
| JSON to TypeScript and Zod | transform.tools' main use; needs a type-inference library choice |
| curl to code | curlconverter depends on tree-sitter; size to be measured |
| QR generate and read | |
| Markdown preview | Rendered in a sandboxed iframe |
| Token counter | gpt-tokenizer covers OpenAI encodings. No accurate offline tokenizer exists for current Claude models, and the page must say so. |
| Structured-output schema linter | Checks a JSON Schema against the subset each LLM API accepts. The rules change; look them up at build time. |
| MCP config validator | |
| JWE decrypt | |
| TOTP generator | |
| age encrypt and decrypt | |
| Minify (JS, CSS, HTML) | terser |
| Semver range tester, glob tester, gitignore tester, chmod | Small ops |
| JSONPath (RFC 9535) | jq covers most of it |
| Protobuf decode without a schema | |
| User-agent parser, URLPattern tester | |
| CSS `clamp()` and `linear()` easing generators | |
| Tree-sitter syntax tree viewer | |
| Duration and date arithmetic | |

## Not planned

- DuckDB and Biome: their WASM files exceed Cloudflare's 25 MiB limit, and loading from a CDN would break the no-third-party rule.
- API clients, webhook receivers, package-size lookups, DNS and WHOIS: they need a server.
- Lorem ipsum, fake-data and meme-style generators: every clone has them and they add nothing here.
- On-device AI: Chrome's built-in model APIs have no Firefox or Safari equivalent.
