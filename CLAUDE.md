# Collet

## Checks

- `npm run check` for types, `npx vitest run tests/ops/jwt.test.ts` for one unit file.
- Page tests run against `dist/`, not the source: `npm run build && npx playwright test tools -g "jwt:" --project=chromium`. Without the build you test the previous one.
- Playwright reuses whatever already answers on port 8817, including a `wrangler dev` started from another checkout. Stop it if results look stale.
- There is no CI. `npm run check && npm run build && npm test` is the whole gate, in three browsers.

## Rules

- Before adding or changing a tool, read `docs/adding-a-tool.md`. It is the contract for ops, detectors and views, and the page tests pick up new tools from the registry.
- Pasted data never leaves the page. `public/_headers` sets `connect-src 'self'` and Trusted Types, so a third-party request or an `innerHTML` write is refused at run time, and the page tests fail on any policy violation or console error.
- Assemble fixtures that look like credentials at run time (`["sk", "live", "51Habc"].join("_")`). GitHub push protection rejects the push otherwise.
- `docs/decisions.md` says why there is no UI framework, editor library or Worker script. Add an entry there if you reverse one.

## Deploying

Pushing `main` deploys nothing. `npm run deploy` runs every check and then publishes to the live site; `npm run smoke` runs the page tests against it.
