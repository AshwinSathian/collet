import { defineTool } from "../core/tool";

export default defineTool({
  id: "bytes",
  name: "Hex, Base32, Base58, binary",
  group: "encode",
  title: "Hex dump, hex, Base32, Base58 and binary converter",
  description: "Turn text or a file into an xxd-style hex dump, hex, Base32, Base58 or binary, and back. Text in UTF-8, UTF-16 or Latin-1.",
  blurb: "Hex dump like xxd, plus hex, Base32, Base58 and binary",
  aliases: ["hex dump", "xxd", "hexdump", "hex to text", "text to hex", "base32", "base58", "binary to text", "text to binary", "hex decode", "bytes", "base58check"],
  kind: "op",
  modes: [
    { id: "encode", label: "To", op: "bytes.encodeFile" },
    { id: "decode", label: "From", op: "bytes.decode" },
  ],
  options: [
    { id: "format", label: "Format", type: "select", choices: [["dump", "Hex dump (xxd)"], ["hex", "Hex"], ["base32", "Base32"], ["base58", "Base58"], ["binary", "Binary"]], default: "dump", remember: true },
    { id: "charset", label: "Text as", type: "select", choices: [["utf-8", "UTF-8"], ["utf-16le", "UTF-16 LE"], ["utf-16be", "UTF-16 BE"], ["latin1", "Latin-1"]], default: "utf-8", remember: true },
    { id: "sep", label: "Separator", type: "select", choices: [["none", "None"], ["space", "Space"], ["colon", "Colon"]], default: "none", remember: true, when: { mode: ["encode"] } },
  ],
  sample: "Collet: é ✓\n",
  check: "00000000: 436f 6c6c 6574 3a20 c3a9 20e2 9c93 0a    Collet: .. ....",
  accept: "",
  related: ["base64", "unicode", "hash", "compress", "number"],
  prose: `Choose **To** to turn text or a file into the chosen format, or **From** to read that format back into bytes. Typed text becomes bytes in the encoding under **Text as**, so the same word gives different hex in UTF-8 and UTF-16. A file is read as its exact bytes.

## Formats

- **Hex dump** prints 16 bytes per line with the offset and a text column, the layout of \`xxd\`. Bytes outside printable ASCII show as dots. Dumps over 8 MB are cut, and the output says so.
- **Hex** is two digits per byte, with an optional space or colon between bytes. Reading hex back accepts spaces, colons, commas, \`0x\` and \`\\x\` prefixes, and a full \`xxd\` dump, so you can paste one in and get the bytes out (like \`xxd -r\`).
- **Base32** follows RFC 4648: letters A to Z and digits 2 to 7, padded with \`=\`. Lower case and missing padding are read too. Base32 has no 0, 1, 8 or 9; if your text has them, it is probably Crockford Base32 or hex, and the error says so.
- **Base58** uses the Bitcoin alphabet, which leaves out 0, O, I and l. When the last four bytes are a valid double SHA-256 checksum (Base58Check, used by Bitcoin addresses), the output names the version byte. Base58 is limited to 64 KB here because its cost grows with the square of the length.
- **Binary** writes eight bits per byte, separated by spaces.

## What comes out of From

Bytes that form valid text in the chosen encoding are shown as text. Bytes that start like a PNG, PDF, ZIP or another known format are named and saved with that extension. Anything else is shown as a hex preview; use **Save** to write the file.`,
});
