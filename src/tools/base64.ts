import { defineTool } from "../core/tool";

export default defineTool({
  id: "base64",
  name: "Base64",
  group: "encode",
  title: "Base64 encoder and decoder",
  description: "Encode text or files to Base64 and decode it back. Takes URL-safe Base64, missing padding and data URLs, and names images, PDFs and archives it finds.",
  blurb: "Encode and decode text or files, standard and URL-safe",
  aliases: ["base64 decode", "base64 encode", "b64", "atob", "btoa", "base64url", "data url", "data uri", "base 64", "bas64", "decode base64 image"],
  kind: "op",
  modes: [
    { id: "encode", label: "Encode", op: "base64.encodeFile" },
    { id: "decode", label: "Decode", op: "base64.decode" },
  ],
  options: [
    { id: "alphabet", label: "Alphabet", type: "select", choices: [["standard", "Standard (+/)"], ["url", "URL-safe (-_)"]], default: "standard", remember: true, when: { mode: ["encode"] } },
    { id: "pad", label: "Padding", type: "toggle", default: true, remember: true, when: { mode: ["encode"] } },
    { id: "wrap", label: "Line length", type: "select", choices: [["0", "One line"], ["64", "64 (PEM)"], ["76", "76 (MIME)"]], default: "0", remember: true, when: { mode: ["encode"] } },
    { id: "dataUrl", label: "As data URL", type: "toggle", default: false, when: { mode: ["encode"] } },
  ],
  sample: "Collet ✓ runs in your browser",
  check: "Q29sbGV0IOKckyBydW5zIGluIHlvdXIgYnJvd3Nlcg==",
  accept: "",
  related: ["bytes", "url", "compress", "json", "jwt"],
  prose: `**Encode** turns text or a file into Base64. Text is encoded as UTF-8, so \`é\` becomes two bytes before encoding. A file is read as its exact bytes, whatever its type. **Decode** goes the other way.

## What decoding accepts

Decoding takes both alphabets: the standard one with \`+\` and \`/\`, and the URL-safe one with \`-\` and \`_\` that JWTs and many APIs use. Missing \`=\` padding, line breaks and spaces are allowed, and each of these is mentioned under the output so you know the input was not strictly standard. A \`data:\` URL is decoded from the part after the comma. A character outside Base64 is reported with its line and column; if the text holds \`%2B\`-style escapes, it was probably URL-encoded first.

## What the decoded bytes are

The result is checked before it is shown. Bytes that start with a known signature (PNG, JPEG, GIF, WebP, AVIF, PDF, ZIP, gzip, zstd, WebAssembly and a few more) are named, and **Save** writes them with the matching extension. Bytes that are valid UTF-8 text are shown as text, and JSON is marked as JSON. Anything else is shown as a hex preview and saved as \`.bin\`.

## Encoding options

**URL-safe** swaps \`+/\` for \`-_\`. Turning off **Padding** drops the trailing \`=\`, as JWTs do. **Line length** wraps at 64 characters as PEM files do or at 76 as email (MIME) does. **As data URL** adds a \`data:\` prefix with the file type when Collet recognises it.

The encoding and decoding run in a worker on this page; nothing is sent anywhere.`,
});
