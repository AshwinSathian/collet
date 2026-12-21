import { defineTool } from "../core/tool";

export default defineTool({
  id: "text",
  name: "Text operations",
  group: "text",
  title: "Case converter, line sorter and text counter",
  description: "Change case (camel, snake, kebab and more), sort and dedupe lines, trim, wrap, slugify, and count graphemes, words, lines and UTF-8 bytes.",
  blurb: "Case styles, sort, dedupe, wrap, slugify and honest character counts",
  aliases: ["case converter", "camelcase", "snake case", "kebab case", "title case", "uppercase", "lowercase", "sort lines", "remove duplicate lines", "dedupe", "word count", "character count", "letter counter", "slugify", "slug generator", "wrap text", "number lines", "trim whitespace", "reverse text"],
  kind: "op",
  modes: [
    { id: "case", label: "Case", op: "text.case" },
    { id: "sort", label: "Sort", op: "text.sort" },
    { id: "dedupe", label: "Dedupe", op: "text.dedupe" },
    { id: "trim", label: "Trim", op: "text.trim" },
    { id: "wrap", label: "Wrap", op: "text.wrap" },
    { id: "number", label: "Number", op: "text.number" },
    { id: "reverse", label: "Reverse", op: "text.reverse" },
    { id: "slug", label: "Slug", op: "text.slug" },
    { id: "count", label: "Count", op: "text.count" },
  ],
  options: [
    {
      id: "style", label: "Style", type: "select", default: "camel", remember: true, when: { mode: ["case"] },
      choices: [["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"], ["kebab", "kebab-case"], ["constant", "CONSTANT_CASE"], ["title", "Title Case"], ["sentence", "Sentence case"], ["lower", "lower case"], ["upper", "UPPER CASE"]],
    },
    { id: "order", label: "Order", type: "select", default: "natural", remember: true, when: { mode: ["sort"] }, choices: [["natural", "Natural (2 before 10)"], ["codepoint", "Code point"]] },
    { id: "reverse", label: "Descending", type: "toggle", default: false, when: { mode: ["sort"] } },
    { id: "unique", label: "Unique", type: "toggle", default: false, when: { mode: ["sort"] } },
    { id: "ignoreCase", label: "Ignore case", type: "toggle", default: false, when: { mode: ["dedupe"] } },
    { id: "trim", label: "Ignore surrounding spaces", type: "toggle", default: false, when: { mode: ["dedupe"] } },
    { id: "side", label: "Trim", type: "select", default: "both", when: { mode: ["trim"] }, choices: [["both", "Both ends"], ["start", "Start"], ["end", "End"]] },
    { id: "blank", label: "Drop blank lines", type: "toggle", default: false, when: { mode: ["trim"] } },
    { id: "width", label: "Columns", type: "number", default: 80, min: 1, max: 1000, remember: true, when: { mode: ["wrap"] } },
    { id: "start", label: "Start at", type: "number", default: 1, when: { mode: ["number"] } },
    { id: "sep", label: "Separator", type: "select", default: "space", when: { mode: ["number"] }, choices: [["space", "Two spaces"], ["tab", "Tab"], ["dot", "1. "], ["colon", "1: "]] },
    { id: "unit", label: "Reverse", type: "select", default: "lines", when: { mode: ["reverse"] }, choices: [["lines", "Line order"], ["chars", "Characters"]] },
    { id: "ascii", label: "ASCII only", type: "toggle", default: true, remember: true, when: { mode: ["slug"] } },
  ],
  sample: "user account ID\nHTTPResponseCode\nmax_retry_count\nbase64-encoded value",
  check: "userAccountId",
  related: ["regex", "diff", "unicode", "escape"],
  prose: `Pick an operation along the top. Each one works line by line and keeps your line endings, so a file with Windows line breaks comes back with Windows line breaks.

## Case styles

Words are found the way a programmer reads an identifier: \`HTTPResponseCode\` is HTTP, Response and Code; \`base64Encode\` is base64 and Encode; spaces, hyphens and underscores all separate words. Lower and upper case apply to the whole text unchanged; the other styles rebuild each line from its words, so punctuation is dropped.

## Sorting and duplicates

**Natural** order compares numbers by value, so \`file2\` comes before \`file10\`, and ignores case and accents when comparing. **Code point** order is what \`sort\` in a C locale gives. **Dedupe** keeps the first copy of each line where it was and can ignore case or surrounding spaces when comparing.

## Counting

Count reports several lengths because they differ. A family emoji is one character on screen, seven code points, eleven UTF-16 code units (what JavaScript's \`length\` returns) and 25 bytes in UTF-8. Database column limits are usually in characters or bytes depending on the engine; message limits on most platforms are in UTF-16 units or graphemes. Graphemes and words come from the browser's \`Intl.Segmenter\`, so the word count follows Unicode rules and works for languages without spaces only as far as the browser's dictionary does.

## Wrap and slug

Wrap breaks at spaces to fit the column count, keeps each line's indent, and splits words longer than the width. Slugs fold accents (é to e, ß to ss) and keep only a to z and digits unless you turn off **ASCII only**.`,
});
