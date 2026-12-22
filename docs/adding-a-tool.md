# Adding a tool

A tool is up to five files, all named after its id (lowercase, hyphens). Nothing else needs editing: the pages, the palette index, the sitemap and the page tests pick it up.

| File | What it holds |
|---|---|
| `src/tools/<id>.ts` | The registry entry: `export default defineTool({...})` (type `Tool` in `src/core/tool.ts`) |
| `src/ops/<id>.ts` | `export const ops: Record<string, Op>`; op ids are `<id>.<key>` |
| `src/detect/<id>.ts` | Optional. `export const detectors: Detector[]` for paste detection |
| `src/views/<id>.ts` | Only for `kind: "bench"`. `export default function mount(api: BenchApi)` |
| `tests/ops/<id>.test.ts` | vitest unit tests for the ops |

Read `src/tools/json.ts` and `src/ops/json.ts` first: they are the reference.

## The registry entry

- `name` is short, in sentence case ("JWT decode"). `title` is the page title and search headline ("JWT decoder and verifier"). `description` is at most 160 characters and says what the tool does and that nothing is uploaded only if it adds something.
- `aliases`: what people type into a search box, including common misspellings and other sites' names for the task.
- `modes`: one per op the person can choose. `cost: "run"` for anything slow (key generation, argon2, SQL); live is the default. `noInput: true` for generators.
- `options`: `select`, `toggle`, `number`, `text`. Mark anything that holds a key, password or secret `secret: true`; it is then never stored or shared. Mark only options a person would want next visit as `remember: true` (never text). Use `when` to show an option only while other fields have certain values: `when: { mode: ["encode"] }`, or `when: { lang: ["sql"] }` for another option. `help` is one line explaining the option; it becomes the option's tooltip and accessible description.
- `secondInput`: a second text field for a key, a schema, a filter. Its value reaches the op as `opts[secondInput.id]`. `when` shows it only for some modes or option values, in the same form as a control's `when`. `below: true` puts it under the main input, for tools where the main input comes first (JWT: token, then key).
- `sample` must produce output that contains `check` with default options. The page tests run every tool this way.
- `accept`: set it (even to `""`) to show **Open file** and accept drops. Files over 2 MB or binary files reach the op as a `Blob`.
- `prose`: 150 to 300 words of Markdown with `##` headings. Say what the tool does that is not obvious, what its limits are, and anything a person must know to trust the output. Plain words, second person, no marketing, no claims the code does not back. Never write "safe", "secure", "100%", "seamless", "powerful" or "blazing".
- `related`: ids of 2 to 5 tools a person would go to next.
- `pipe` (bench tools only): the modes and options the tool offers as a pipeline step, for an op whose settings live in the view. The regex tool uses it for Replace.

## Ops

```ts
interface Op {
  label: string;
  in: "text" | "bytes" | "none";
  out: "text" | "bytes" | "view";
  cost: "live" | "run";
  stream?: boolean;
  run(input: string | Uint8Array | Blob, opts: Opts, ctx: { signal: AbortSignal; progress(f: number): void }): Result | Promise<Result>;
}
```

- Return `ok(out, { lang, notes, warnings, stats, view, filename, nowrap })` or `fail(message, { line, column, hint })` from `src/core/types.ts`. Use `asText(input)` / `asBytes(input)` to accept every input form.
- A thrown exception is shown as a bug in Collet. Expected problems (bad input, wrong key) must be returned with `fail`, with a message that says what is wrong, where, and what would fix it.
- `warnings` tell the person something they must not miss: what a conversion dropped, a weak setting, an expired token. They show in the warning colour.
- `notes` are plain facts about the result, such as the detected format.
- `view` carries structured data for bench views; it must survive `structuredClone`.
- Ops run in a module worker and in Node 24 for tests. Do not use `document`, `window`, `DOMParser`, `localStorage` or CSS parsing. `crypto.subtle`, `TextEncoder`, `CompressionStream`, `Blob`, `URL` and `Intl` are fine.
- Node 24 lacks `Uint8Array.fromBase64`/`toHex` and `Temporal`: use `src/core/bytes.ts` and `getTemporal()` from `src/core/temporal.ts`.
- Long loops over big inputs call `ctx.progress(fraction)` now and then and check `ctx.signal.aborted` at await points.
- Import engines with a dynamic `import()` inside `run`, so a page loads only what it uses.
- Set `nowrap: true` for column-aligned text such as a hex dump; the output pane then scrolls sideways instead of wrapping. JSON, YAML and CSV output never wrap.
- A small text file opened in the bench is normally loaded into the editor as text. If any of the tool's modes has an op id ending in `File` (for example `base64.encodeFile`), every opened file goes to the op as exact bytes instead. Use this when line endings or a byte-order mark must survive.

## Detectors

`test(s)` gets the first 64 KB of a paste, trimmed. It must be cheap and must not throw. Return `{ summary, certain }` or `null`.

- `certain: true` only when the shape leaves no doubt: a PEM header, a JWT whose header decodes to JSON with `alg`, a UUID with valid version and variant bits. The home page runs a tool by itself only for certain matches.
- Ambiguous shapes (a bare 10-digit number, a hex string, a word that happens to be valid Base64) return `certain: false` or nothing. When in doubt, return nothing.
- `summary` names the thing with one or two specifics: "JWT, RS256, expired 3 days ago".

## Bench views

For tools whose result is not text in a pane (tables, trees, side-by-side comparisons). `mount({ tool, runner, view, readOpts, onOptions })`:

- Build the DOM inside `view` with `src/app/kit.ts` (`textPane`, `outPane`, `table`, `dl`, `section`, `sampleBtn`, `button`, `debounce`) and `h()` from `src/app/ui.ts`. Never set `innerHTML`, `outerHTML` or `insertAdjacentHTML`: the page's Trusted Types policy refuses them.
- Run ops through `runner.run(opId, input, opts, { timeout })`. It resolves to `null` when a newer call replaced it; ignore those.
- A value carried from the home page or another tool is put in the view's first `textarea` (or first file input, for a file) with an `input` (or `change`) event. Make that field the main input.
- Put one `sampleBtn` in the view; the page test clicks the first `[data-sample]` and expects `check` somewhere in the view.
- Every state needs a visible form: empty (what to paste), working (after 150 ms), error (what and where), result.
- Status lines are `role="status"`. Every control has a visible label. Everything works by keyboard.
- Styles: use the classes in `src/styles/global.css` (`kit-*`, `pane`, `status`, `btn`, `badge`). A view that needs more puts them in `src/styles/views/<id>.css`, using only the custom properties from `tokens.css`. Do not import that file: the workbench links it on that tool's page only and mounts the view once it has loaded. An import would link it on every tool page.

## Checks

```bash
npx vitest run tests/ops/<id>.test.ts      # unit tests
npm run check                              # types
npm run build && npx playwright test tools -g "<id>:"   # page test in three engines
```

Use published test vectors where they exist (RFC examples, NIST vectors) and cover the error paths, Unicode, empty input and large input.

## Test fixtures that look like credentials

GitHub push protection rejects commits that contain strings shaped like real keys, even fake ones. Assemble such fixtures at run time, for example `["sk", "live", "51Habc…"].join("_")`, so no literal in the repository matches a scanner.
