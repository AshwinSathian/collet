# Build progress

Goal: ship Collet v1 per docs/plan.md and docs/superpowers/plans/2026-12-22-collet-v1.md.

## State on 2026-12-22: v1.0.0 shipped

Live at https://collet.ashwinsathian.com on Cloudflare Workers static assets (free plan, no Worker script).

- All slices built: 35 tools, home with paste detection, palette, /pipe, share and carry, service worker and offline page, docs pages, sitemap, llms.txt, OpenSearch, OG images.
- Reviews before shipping: an adversarial security review (all findings fixed in ebea1a9), burnish with its refute pass, and two loupe passes, one of them blind. The fixes are in 1f70800.
- Tests: 489 unit tests, 396 page tests on Chromium, WebKit and Firefox (3 skipped by design), and the same page suite run against production as the smoke test.

## Left open on purpose

- Informational status notes still use the warning colour (loupe F23). The notes that report silent data changes are warnings, and splitting the two kinds needs a field on Result.
- Numeric column headers in the SQL result are left-aligned (loupe F26c, polish).
- No real screen reader, touch device or iOS Safari pass yet. The reviews ran in desktop browsers with emulated phone widths.
- Production pages carry Cloudflare's injected JS Detections script, set for the whole zone. The policy blocks it, so it logs a console error and does nothing. Turning it off is a zone setting shared with the other sites.
- The checkboxes in docs/superpowers/plans/2026-12-22-collet-v1.md were not ticked one by one during the build. The test suites are the record of what was checked; the LCP and transfer-size numbers that plan asks for in docs/decisions.md were not measured.
