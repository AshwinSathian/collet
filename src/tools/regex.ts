import { defineTool } from "../core/tool";

export default defineTool({
  id: "regex",
  name: "Regex tester",
  group: "text",
  title: "Regex tester for JavaScript and RE2",
  description: "Test a regular expression: highlighted matches, a table of groups and a replace preview. JavaScript or RE2 (Go) syntax; runaway patterns are stopped.",
  blurb: "JavaScript and RE2 regex with groups, replace and a time limit",
  aliases: ["regex101", "regexp", "regular expression", "regex tester", "regex online", "re2", "go regexp", "regex replace", "named groups", "catastrophic backtracking", "redos"],
  kind: "bench",
  modes: [{ id: "test", label: "Test", op: "regex.test" }],
  options: [{ id: "flavor", label: "Flavour", type: "select", default: "js", remember: true, choices: [["js", "JavaScript (this browser)"], ["re2", "RE2 (Go syntax, linear time)"]] }],
  pipe: {
    modes: [{ id: "replace", label: "Replace", op: "regex.replace" }],
    options: [
      { id: "pattern", label: "Pattern", type: "text", default: "" },
      { id: "flags", label: "Flags", type: "text", default: "g" },
      { id: "replacement", label: "Replace with", type: "text", default: "" },
      { id: "flavor", label: "Flavour", type: "select", default: "js", choices: [["js", "JavaScript"], ["re2", "RE2 (Go syntax)"]] },
    ],
  },
  inputLabel: "Test text",
  sample: "Invoices: INV-2026-0042 due 2026-12-31, INV-2025-0917 paid 2025-11-03.",
  check: "INV-2026-0042",
  related: ["text", "diff", "escape", "unicode"],
  prose: `Type a pattern, its flags and some text. Matches are highlighted in the text as you type, every match is listed with its position and capture groups, and a replacement string shows the result of a replace.

## Two flavours

**JavaScript** uses this browser's own engine, so what matches here matches in your code: lookbehind, named groups, Unicode property escapes, and the \`v\` flag's set operations all work as they do in \`new RegExp\`. Positions are UTF-16 indexes, as \`match.index\` reports them.

**RE2** is the engine behind Go's \`regexp\` package and Google's tools, run here through re2js. It guarantees time proportional to the text, which it buys by leaving out backreferences and lookahead. Use it to check that a pattern meant for Go, RE2-based log search or a service that uses RE2 is valid there. Only the \`i\`, \`m\`, \`s\` and \`g\` flags apply.

## Flags and replacement

Without \`g\`, only the first match counts, as with \`String.prototype.match\`; the table says so. The replacement uses JavaScript's syntax in both flavours: \`$1\`, \`$<name>\`, \`$&\` for the whole match and \`$$\` for a dollar sign.

## Runaway patterns

A pattern such as \`(a+)+$\` can take exponential time on text that almost matches. The tester runs in a worker and stops it after 2 seconds, says that it stopped, and keeps the page responsive. Nested quantifiers on overlapping input are the usual cause; rewrite the inner part so it cannot match the same text two ways, or test in RE2, which cannot backtrack. Safari's engine gives up on some of these patterns by itself within about a second and reports no match, so on Safari an unexpected “No match” for a pattern like this is worth checking in RE2.

Up to 1,000 matches are listed and highlighted.`,
});
