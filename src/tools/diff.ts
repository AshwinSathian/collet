import { defineTool } from "../core/tool";

export default defineTool({
  id: "diff",
  name: "Text diff",
  group: "text",
  title: "Text diff: compare two texts side by side",
  description: "Compare two texts by line, word or character, side by side or unified. Ignore whitespace or case, and save the result as a unified patch.",
  blurb: "Line, word and character diff, side by side or unified, with a patch",
  aliases: ["diff checker", "text compare", "compare text", "diffchecker", "compare files", "unified diff", "patch", "difference", "diff online"],
  kind: "bench",
  modes: [{ id: "compare", label: "Compare", op: "diff.compare" }],
  options: [
    { id: "level", label: "Highlight", type: "select", choices: [["word", "Words"], ["char", "Characters"], ["line", "Lines"]], default: "word", remember: true },
    { id: "layout", label: "View", type: "select", choices: [["split", "Side by side"], ["unified", "Unified"]], default: "split", remember: true },
    { id: "ws", label: "Ignore whitespace", type: "toggle", default: false, remember: true },
    { id: "case", label: "Ignore case", type: "toggle", default: false, remember: true },
  ],
  sample: `server {
    listen 80;
    server_name example.com;
    root /var/www/html;

    location / {
        try_files $uri $uri/ =404;
    }
}`,
  check: "server_name example.com www.example.com;",
  accept: "",
  related: ["json-diff", "format", "text", "regex", "json"],
  prose: `Paste the original text on the left and the changed text on the right. Changed lines are paired and the words that differ inside them are marked; **Highlight** switches to single characters, which suits IDs and hashes, or to whole lines.

## Views

**Side by side** puts the two versions in columns with their own line numbers. **Unified** shows one column with removed lines marked \`-\` and added lines \`+\`, as \`git diff\` does. Long unchanged stretches are folded to three lines of context on each side; **Show** unfolds them.

## Ignoring whitespace and case

**Ignore whitespace** compares lines with every space and tab removed, so re-indented code and trailing spaces do not count as changes. **Ignore case** compares lines in lower case. Both change only what is reported here. The saved patch always records every difference, because a patch that skipped whitespace would not apply.

Windows line endings (CRLF) and Unix line endings compare as equal.

## Patches

**Save patch** writes a unified diff of left against right, with three lines of context, that \`git apply\` and \`patch -p0\` accept. The file names in the patch are \`left\` and \`right\`, or the names of the files you opened.

Paste a unified diff into the left side with the right side empty, and it is shown as a coloured diff, one section per file, instead of being compared.

## Limits

Lines are matched with the Myers algorithm, which slows down when two large texts have little in common. A comparison that takes more than 10 seconds stops and says so.`,
});
