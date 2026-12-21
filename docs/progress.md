# Build progress (working notes for the build session)

Goal: ship Collet v1 per docs/plan.md and docs/superpowers/plans/2026-12-22-collet-v1.md.

## Done on main
- Slice 0 spike, scaffold, policy. Slice 1 workbench + JSON. Palette, Local panel, secret scanner, bytes/temporal helpers.
- Carry (sessionStorage + encrypted IndexedDB), share links (#s=), Then…, paste suggestions, home with detection, /pipe with #p= links, /ops.json.

## In flight
- Five builders in worktrees: A encode (base64 url escape bytes unicode compress), B crypto/web (jwt jwk hash password-hash keys random secrets cert), C time/numbers/text (uuid time cron number cidr color text regex), D data/code (convert jq json-schema json-diff json-viewer sql format diff + detect/json.ts), E web (headers har sourcemap sse).

## After merge, fix
- pipe.ts sample: jq step needs the jq tool's filter option id (secondInput id) set to `.user.name`.
- Bench views: add `initial` carried text to BenchApi and use it in views (carry into bench tools).
- Home inline preview depends on detect/json.ts (from D).

## Still to do
- Service worker + stamp, offline page, 404, docs pages (privacy, about), manifest + icons, OG images, sitemap, llms.txt, opensearch.xml.
- Tests: access (axe + keyboard), shell (viewport/targets/400% zoom), network (no other origin, marker never sent), share, sw, discovery, claims.
- Limits benchmark → docs/limits.md.
- Reviews: loupe + burnish full runs (two passes each), adversarial code/security review; fix.
- Deploy (wrangler, custom domain), smoke against production, release v1.0.0, README.
