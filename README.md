# Collet

Developer tools that run in your browser: https://collet.ashwinsathian.com

Paste a JWT, a timestamp, a certificate, a cron line or a HAR file on the home page and Collet names it and opens the right tool. Nothing you paste leaves the page. Every page carries a Content Security Policy with `connect-src 'self'`, there are no analytics or third-party scripts, and the [privacy page](https://collet.ashwinsathian.com/docs/privacy) says how to check that yourself.

## Tools

- **JSON and data:** format and validate (big integers stay exact), tree viewer for large files, structural diff with JSON Patch output, jq 1.8, JSON Schema validate and infer, convert between JSON, YAML, TOML, CSV, XML and JSONL, and a SQLite playground for CSV, JSON and `.sqlite` files.
- **Encode and decode:** Base64, URLs, escaping for seven targets, hex and other byte encodings, a Unicode inspector that flags invisible and look-alike characters, and gzip, deflate, brotli and zstd.
- **Web and HTTP:** JWT decode, verify and sign, JWK and PEM conversion, a HAR viewer that redacts before you share, an HTTP header explainer, a stack-trace decoder for source maps, and an event-stream viewer.
- **Crypto and security:** every common hash at once, bcrypt, argon2id and scrypt, a certificate inspector, a key generator, passwords and tokens, and a secret scanner.
- **IDs, time and text:** UUID, ULID and NanoID generation, decoding of those plus Snowflake and MongoDB ObjectId, timestamps in any zone, cron with daylight-saving warnings, text diff, a regex tester with JavaScript and RE2 flavours, and text operations.
- **Code and numbers:** Prettier and SQL formatting, a number inspector that shows the bits of a float, a CIDR calculator, and colour conversion with WCAG contrast.

Tool output can be sent to another tool, and a chain of tools can be saved as a pipeline link.

## How it is built

Astro builds static pages; each tool's work runs in a module worker, with jq, SQLite, brotli and zstd as WebAssembly. There is no UI framework and no editor library. The site is served by Cloudflare Workers static assets with no Worker script, so hosting is free.

Adding a tool means adding three files; [docs/adding-a-tool.md](docs/adding-a-tool.md) has the contract. Design decisions are in [docs/decisions.md](docs/decisions.md).

## Development

Node 24 or later.

```sh
npm install
npm run dev        # Astro dev server on port 4360
npm run check      # type checks
npm run build      # static build, OG cards and service-worker stamp
npm test           # unit tests, then page tests in Chromium, WebKit and Firefox against wrangler dev
npm run deploy     # all of the above on a clean copy of origin/main, then deploy it, check the live site and roll back if it is broken
npm run smoke      # page tests against the live site
node scripts/limits.mjs   # with npm run serve running: measures large inputs and writes the limits page
```

## Licence

MIT. Libraries and the Atkinson Hyperlegible Mono font keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
