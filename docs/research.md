# Collet: research behind the plan

Date: 2026-12-22. Gathered by three research agents and checked against primary sources where noted. Items marked (unverified) could not be confirmed and must not be repeated in public copy.

## 1. The field

| Product | What it does well | Where it falls short |
|---|---|---|
| it-tools (41.5k stars) | Broad, clean, self-hostable; the usual Hacker News answer | Last release v2024.10.22. The last commit (Feb 2026) was a README edit. 886 open issues. "Is this project dead?" (Aug 2025) has no maintainer reply. No chaining. Open requests: X.509 decoder, Ed25519 SSH keys, YAML validator. |
| CyberChef (36.8k stars) | The only real chaining tool. Recipe and input live in the URL hash. Active (v11.7.0, 2026-12-07) | Built for security analysts. Mobile UI issue open since 2017, PWA request since 2020. No zstd, brotli or JWE. No schema tooling. |
| DevToys (32k stars) | Native, offline, detects clipboard content | Desktop install only. Last release Jan 2026. |
| DevUtils | Polished, detects clipboard content | macOS only, paid |
| transform.tools (9.2k stars) | 64 type and schema conversions | Last commit Jan 2026. Conversions only. Does not say where conversion runs. |
| jam.dev/utilities | 36 clean tools, Cmd+K, HAR viewer | A funnel for Jam. Shallow tools, no chaining, no in-browser claim on the page. |
| 10015.io | Large search footprint | 817 tools, 20 of them for coding. Some run server-side. |
| CodeBeautify, JSONFormatter.org | Rank for nearly every query | See section 2. |
| JSON Crack (44.7k stars) | Graph view of JSON | Node limit on the free version, upsell to a paid product |
| regex101, crontab.guru, jwt.io | Best single-purpose tools (from memory, not rechecked) | regex101 saves to its server. crontab.guru handles 5 fields and no time zones. jwt.io has no JWK or JWE workflow. |
| 2025-26 newcomers (Prism.Tools, LocallyTools, Toolbit and others) | "Privacy-first, N tools" | Near-identical. Prism.Tools (380 points on HN, Jan 2026) was criticised for third-party requests, a QR tool that called a server, dark mode only, three-line textareas and a broken tool. |

Hoppscotch, webhook.site, HTTPie web and bundlephobia need a server and are out of scope.

Thread quoted below: https://news.ycombinator.com/item?id=46511469

## 2. The privacy record

watchTowr Labs reported on 25 Nov 2025 that JSONFormatter.org and CodeBeautify exposed saved pastes at enumerable URLs through a "Save" feature and a public "Recent Links" page. The researchers pulled more than 80,000 submissions (over 5 GB): Active Directory credentials, cloud keys, private keys, CI secrets and admin JWTs from government, banking and security vendors. Canary AWS keys they planted were used by a third party 48 hours later.

- https://labs.watchtowr.com/stop-putting-your-passwords-into-random-websites-yes-seriously-you-are-the-problem/
- https://www.bleepingcomputer.com/news/security/code-formatters-expose-thousands-of-secrets-from-banks-govt-tech-orgs

What this means for Collet: every clone now says "runs in your browser", and readers distrust it. HN commenters on the Prism.Tools thread wrote "Every single third-party request is a potential attack vector" and "This is how malware gets injected when the rug gets pulled out". The claim only counts if a visitor can check it.

A mid-2026 story that the JSON Formatter Chrome extension added tracking rests on one competitor's blog post (unverified). Do not cite it.

## 3. Demand

No keyword data was found. This ranking is inferred from overlap across competitor catalogues, issue trackers and listicles, and Search Console should replace it after launch.

- Daily: JSON format and validate, Base64, URL encode and parse, JWT decode, UUID, Unix time, hashes, regex test, text diff, JSON to and from YAML, CSV, XML, TOML.
- Weekly: cron, SQL format, case and string utilities, colour convert and contrast, HTML entities, number base, QR, random strings, Markdown preview, JSON to TypeScript, curl to code, bcrypt and argon2.
- Reached for and poorly served: X.509, PEM and CSR decode; SSH and key generation; CIDR and IPv6; HAR viewing; JSONL; gzip, brotli, zstd; jq and JSONPath; JSON Schema; protobuf decode; source-map decoding of stack traces.

## 4. Gaps nobody fills well

1. Paste-anything detection that opens the right tool. The desktop apps do it. On the web, CyberChef's Magic operation guesses encodings inside a recipe (from memory, not rechecked); none of the toolboxes reviewed routes a paste to a tool.
2. Chaining with a modern UI. Only CyberChef has it.
3. Large inputs. Complaints of freezes at 10 to 50 MB recur (anecdotal thresholds). No general toolbox was found that handles 100 MB.
4. Real engines in one place: jq, SQLite, Prettier, zstd, brotli, more than one regex flavour.
5. Source-map decoding of stack traces. No toolbox has it, and source maps are the kind of file people should not upload.
6. Certificates and JOSE: X.509 chains, ASN.1, CSR, JWK to PEM, JWE. Requested in both it-tools and CyberChef, unmet in both.
7. HAR analysis with secret redaction. Cloudflare publishes a client-side HAR sanitiser (https://blog.cloudflare.com/introducing-har-sanitizer-secure-har-sharing/); no toolbox reviewed pairs a viewer with redaction.
8. Secret awareness. No tool was seen warning that pasted text looks like a live key before it is shared.
9. Cron with time zones, daylight-saving changes and the 6-field, Quartz and AWS dialects.
10. Keyboard-first use. Most sites are click-driven.

What people in the HN thread asked for: a name they can remember ("I can never seem to remember their name"), no uploads, no size limits, an MIT-style licence, and a CLI or editor extension.

## 5. Platform facts (checked 2026-12-22)

Sources: npm registry for versions and dates, webstatus.dev for Baseline, MDN browser-compat-data 8.1.14 for browser versions. JS sizes were bundled with esbuild 0.28.2 and gzipped.

### Astro and Cloudflare

- Astro 7.5.2 (2026-12-15). Vite 8 with Rolldown, Rust `.astro` compiler. The Rust compiler no longer corrects invalid HTML. https://astro.build/blog/astro-7/
- A static site needs no Cloudflare adapter. https://docs.astro.build/en/guides/deploy/cloudflare/
- Astro's own `security.csp` emits a meta tag and does not support `<ClientRouter />`. Collet sets its policy in `_headers` instead, as Lathe does.
- Cross-document view transitions became Baseline newly available on 2026-12-08 (Chrome 126, Safari 18.2, Firefox 162).
- Workers static assets: 25 MiB per file, 20,000 files on the free plan, 100 `_headers` rules. Default caching is `max-age=0, must-revalidate`. https://developers.cloudflare.com/workers/platform/limits/
- Astro's Cloudflare guide now uses the `cf` CLI (1.2.0) with `cloudflare.config.ts`. One secondary report says a migrated project lost settings; a new project has nothing to migrate.

### UI layer

Cost of a one-button counter, gzip: vanilla 0, Solid 5.3 KB, Preact with hooks 5.7 KB, Lit 6.1 KB, Preact with signals 8.4 KB, Svelte 24.5 KB. `@astrojs/lit` was last published in 2024.

### Editors

| Editor | Version | Size |
|---|---|---|
| CodeJar | 5.0.0 | 3.1 KB gzip |
| prism-code-editor (JSON, brackets, commands) | 5.4.1 | 7.6 KB gzip |
| CodeMirror 6 basicSetup + JSON | view 6.44.3 | 138 KB gzip |
| Monaco | 0.58.0 | 80 MB unpacked |

No editor was benchmarked on 10 to 100 MB documents (unverified). The CSS Custom Highlight API (Baseline 2026-03) and `field-sizing` (Baseline 2026-06) make a plain textarea with highlights workable for small inputs.

### Engines

| Need | Package | Size |
|---|---|---|
| jq | jq-wasm 3.0.0-jq-1.8.2, MIT | 0.93 MB wasm |
| SQL | @sqlite.org/sqlite-wasm 3.55.0, Apache-2.0 | 0.91 MB wasm |
| Formatting | prettier 3.10.3 standalone, MIT | plugins 0.9 to 1.8 MB each |
| SQL formatting | sql-formatter 15.10.1, MIT | 77 KB gzip |
| YAML, TOML, JSONC | yaml 2.9.1, smol-toml 1.9.1, jsonc-parser 3.3.1 | 31.7, 6.7, 4.5 KB gzip |
| JSON Schema | @cfworker/json-schema (not measured, unverified) | ajv 8.20.0 is 40.6 KB gzip but compiles schemas with `new Function`, which the policy forbids (https://ajv.js.org/security.html) |
| Streaming JSON | @streamparser/json | 6.3 KB gzip |
| Hashes | hash-wasm 4.13.0, MIT | argon2id 11.5 KB; bcrypt, blake3 and sha3 20.9 KB gzip |
| X.509, JOSE | @peculiar/x509 3.1.0, jose 6.3.1 | 57 and 7.7 KB gzip |
| zstd, brotli, zip | @bokuweb/zstd-wasm 0.0.28, brotli-wasm 3.0.1, fflate 0.8.4 | 0.25 MB, 1.06 MB, 6.8 KB gzip |
| Regex (linear time) | re2js 2.11.0, MIT, pure JS | not measured |
| Diff | diff 9.0.0 | 4.5 KB gzip |
| Fuzzy search | @leeoniya/ufuzzy 1.0.19 | 4.4 KB gzip |

Too large to self-host under the 25 MiB limit: DuckDB-WASM (35.6 to 41.3 MB) and Biome WASM (66.5 MB). Too heavy for the benefit: esbuild-wasm (14 MB), SWC (18.6 MB), lightningcss-wasm (15.8 MB), PGlite (15.8 MB with data), Ruff (11 MB). `@anthropic-ai/tokenizer` was last published in 2023 and is not accurate for current Claude models.

### Web platform

- Widely available: `<dialog>`, `<search>`, container queries, `color-mix`, `light-dark()`, OPFS, CompressionStream (gzip and deflate only), Web Locks, async clipboard.
- Newly available: Popover, `@starting-style`, invoker commands, Navigation API, Trusted Types, `@scope`, custom highlights, `field-sizing`, anchor positioning, cross-document view transitions, Temporal, `Uint8Array` base64 and hex, `RegExp.escape`, JSON source text access, URLPattern.
- Chromium only: Speculation Rules prerender (Safari 27.3 prefetches, Firefox does nothing), File System Access pickers, PWA file handlers and share target, Window Controls Overlay.
- WebCrypto: Ed25519 and X25519 are in all three engines. SHA-3 and Argon2 in WebCrypto are unverified, so hash-wasm covers them. Brotli in CompressionStream is missing from Chrome; zstd is missing everywhere.
- Chrome's built-in AI APIs have no Firefox or Safari equivalent. WebMCP's shipped status is unverified. Neither is used in v1.
- Only threaded WASM needs COOP and COEP. SQLite's `opfs-sahpool` VFS needs neither.

### Search

- Google's spam policy names "substantially similar pages" (doorway abuse) and scaled content. One page per hash algorithm or per conversion pair is the risk. https://developers.google.com/search/docs/essentials/spam-policies
- The software-app rich result requires `aggregateRating` or `review`. Collet has neither and will not invent them. FAQ and HowTo are gone from Google's gallery.
- Ahrefs found 97% of llms.txt files got no requests in May 2026 (secondary reporting).
- IndexNow reaches Bing, Yandex, Naver and Seznam, not Google.

### Tooling

- `@astrojs/check` 0.9.12 accepts TypeScript 5 and 6 only. TypeScript 7.1.2 can check `.ts` files, as in Lathe.
- @playwright/test 1.66.1, @axe-core/playwright 4.14.1, vitest 5.1.2, @biomejs/biome 2.6.11 (supports `.astro` since 2.3).

## 6. What Lathe taught

From Lathe's `docs/v1-review.md`, `docs/expansion-plan.md` and the native-shell spec:

- v0.1.4 failed its own v1 bar with 21 blockers. The ones that apply here: free text was stored with settings; results went stale after a settings change; raw engine errors reached the user; editors could not be reached by keyboard; focus fell to `<body>`; no cancel; the offline claim was overstated; the service-worker cache grew without bound; near-duplicate conversion pages; one shared OG card.
- A pre-publication audit of about 120 claims found 18 false or overstated.
- The first shell put the action button below the fold and made home nine phone screens tall.
- "Stop competing on tool count."
- The 25 MiB limit forced ONNX onto a CDN, which then needed its own CSP exception.
- Cloudflare's JS Detections injects an inline script that the CSP blocks. It cannot be turned off for this zone.

## 7. Name

Collet: the clamp that holds interchangeable tools in a spindle. No well-known developer product uses it (the largest GitHub repo by that name has 57 stars). The npm name is taken, so a later CLI would need a scoped name. Domain and trademark were not checked. Rejected: Anvil, Chuck, Burr, Mill, Gauge (all taken by developer products), Arbor and Mandrel (moderate conflicts).
