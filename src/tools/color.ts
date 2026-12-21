import { defineTool } from "../core/tool";

export default defineTool({
  id: "color",
  name: "Colour converter",
  group: "numbers",
  title: "Colour converter and WCAG contrast checker",
  description: "Convert between hex, rgb, hsl, hwb, lab, lch, oklab, oklch and Display P3. WCAG 2 contrast for a pair, with the nearest lightness that passes.",
  blurb: "Hex, RGB, HSL, OKLCH, P3 and WCAG contrast with a passing fix",
  aliases: ["color converter", "colour picker", "hex to rgb", "rgb to hex", "hex to hsl", "oklch", "oklab", "display p3", "contrast checker", "wcag contrast", "color contrast", "accessible colors", "css color", "lab", "lch"],
  kind: "op",
  modes: [{ id: "convert", label: "Convert", op: "color.convert" }],
  options: [],
  secondInput: { id: "bg", label: "Background, for contrast (optional)", placeholder: "#ffffff", sample: "#ffffff" },
  inputLabel: "Colour",
  sample: "oklch(70% 0.25 145)",
  check: "#008a00",
  related: ["number", "unicode", "text"],
  prose: `Type any CSS colour: \`#0a6464\`, \`rgb(10 100 100)\`, \`hsl(180 82% 22%)\`, \`oklch(45.7% 0.075 195)\`, \`color(display-p3 1 0 0)\` or a name such as \`rebeccapurple\`. Old comma syntax (\`rgba(0, 0, 0, 0.5)\`), percentages, angle units and \`none\` are read too. \`calc()\`, \`var()\` and relative colours are not: those need a browser's style engine, and this tool's parser runs in a worker.

## Conversions

Every form is computed from CIE XYZ with the matrices CSS Color 4 publishes, so the numbers match what browsers compute. A colour outside sRGB, such as a vivid OKLCH or a Display P3 red, cannot be written exactly as hex, rgb, hsl or hwb. Those four then show the sRGB colour that CSS gamut mapping picks (it lowers chroma until clipping is no longer visible) and a note says so; lab, lch, oklab, oklch and P3 keep the exact value. The **name** line gives the CSS name when the colour is one, and otherwise the closest name by OKLab distance.

## Contrast

Put a background in the second field to get the WCAG 2 contrast ratio and the pass or fail for normal text (4.5 AA, 7 AAA), large text (3 and 4.5) and interface parts (3). The ratio is rounded down, as WCAG requires: 4.499 fails. A translucent colour is blended over the background first.

When a level fails, the tool searches OKLCH lightness from your colour outwards, keeping its chroma and hue, and gives the nearest lightness that passes, already rounded to the hex it prints. The result is the smallest change in lightness, so the colour keeps its hue. WCAG 2 ratios do not track perceived contrast well for some pairs, dark ones in particular; treat a narrow pass as a prompt to look.`,
});
