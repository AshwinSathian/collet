# Collet: plan

Date: 2026-12-22. Status: awaiting approval. Nothing is built.

Collet is a set of developer utilities that run entirely in the browser: a sibling of Lathe for people who work on software. This document is written so that a fresh session can build from it. Evidence is in [research.md](research.md), the catalogue in [tools.md](tools.md), the interface in [design.md](design.md).

## 1. The case against building it, and the answer

A plain toolbox should not be built. it-tools has 41.5k stars, and at least a dozen sites launched in 2025 and 2026 with the pitch "privacy-first, N tools in your browser". They are near-identical, readers no longer believe the privacy line, and the incumbents win search on domain age. Lathe's own expansion plan reached the same conclusion for image tools: "Stop competing on tool count."

Collet is worth building only where the field is empty. Research found five such places:

1. **It reads what you paste.** Paste a token, a timestamp, a certificate or a cron line and it names the thing and opens the right tool with the answer showing. Desktop apps do this; none of the web toolboxes reviewed does.
2. **Tools chain.** The output of one step feeds the next, and the chain is a link. Only CyberChef does this, with an interface built for malware analysts.
3. **The privacy claim is narrow and can be checked.** The policy blocks fetches to any other origin, a panel lists the requests the document made, the site works with the network off, and a scanner warns before a secret goes into a link. The 2025 leak of 80,000 pastes from JSONFormatter and CodeBeautify is the reason this matters.
4. **It opens files that freeze other sites.** Ops run off the main thread and large files stream.
5. **It has the tools people cannot find:** a stack-trace decoder for source maps, a certificate and ASN.1 inspector, JWK and JWKS handling, a HAR redactor, cron with time zones and dialects, real jq and SQLite.

If slices 2, 5 and 7 below fail their checks, what is left is a clone. The owner reviews the result of each of those three slices and decides whether to go on (section 12).

## 2. Goals

1. From a paste on the home page to a correct, readable answer without choosing a tool, for the formats in design.md section 4.
2. Every op runs off the main thread and can be cancelled. Typing never blocks on an op.
3. No fetch, XHR, beacon, image or script request goes to another origin, on any page, and a test proves that no request carries input bytes.
4. Every tool works by keyboard alone and passes axe in Chromium, WebKit and Firefox.
5. A pipeline of ops can be built, run and shared as a link that holds no input unless the person adds it.
6. Each tool page stands alone for search: its own title, prose, and a working tool in the first viewport.
7. Published limits are measured ones. `docs/limits.md` is generated from a benchmark, not written by hand.

## 3. Non-goals

- Accounts, sync, saved pastes on a server, analytics, ads.
- Tools that need a server (API client, webhook receiver, DNS lookup).
- A UI framework or a client-side router.
- On-device AI, WebMCP, a CLI or an editor extension.
- A theme toggle.
- More than 35 tools at launch.

## 4. Anti-goals

- A privacy claim that a reader cannot verify, or that one page breaks.
- Near-duplicate pages made for search (one per hash algorithm, one per conversion pair). Version 1 has none.
- Storing anything the person typed beyond the life of the tab.
- Any third-party origin: no CDN, no font host, no error reporter.
- Showing a wrong answer confidently. A detector that is unsure says nothing; a converter that drops data says what it dropped.

## 5. Approaches considered

**A. Static page per tool, full page loads, one generic workbench. Chosen.** Astro renders one HTML page per registry entry. A single custom element drives every op-style tool from the registry's data; bench tools add their own view. Navigation is a document load, made fast by Speculation Rules prerender where the browser supports it. Pipelines get their own page that composes the same ops. This is Lathe's model, which is proven on this stack and keeps every tool page crawlable and independently cacheable. Cost: a tool switch in Safari and Firefox is a fast load and not an instant swap.

**B. Single-page app with a client router.** Instant switches in every browser. Lathe rejected this because three pages needed their own security policy; Collet has one policy everywhere, so that reason is gone. It is still rejected: every tool would need mount and unmount handling, search pages would depend on client rendering or a second static render, and one long-lived page would hold every engine's memory. Approach A's remaining weakness is speed in two browsers, and the tool pages are small enough that a cold load should meet the budget in section 9. If the slice 1 measurement says otherwise, revisit.

**C. One app at `/app` plus static landing pages.** Rejected for Lathe's reason: two interfaces to maintain, and every search visitor has to jump from one to the other.

## 6. Architecture

### 6.1 Layout of the repository

```
collet/
  astro.config.mjs
  cloudflare.config.ts          # static assets only
  public/
    _headers  sw.js  speculation.json  manifest.webmanifest
  src/
    data/tools.ts               # registry: the single source of truth
    data/site.ts
    ops/<id>.ts                 # pure functions, no DOM
    ops/index.ts                # id -> lazy import
    detect/detectors.ts         # paste detection
    detect/secrets.ts           # secret rules
    engine/worker.ts            # runs ops, one per page
    engine/client.ts            # run tokens, cancel, progress
    app/shell.ts  palette.ts  workbench.ts  share.ts  carry.ts  local-panel.ts
    views/<tool>.ts             # bench tools only
    layouts/Base.astro
    pages/index.astro  [tool].astro  pipe.astro  tools.json.ts  llms.txt.ts  docs/[...slug].astro
    styles/tokens.css  global.css
    fonts/
  tests/
    ops/*.test.ts               # vitest, Node
    e2e/*.spec.ts               # Playwright
    fixtures/
  scripts/  og.mjs  stamp-sw.mjs  gen-docs.mjs  bench.mjs
  docs/
```

### 6.2 Ops and the registry

An op is a pure function with a declared shape:

```ts
type Data = string | Uint8Array;
interface Op<O> {
  id: string;
  in: "text" | "bytes" | "none";
  out: "text" | "bytes";
  cost: "live" | "run";          // live: runs as you type; run: needs the Run action
  stream?: boolean;              // can consume a ReadableStream of chunks
  run(input: Data | ReadableStream<Uint8Array>, options: O, ctx: { signal: AbortSignal; progress(n: number): void; load<T>(engine: string): Promise<T> }): Promise<Result>;
}
type Result = { ok: true; data: Data; notes?: string[] } | { ok: false; error: OpError };
interface OpError { message: string; line?: number; column?: number; hint?: string }
```

Ops use nothing a worker lacks: no DOM, no `DOMParser`, no CSS parsing. An op gets its engine from `ctx.load(name)`, which the worker implements with a dynamic import and the tests implement for Node, so no op contains a loading path. Ops are unit-tested with vitest in Node 24. Two APIs that Node 24 lacks are handled once: `Temporal` through the polyfill that the site already lazy-loads, and `Uint8Array.fromBase64` through a helper with a fallback. 
The `Op` type covers one input and one output. A second input is an option (tools.md). A tool with several ops has a mode select. Bench tools call their ops and render structured results in their own view; only `text` and `bytes` results can be chained. `notes` carries what a conversion lost. `OpError` is the only error an op may return; a thrown exception is a bug and is shown as "This is a bug in Collet" with a report link, never as the raw message.

`src/data/tools.ts` holds serialisable metadata for every tool: slug, name, group, one-line description, aliases for search, the op ids it exposes, its options as a list of controls (select, toggle, number, text, each with an optional `when` condition), a `kind` of `op` or `bench`, a sample input, the reference prose, related tools, and whether each option may be remembered. The registry drives the pages, the palette index (`/tools.json`), the sitemap, `llms.txt`, the OG images, the generated docs table and the per-tool test loop. Adding a tool is a registry entry, an op file and a fixture.

Unlike Lathe, the options row is rendered into the HTML at build time, so the page does not shift when script loads.

### 6.3 Running an op

Each page starts one module worker on first input. The client sends `{token, opId, input, options}`; the worker imports the op (and its engine) on first use and replies with progress and a result. A new keystroke bumps the token, and a reply with an old token is dropped. This is the fix for Lathe's stale-result blockers. The client keeps at most one request in flight and one pending; a newer input replaces the pending one, so keystrokes never queue work. Buffers are transferred, not copied.

A busy worker cannot hear an abort, so cancel means terminating the worker and starting a new one. A live op that runs longer than 5 seconds is terminated the same way and reported as timed out. Termination discards loaded engines, which reload from the HTTP cache. The `sql` tool keeps its source `File` handles and pasted text on the main thread and re-imports them after a restart, and says that it did.

Live ops debounce by input size: none under 100 KB, 150 ms to 2 MB, and above 2 MB the tool switches to explicit Run.

### 6.4 Detection

`detectors.ts` is a list of `{id, tool, test(sample): {summary, certain} | null}`, ordered from most to least specific. Tests are cheap structural checks (shape, prefix, checksum where one exists, a parse of a bounded prefix), run on the main thread against the first 64 KB. There are no confidence scores to calibrate. A detector marks a match `certain` only when the shape leaves no doubt (a PEM header, a three-part JWT whose header decodes to JSON with `alg`). The home page runs a tool inline only for a certain match. Ambiguous input lists its candidates and runs nothing: a bare 10- or 13-digit number, a 19-digit number that could be a Snowflake or nanoseconds, a hex string that is also valid Base64. A word that happens to be valid Base64 is not a match. A match on a secret rule shows the warning and runs nothing.

The fixture table lists inputs with the expected result, including inputs that must return nothing, and it grows with each slice as tools arrive.

`secrets.ts` is a list of rules (provider key prefixes with length and checksum where defined, PEM private-key blocks, JWTs, `key = value` pairs with high-entropy values). It is used by the share dialog, the HAR redactor and the `secrets` tool. The rule list is Collet's own and short; it will miss things, and the tool's page says so.

### 6.5 Carrying input between tools

"Open in…" and "Then…" move the current value to the next page. Up to 1 MB goes through `sessionStorage` and is deleted on arrival. Larger values use Lathe's hand-off: written to IndexedDB encrypted with AES-GCM, with the key in `sessionStorage`, and deleted on arrival. The same store keeps the current input across a reload.

- A prerendered page runs its script before the value is written. The read waits for `prerenderingchange`, as Lathe's `src/app/shell.ts` does.
- On load, any IndexedDB entry whose key is not in this tab's `sessionStorage` and that is older than a day is deleted.
- The public wording is "kept for this tab's session". Duplicating a tab copies it, and a browser's session restore may write it to disk. `docs/verify-privacy.md` says both.

### 6.6 Share links

`#v1.<base64url(deflate-raw(JSON))>` holding the tool or pipeline, option values and, only if chosen, the input. A link over 8 KB is refused with the size and the suggestion to share the file instead. Decoding validates against the registry: unknown ops and options are dropped and reported, and nothing from a link is ever run as code or inserted as HTML.

- Options flagged `secret` (HMAC keys, JWT secrets, passwords) are never written to a link or to storage.
- A link that carries input does not run on open. The page shows the input and steps and waits for Run, so a hostile link cannot start a heavy computation.
- The fragment is not sent to Collet's server. It is still stored in browser history, synced by browsers that sync history, and read by any chat app the link is pasted into. The share dialog says so when input is included.

### 6.7 Pipelines

`/pipe` composes ops in one worker: the output of step n is the input of step n+1, with types checked from each op's `in` and `out`. Text to bytes and back is an explicit UTF-8 step that the UI inserts and shows. Linear chains only in version 1; no branches, loops or variables.

### 6.8 Large inputs

- A dropped file is never read into the editor. Ops marked `stream` (hash, Base64, compress, line counts, JSONL) consume `file.stream()` in the worker with back-pressure.
- Above 2 MB the editor is replaced by a read-only virtualised view over the bytes, so the page never holds a multi-megabyte DOM.
- The JSON viewer indexes large files with a streaming parser and renders the visible rows only.
- Output above 2 MB is offered as a download and a preview of the first part, not rendered whole.

The 2 MB thresholds are starting guesses. Slice 7 measures and replaces them. No editor was benchmarked at these sizes during research.

### 6.9 Security

One policy for every page, set in `public/_headers`:

```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self';
manifest-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none';
require-trusted-types-for 'script'; trusted-types collet
```

Trusted Types makes `new Worker(url)`, `navigator.serviceWorker.register(url)`, `importScripts` and `DOMParser.parseFromString` refuse plain strings. One named policy, `collet`, has a `createScriptURL` that accepts only same-origin URLs under `/_astro/` and `/sw.js`, and no `createHTML`. Workers are imported with Vite's `?worker&url` and passed through the policy. A pass-through `default` policy is not an acceptable way to make a library work. If the editor or an engine cannot run without one, the choice is to replace that library or to drop the two Trusted Types directives and say so in the docs.

Astro must be configured with `build.inlineStylesheets: "never"` and Vite's `build.assetsInlineLimit: 0`, or `style-src 'self'` and `img-src` break (Lathe inlines its styles and allows `'unsafe-inline'`). The other headers are copied from Lathe's `public/_headers`: `Cross-Origin-Opener-Policy`, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy` denying every feature, and the cache rules.

- No per-path exceptions. An engine that cannot run under this policy is not shipped.
- Every engine is served from Collet's origin, which caps each file at 25 MiB.
- Once it controls a page, the service worker answers only GET requests for `/_astro/*` and the paths in the build manifest, with no query string, and rejects the rest. This is a second layer against a bad dependency. It is not a guarantee and is never described as one: it sees nothing on a first visit or a hard reload, and it does not see WebSockets.
- Dependencies are pinned with a lockfile, GitHub Actions are pinned by SHA, and the release publishes an SBOM and checksums, as Lathe does.
- Known issue carried from Lathe: Cloudflare's JS Detections injects an inline script on this zone, which the policy blocks and logs as one console error.

What the site may claim, and no more:

- "Fetches, XHR, beacons, images, scripts and frames to any other site are blocked by the page's security policy." True of the policy above.
- "Your input is processed in a worker, which cannot navigate or open windows." True for ops. Not claimed for the main thread: a content security policy does not stop page script from navigating the tab to another site, so a hostile dependency on the main thread could leak data that way. The defence there is few, pinned main-thread dependencies (the editor and the fuzzy search), named in `docs/verify-privacy.md`.
- "The server only serves static files." True of a Workers static-assets deployment with no Worker script.

None of the editor, Prettier, jq-wasm or sqlite-wasm has been run under this policy. Slice 0 tests that before anything is built on them.

### 6.10 Offline

The service worker precaches the shell and the smallest tools at install, up to 1.5 MB compressed in total. Everything else (Prettier plugins, WASM engines) is cached on first use, and `Download everything for offline use` in the palette fetches the rest. The Local panel shows which state a tool is in. Cache names carry a build hash. On activate, the previous release's `/_astro/` chunks are kept and older caches are deleted, as Lathe's `public/sw.js` does, so a tab left open across a deploy can still load its engine. There is an `/offline` page and a 404 page. The claim on the site is the measured one: which tools work offline after one visit, and which need a first use.

### 6.11 Search and machine readers

- Per tool: a unique title and description, one `h1`, 150 to 300 words of reference prose written for that tool and visible in the page below the workbench, links to related tools, `WebApplication` and `BreadcrumbList` JSON-LD. No FAQ or HowTo markup and no ratings.
- A build-time check fails if two pages' prose shares more than half of its word 3-grams (Jaccard similarity over 0.5).
- A per-page OG image generated at build.
- `sitemap.xml` with `lastmod` from git, `llms.txt` generated from the registry, IndexNow after deploy. No `.md` twins and no `llms-full.txt`: the evidence that anything reads them is thin.
- No analytics. Search Console is the demand signal.

## 7. Stack

| Layer | Choice | Reason |
|---|---|---|
| Site | Astro 7.5, static output, no adapter | Same as Lathe; a static site needs no adapter |
| UI | TypeScript and custom elements, no framework | Zero runtime; the workbench is one component driven by data |
| Editor | prism-code-editor | 7.6 KB against CodeMirror's 138 KB. Subject to the slice 0 spike. |
| Diff view | `diff` plus own rendering | Avoids loading CodeMirror's merge view for one tool |
| Styles | Plain CSS with custom properties, `light-dark()`, `@scope`, container queries | All Baseline |
| Hosting | Cloudflare Workers static assets, `cf` CLI | Same account and zone as Lathe |
| Unit tests | vitest in Node 24 | Ops use no DOM |
| Page tests | Playwright with axe on Chromium, WebKit, Firefox, against the built site served with its `_headers` (`wrangler dev` or the `cf` equivalent; `astro preview` ignores `_headers`) | Same as Lathe |
| Lint and format | Biome | Supports `.astro` |
| Types | TypeScript 6 for `astro check`, TypeScript 7 for `.ts` | `@astrojs/check` does not accept 7 |
| Node | 24 | Same as Lathe |
| Browsers | The last two major versions of Chrome, Edge, Firefox and Safari at release. Newer APIs are feature-detected and the tool says what it needs. Without JavaScript, a `<noscript>` line says the tools need it; the reference prose still reads. | |
| Licence | MIT, with `THIRD_PARTY_NOTICES.md` generated from the lockfile | Same as Lathe |

Engines are listed per tool in tools.md with sizes in research.md. Before writing code against any library, look up its current documentation; the versions in research.md were read on 2026-12-22.

## 8. Testing

| Layer | What it proves |
|---|---|
| `tests/ops/*.test.ts` | Each op against fixtures: expected output, expected error with line and column, round trips for every encode and decode pair, known vectors for hashes and IDs |
| `tests/ops/detect.test.ts` | The detection table, including inputs that must detect as nothing |
| every page test | A shared fixture fails the test on any `securitypolicyviolation` event, Trusted Types error or console error. The production run allows only Cloudflare's injected script, by hash, as Lathe's `live.spec` does. |
| `e2e/tools.spec.ts` | For every registry entry: page loads, sample input gives the expected output, copy works (`clipboard.writeText` is stubbed, since Playwright cannot grant clipboard access in WebKit or Firefox) |
| `e2e/access.spec.ts` | axe on every page; each flow by keyboard only; focus position after each action |
| `e2e/network.spec.ts` | No request to another origin; no request carries a marker string typed into an input; non-GET requests are refused |
| `e2e/session.spec.ts` | Stale results never show; cancel works; input follows to the next tool and is deleted after |
| `e2e/share.spec.ts` | Links round-trip; input is absent by default; a link with a planted secret triggers the warning; a hostile link runs nothing |
| `e2e/shell.spec.ts` | Primary action inside the viewport at 1280x720 and 390x844 (on-screen keyboard closed) for every tool; target sizes; no sideways scroll at 320 px; content reachable at 400% zoom |
| `e2e/discovery.spec.ts` | One `h1`, unique titles, canonicals, every page linked from another, prose similarity under the limit |
| `e2e/sw.spec.ts` | Offline behaviour matches the published claim; update replaces the cache |
| `e2e/live.spec.ts` | Production headers and caching |
| `e2e/claims.spec.ts` | Each factual sentence in site copy that can be tested is tested |

`npm run deploy` runs types, build, unit tests and page tests before deploying, and `npm run smoke` runs the page tests against production including the security specs (Lathe's smoke script left them out).

## 9. Budgets

Targets to measure against, not results.

| Measure | Target |
|---|---|
| Tool page transfer before any engine (HTML, CSS, JS, font) | 80 KB compressed |
| Largest contentful paint, tool page, simulated mid-range phone on 4G | under 1.5 s |
| Keystroke to paint while a live op runs on 1 MB of JSON | no main-thread task over 50 ms |
| Paste to detection result on home | under 100 ms |
| Lighthouse accessibility and best practices, run against the local build | 100 |

## 10. Build order

Each slice ends with something that runs and a check that can fail. Nothing later starts until the check passes.

| # | Slice | Done when |
|---|---|---|
| 0 | Scaffold and spikes. Repo, Astro, headers, deploy config, test harness with the violation fixture. One spike page under the full policy that does five things: creates a module worker through the `collet` policy, registers the service worker, mounts the editor, runs one Prettier plugin, and runs jq-wasm (the Emscripten case). | The spike page passes in three engines with no violation. Each thing that fails is replaced or the policy decision in section 6.9 is taken and recorded. If the editor fails, fall back to a textarea with the Custom Highlight API. |
| 1 | One tool end to end: `json`. Registry entry, op, worker with run tokens and cancel, workbench, states from design.md section 7, shell, tokens, font, the five syntax colours (checked with `loupe palette`), 404 and offline pages. | Unit and page tests pass for `json` in three engines; the budgets in section 9 are measured and written down; the primary action is in view at both sizes. |
| 2 | Paste detection and the home page, with `base64`, `jwt`, `uuid`, `time` so there is something to detect. | The detection table passes for these four tools, including the ambiguous and nothing cases. Owner checkpoint. |
| 3 | The small tools: `url`, `escape`, `bytes`, `unicode`, `hash`, `random`, `text`, `number`, `color`, `convert`, `secrets`, `uuid` inspection. File input with streaming (proved by hashing a large file) and the virtualised list component. Palette. Input carry. | Registry-driven tests pass for every tool; palette finds each tool by its aliases and with one typo; a 1 GB file hashes without the tab's memory growing by more than a fixed bound. |
| 4 | Sharing, the Local panel, and the service worker with its request rules and caching. | `share.spec`, `network.spec` and `sw.spec` pass. |
| 5 | Engines: `jq`, `format`, `compress`, `json-schema`, `sql`, `regex`, `password-hash`. Pipelines. | Each engine loads under the policy from Collet's origin; a three-step pipeline (Base64 decode, gunzip, jq) runs and round-trips through a link. Owner checkpoint. |
| 6 | The remaining tools: `diff`, `json-diff`, `json-viewer`, `cron`, `cidr`, `cert`, `keys`, `jwk`, `headers`, `har`, `sourcemap`, `sse`. Their detectors join the table. | Each has fixtures from real-world samples (a public certificate chain, a HAR exported from a browser, a source map from an open-source bundle). |
| 7 | Limits. The benchmark script, and the large-file path of `json-viewer`. | `scripts/bench.mjs` runs each op at 1, 10 and 100 MB in each desktop engine and writes `docs/limits.md`. The thresholds in section 6.8 are replaced by measured ones. `limits.md` states that phones were not measured. Owner checkpoint. |
| 8 | PWA manifest, the offline download command, OG images, sitemap, `llms.txt`, and the published docs: getting started, verify-privacy, limits, offline, browser support, adding a tool, threat model. | `discovery.spec` and `claims.spec` pass. |
| 9 | Review. Full `loupe review` and `burnish review` against the local build, each followed by a second pass from a fresh agent. Fix every Blocker and Major, and the burnish rows that survive its refute pass. | Reports stored in `docs/reviews/`. `loupe review verify` shows no Blocker or Major open. |
| 10 | Release gate. A claims audit of README and site copy against the code, as Lathe's v1 review did. Owner approves the deploy and the repository's visibility. | Version 1.0.0 tagged. |

Slices 3 and 6 are wide and their tools are independent, so they suit parallel agents once slice 1 has fixed the pattern.

## 11. Risks

| Risk | Sign | Response |
|---|---|---|
| The editor does not work under Trusted Types or `style-src 'self'` | Slice 0 spike fails | Textarea with Custom Highlight API; drop bracket matching |
| Detection guesses wrong often enough to annoy | Fixture table needs many special cases | Raise the confidence floor; show candidates without running one |
| Tool switches feel slow in Safari and Firefox | Slice 1 measurement over budget | Reopen approach B for the workbench only |
| 100 MB is out of reach in some browser | Slice 7 benchmark | Publish the real limit per browser; do not claim more |
| Search traffic never arrives because incumbents hold the head terms | Search Console after 8 weeks | Lean on the tools with no competition (source maps, HAR redaction, certificates) and on direct use |
| A dependency turns hostile | — | Policy blocks fetches to other origins; ops run in a worker; few pinned main-thread dependencies; lockfile and SBOM. Main-thread navigation stays an open hole (section 6.9) |
| The secret scanner gives false confidence | — | The share dialog says "nothing found by these rules", never "safe" |
| Scope creeps past 35 tools | — | New tools wait for Search Console evidence or a request |

## 12. For the owner to decide

1. The name Collet and the subdomain `collet.ashwinsathian.com`. Domain and trademark were not checked.
2. Go or stop at the three checkpoints: after slice 2 (does detection feel right), slice 5 (do pipelines and engines work under the policy), slice 7 (what sizes really work). The builder reports the measurements; the owner judges.
3. Whether the repository is public from the first commit or at release. Lathe went public at release.
4. Approval to deploy, when slice 10 is reached.
5. The five design calls listed in design.md section 10.
6. Testing on a real iPhone and Android phone, which Lathe never had. Desktop WebKit says nothing about iOS memory limits.

## 13. Not verified

- Demand ranking: inferred from competitor catalogues, with no keyword data.
- How prism-code-editor, Prettier, jq-wasm, sqlite-wasm and brotli-wasm behave under the planned policy.
- `@cfworker/json-schema` as the validator, and the XML and CSV parsers, none of which were part of the research pass.
- Chrome's handling of `sessionStorage` when a prerendered page activates.
- Whether requests blocked by the policy appear in Resource Timing.
- Any performance figure. Section 9 lists targets.
- Atkinson Hyperlegible Mono's variable-font file and licence text.
- `source-map-js` as the library for the stack-trace decoder; it was not part of the research pass.
- Whether `cf` handles a new static Astro project without surprises. `wrangler.jsonc` copied from Lathe is the fallback.
- The details in research.md marked (unverified) or "from memory".
