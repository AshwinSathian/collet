# Collet: decisions log

Newest last. Each entry says who decided and why. The plan documents are updated to match; this file records why they changed.

## 2026-12-22, owner

- Name: Collet, at `collet.ashwinsathian.com`.
- Repository public from the first commit.
- The design calls in design.md section 10 are delegated to Claude, to be reviewed adversarially.
- Hosting must cost nothing: Cloudflare Workers static assets on the free plan, no Worker script, no paid features.

## 2026-12-22, Claude (owner delegated)

1. **Theme: system by default, with a Light / Dark / System choice in the palette.** The draft said no toggle. Against it: engineers who keep a light OS and a dark editor, and Prism.Tools was criticised for forcing one theme. The cost is small with `light-dark()`: the choice sets `color-scheme` on `<html>` from a tiny same-origin blocking script in `<head>`, so there is no flash and no inline script. No toolbar button, so the chrome stays as designed.
2. **Accent stays teal** (`#0a6464` / `#63d3c8`). The blue candidate matched loupe's AI-template catalogue at distance 0.014; teal was clear at 0.213. Brass would collide with Lathe.
3. **Font: Atkinson Hyperlegible Mono**, from `@fontsource-variable/atkinson-hyperlegible-mono` 5.3.1 (OFL-1.1), self-hosted, latin subset only. Data and wordmark only; interface text stays `system-ui`.
4. **Shortcuts: `Cmd/Ctrl+K` and `Cmd/Ctrl+Enter` only.** No new evidence against.
5. **No code-editor library.** Input is a native `<textarea>`; output is a `<pre>` coloured with the CSS Custom Highlight API. Reasons: prism-code-editor captures Tab by default (keyboard-trap risk), writes HTML that would need a Trusted Types exception, and adds a dependency on the main thread, which is the one place the privacy claim cannot cover. A textarea has native undo, paste, mobile keyboards, find-in-page and screen-reader support, and costs 0 KB. Error positions are shown by selecting the range and in the status line. This was the plan's own fallback; it is taken up front.
6. **Deploy with wrangler, not `cf`.** wrangler 4.x deploys Lathe from this machine today; `cf` is two weeks old and its Astro migration has a report of lost settings. Nothing in the plan needs `cf`.
7. **Registry split per tool** (`src/tools/<id>.ts`, `src/ops/<id>.ts`, `src/detect/<id>.ts`, `src/views/<id>.ts`), collected with `import.meta.glob`. One file per tool lets tool batches be built in parallel without edit conflicts.
8. **JSON Schema validator: `@cfworker/json-schema` 4.1.9**, which interprets schemas instead of compiling them, so it runs under a policy without `unsafe-eval`.
9. **XML: `fast-xml-parser` 5.12.1; CSV: `papaparse` 5.7.2.** Both pure JS and worker-safe.
10. **Temporal: `temporal-polyfill` 1.0.9**, loaded only where `globalThis.Temporal` is missing.

## 2026-12-22, slice 0 spike result

All five spike items pass in Chromium, WebKit and Firefox (Playwright 1.66.1, against `wrangler dev` serving `dist/` with `public/_headers`), with no policy violation or console error: a module worker created through the `collet` Trusted Types policy, service-worker registration through the same policy, jq-wasm 1.8.2, Prettier 3.10.3 standalone with the babel plugin, and sqlite-wasm 3.55.0 in memory, all inside the worker. The policy in plan.md 6.9 stands without change. Playwright's web server waits for `/robots.txt`, because `/` is a 404 until the home page exists.
