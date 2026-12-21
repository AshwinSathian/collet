import { defineTool } from "../core/tool";

export default defineTool({
  id: "escape",
  name: "Escape and unescape",
  group: "encode",
  title: "String escaper for JSON, JavaScript, HTML, shell, regex, SQL and CSV",
  description: "Escape or unescape text for a JSON or JavaScript string, HTML, a POSIX shell argument, a regex, an SQL literal or a CSV field.",
  blurb: "Escape text for JSON, JS, HTML, shell, regex, SQL or CSV",
  aliases: ["string escape", "unescape", "html entities", "html encode", "html decode", "json escape", "escape quotes", "shell quote", "regex escape", "sql escape", "csv escape", "stringify"],
  kind: "op",
  modes: [
    { id: "escape", label: "Escape", op: "escape.escape" },
    { id: "unescape", label: "Unescape", op: "escape.unescape" },
  ],
  options: [
    {
      id: "target",
      label: "For",
      type: "select",
      choices: [["json", "JSON string"], ["js", "JavaScript string"], ["html", "HTML"], ["shell", "Shell (POSIX)"], ["regex", "Regex"], ["sql", "SQL string"], ["csv", "CSV field"]],
      default: "json",
      remember: true,
    },
    { id: "ascii", label: "ASCII only", type: "toggle", default: false, remember: true, when: { mode: ["escape"] } },
  ],
  sample: 'She said "it\'s done"\n\tpath: C:\\temp\\new 😀',
  check: 'She said \\"it\'s done\\"\\n\\tpath: C:\\\\temp\\\\new 😀',
  related: ["url", "base64", "unicode", "json", "regex"],
  prose: `Pick what the text is going into under **For**. **Escape** makes the text safe to paste between that format's quotes; **Unescape** reads an escaped string back to plain text and reports the line and column of anything it cannot read.

## What each target does

- **JSON string** escapes quotes, backslashes and control characters. The output has no surrounding quotes; unescaping accepts it with or without them, and rejects escapes JSON does not have, such as \`\\x41\`.
- **JavaScript string** works inside single, double and backtick quotes, and escapes \`\${\` so a template literal stays literal. U+2028 and U+2029 are escaped because older engines end a line there.
- **HTML** escapes \`& < > " '\` for element text and quoted attributes. It does not make a \`javascript:\` URL in \`href\` harmless. Unescaping reads every numeric reference and the common named ones; unknown names are left as written and listed.
- **Shell** quotes for POSIX shells the way Python's \`shlex.quote\` does: single quotes, with \`'\` written as \`'"'"'\`. Unescaping splits shell words and removes quotes and backslashes.
- **Regex** uses \`RegExp.escape\` where the browser has it and the same rules otherwise.
- **SQL string** doubles single quotes, the standard rule. MySQL also treats backslashes as escapes by default; Collet points that out when your text has one. For anything a user typed, use a parameterised query instead.
- **CSV field** quotes only when needed (a comma, quote, line break or edge space). It warns when a field starts with \`=\`, \`+\`, \`-\` or \`@\`, which spreadsheets run as a formula.

**ASCII only** writes every non-ASCII character as an escape, for files that must stay 7-bit.`,
});
