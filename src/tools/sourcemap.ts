import { defineTool } from "../core/tool";

export default defineTool({
  id: "sourcemap",
  name: "Stack trace decoder",
  group: "web",
  title: "Source map stack trace decoder",
  description: "Paste a minified JavaScript stack trace, add the .map files, and get the original file, line, column and source line for each frame.",
  blurb: "Map minified stack frames back to your source",
  aliases: ["source map", "sourcemap", "unminify stack trace", "stack trace decoder", "symbolicate", "deminify", "source map explorer", "js.map", "error stack"],
  kind: "bench",
  modes: [{ id: "resolve", label: "Resolve", op: "sourcemap.resolve" }],
  options: [],
  sample: "RangeError: Negative quantity for Cups\n    at n (https://shop.example/assets/index-4f2a9c.js:1:51)\n    at https://shop.example/assets/index-4f2a9c.js:1:161\n    at Array.reduce (<anonymous>)\n    at c (https://shop.example/assets/index-4f2a9c.js:1:145)\n    at o (https://shop.example/assets/index-4f2a9c.js:1:196)\n    at https://shop.example/assets/index-4f2a9c.js:1:217\n    at https://shop.example/assets/index-4f2a9c.js:1:280",
  check: "src/cart.ts:8:",
  accept: ".map,.js,.mjs,.cjs,.json",
  related: ["json", "base64", "har"],
  prose: `Paste a stack trace from production, where the file is \`index-4f2a9c.js\` and every frame is on line 1, then add the source maps your build wrote. Each frame is resolved to the original file, line and column, with the surrounding lines of source when the map includes them.

## Formats

- Chrome, Edge and Node: \`at fn (https://…/app.js:1:2345)\`
- Firefox and Safari: \`fn@https://…/app.js:1:2345\`

Frames are matched to maps by file name: \`app.js\` uses \`app.js.map\`, or a map whose \`file\` field says \`app.js\`. You can also add the minified \`.js\` files: an inline \`sourceMappingURL=data:\` map is read from the file, and a reference to another \`.map\` is followed when that map is loaded. Indexed maps (with \`sections\`) work too. Resolution uses source-map-js, the library behind many bundlers.

## Reading the result

The **name** column is the name the map records at that position, which is usually the identifier being called or thrown, not the function the frame is in. Bundlers record a name only where they renamed something, so it is often empty, and the page says so rather than guessing.

A frame stays unresolved, with the reason, when no loaded map covers its file, when the map has no mapping at that line and column (usually a map from a different build), or when the frame is a built-in such as \`Array.reduce\` or code run through \`eval\`.

Your maps and source never leave the page. **Copy** gives the resolved trace in Chrome's format.`,
});
