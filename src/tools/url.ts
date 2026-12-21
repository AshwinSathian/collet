import { defineTool } from "../core/tool";

export default defineTool({
  id: "url",
  name: "URL parse and encode",
  group: "encode",
  title: "URL parser, encoder and decoder",
  description: "Split a URL into scheme, host, port, path, query and fragment, see international hosts in ASCII, and percent-encode or decode text three ways.",
  blurb: "Parse a URL into parts, percent-encode and decode",
  aliases: ["url decode", "url encode", "urlencode", "urldecode", "percent encoding", "encodeURIComponent", "decodeURIComponent", "query string parser", "punycode", "uri parser", "url parser"],
  kind: "op",
  modes: [
    { id: "parse", label: "Parse", op: "url.parse" },
    { id: "encode", label: "Encode", op: "url.encode" },
    { id: "decode", label: "Decode", op: "url.decode" },
  ],
  options: [
    {
      id: "style",
      label: "Style",
      type: "select",
      choices: [["component", "Component (encodeURIComponent)"], ["uri", "Whole URL (encodeURI)"], ["form", "Form (+ for space)"]],
      default: "component",
      remember: true,
      when: { mode: ["encode", "decode"] },
    },
  ],
  sample: "https://shop.example.com:8443/search/red%20shoes?q=red+shoes&size=9&size=10&utm_source=mail#reviews",
  check: "Query parameters (4)",
  related: ["base64", "escape", "unicode", "headers", "jwt"],
  prose: `**Parse** splits a URL into its parts with the browser's own \`URL\` parser, the same one \`fetch\` uses, so what you see is what a browser would request. The path and fragment are shown decoded as well as raw. When no port is given, the default for the scheme is shown. Each query parameter gets its own line, decoded, and parameters that appear more than once are marked: servers disagree on whether they keep the first value, the last or all of them.

## International hosts

A host such as \`münchen.example\` travels over DNS as \`xn--mnchen-3ya.example\` (Punycode). Both forms are shown, which helps when a link looks right but points somewhere else. The Unicode tool shows which letters in a name are look-alikes.

## Three ways to encode

- **Component** is \`encodeURIComponent\`: for a single query value or path segment. It encodes \`/ ? & = #\`.
- **Whole URL** is \`encodeURI\`: it keeps the characters that give a URL its structure and encodes spaces and non-ASCII letters.
- **Form** is \`application/x-www-form-urlencoded\`, what HTML forms and \`URLSearchParams\` send: a space becomes \`+\`.

Under the result, Collet lists the characters in your text that the other two styles would treat differently. When decoding, a \`+\` is turned into a space only in Form style. A \`%\` without two hex digits, or escapes that do not form valid UTF-8, are reported with their position; the text may come from a system that used Latin-1.

A URL with a password in it is parsed, and the password is masked in the output.`,
});
