import { defineTool } from "../core/tool";

export default defineTool({
  id: "headers",
  name: "HTTP headers",
  group: "web",
  title: "HTTP header explainer: CSP, CORS, caching and cookies",
  description: "Paste response or request headers. Each header explained in one line, CSP read directive by directive, CORS, caching and Set-Cookie checked.",
  blurb: "Explain headers, check CSP, CORS, caching and cookies",
  aliases: ["http headers", "response headers", "header checker", "security headers", "csp evaluator", "csp checker", "content security policy", "cors checker", "cache-control", "set-cookie", "hsts", "curl -I"],
  kind: "bench",
  modes: [{ id: "explain", label: "Explain", op: "headers.explain" }],
  options: [],
  sample: `HTTP/2 200
content-type: text/html; charset=utf-8
cache-control: public, max-age=600, stale-while-revalidate=60
age: 140
etag: W/"3f9a-18c2"
vary: Accept-Encoding
content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.net; img-src * data:; report-uri /csp
access-control-allow-origin: *
access-control-allow-credentials: true
set-cookie: session=9f2c41e7; Path=/; HttpOnly; SameSite=None
set-cookie: __Host-prefs=compact; Path=/; Secure; SameSite=Lax; Max-Age=2592000
x-frame-options: SAMEORIGIN
server: nginx/1.25.3`,
  check: "Content-Security-Policy",
  related: ["har", "cert", "url", "jwt"],
  prose: `Paste the headers from your browser's network panel (open a request, then copy the Response Headers or the raw view) or from \`curl -I https://…\`. The status line is optional. Each header gets one line on what it does, and the ones with rules behind them are read in full.

## What is checked

- **Content-Security-Policy**, directive by directive, with what each source allows. Warnings cover \`'unsafe-inline'\` and \`'unsafe-eval'\`, wildcard and \`https:\` script sources, script rules without nonces, hashes or \`'strict-dynamic'\`, and missing \`object-src\`, \`base-uri\` and \`frame-ancestors\`, which the last two do not inherit from \`default-src\`.
- **CORS**: what \`Access-Control-Allow-Origin\` permits, the \`*\` with credentials combination browsers refuse, \`null\` origins, and a specific origin without \`Vary: Origin\`.
- **Caching**: each Cache-Control directive, \`max-age\` as a duration with \`Age\` subtracted, ETag and Last-Modified revalidation, and Vary.
- **Set-Cookie**: Secure, HttpOnly and SameSite, \`SameSite=None\` without Secure, the \`__Host-\` and \`__Secure-\` prefix rules, and when the cookie expires.

## Missing headers

For a response, the page lists the security headers it lacks from a short list that is commonly recommended: Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options, Referrer-Policy and frame protection. Whether each one matters depends on the response: an image or an API reply needs less than an HTML page, and HSTS only counts over HTTPS. The list is a prompt to check, not a score.

Request headers work too. Authorization and Cookie are flagged so you remember to remove them before sharing.`,
});
