import { defineTool } from "../core/tool";

export default defineTool({
  id: "unicode",
  name: "Unicode inspector",
  group: "encode",
  title: "Unicode inspector: code points, invisible characters and look-alikes",
  description: "See every code point with its UTF-8 and UTF-16 bytes and the four normal forms, and find invisible characters, bidi controls and look-alike letters.",
  blurb: "Code points, normal forms, invisible and look-alike characters",
  aliases: ["unicode", "code points", "zero width space", "invisible characters", "homoglyph", "confusables", "trojan source", "bidi", "normalize", "nfc", "nfd", "utf-8 bytes", "character inspector", "unicode lookup"],
  kind: "bench",
  modes: [{ id: "inspect", label: "Inspect", op: "unicode.inspect" }],
  options: [],
  sample: "p\u0430ypal.com \u2014 caf\u00e9 vs cafe\u0301\u200B \ud83d\udc4b\ud83c\udffd \u202Eevil\u202C",
  check: "mixes Latin with Cyrillic",
  related: ["escape", "url", "bytes", "text", "regex"],
  prose: `Each code point gets a row with its number (\`U+00E9\`), a name or its category and script, and its UTF-8 and UTF-16 bytes. Characters you cannot see appear as a label like \`[ZWSP]\` or a control picture like \`␇\`. Names come from a short built-in table, so most rows show the category instead. The first 2,000 code points are listed; the warnings cover the whole text.

## Warnings

- **Invisible characters**: zero-width spaces and joiners, a byte order mark, a soft hyphen. They make two identical-looking identifiers compare as different.
- **Bidirectional controls** reorder how text is displayed. A line that ends with one still open is the pattern of the Trojan Source attack (CVE-2021-42574).
- **Look-alike letters**: words that mix Latin with Cyrillic or Greek letters, such as \`pаypal\` with a Cyrillic \`а\`, and words written entirely in look-alikes. The list is a hand-picked set of Cyrillic and Greek letters, not the full Unicode confusables table, so rarer ones are missed.
- **Tag characters** can carry hidden ASCII text, a way to smuggle instructions to AI models. The hidden text is spelled out.
- Control characters, lone surrogates, spaces other than U+0020, mixed line endings, and text that is not in NFC.

**Select** next to a warning highlights its first place in your text. **Copy without hidden characters** copies the text with zero-width spaces, bidi controls and stray tag characters removed; the joiners and tags that emoji such as 👩‍💻 need are kept.

## Normal forms

\`é\` can be one code point or \`e\` plus a combining accent. NFC composes and NFD decomposes; NFKC and NFKD also fold characters such as \`ﬁ\` to \`fi\`. Each form shows whether it differs from your text and can be copied.`,
});
