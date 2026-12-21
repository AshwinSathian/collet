import { defineTool } from "../core/tool";

const BASES: [string, string][] = Array.from({ length: 35 }, (_, i) => [String(i + 2), `Base ${i + 2}`]);

export default defineTool({
  id: "number",
  name: "Number inspector",
  group: "numbers",
  title: "Number base converter and IEEE 754 float inspector",
  description: "Convert integers between bases 2 to 36 without losing digits, see two's complement at 8 to 64 bits, and the exact value a float stores (why 0.1 + 0.2 ≠ 0.3).",
  blurb: "Bases 2 to 36, two's complement, and the exact value of a float",
  aliases: ["base converter", "hex to decimal", "decimal to hex", "binary to decimal", "decimal to binary", "octal", "radix", "twos complement", "ieee 754", "float to binary", "floating point", "0.1 + 0.2", "bigint"],
  kind: "op",
  modes: [{ id: "inspect", label: "Inspect", op: "number.inspect" }],
  options: [
    { id: "from", label: "Input base", type: "select", default: "auto", choices: [["auto", "Auto (0x, 0b, 0o)"], ...BASES] },
    { id: "to", label: "Also show", type: "select", default: "36", remember: true, choices: BASES },
  ],
  inputLabel: "Number",
  sample: "0.1 + 0.2",
  check: "0.30000000000000004",
  related: ["bytes", "color", "cidr", "time"],
  prose: `Type an integer, a decimal, or a sum of two decimals. Integers can carry a prefix (\`0x\` hex, \`0b\` binary, \`0o\` octal) or you can set **Input base** to read plain digits in any base from 2 to 36. Underscores between digits are ignored, as in JavaScript literals.

## Integers

Conversion uses BigInt, so a 64-bit ID or a 200-digit number keeps every digit. The two's complement table shows how the value is stored at 8, 16, 32 and 64 bits, signed and unsigned, and says where it does not fit. A hex value of exactly 8 or 16 digits is also read as float32 or float64 bits, which helps when a debugger or a binary dump shows you raw bits.

## Floats

A decimal such as \`0.1\` is shown as float64 (what a JavaScript number is) and float32: the sign bit, the exponent with its bias removed, the mantissa, and the exact decimal value of what is stored. That value is computed with integer arithmetic, not by printing more digits of a float, so it is exact: \`0.1\` is stored as 0.1000000000000000055511151231257827021181583404541015625.

## Why 0.1 + 0.2 is not 0.3

Type \`0.1 + 0.2\`. Both operands are rounded to the nearest double when they are read, both roundings go up, and the sum lands on the double after the one closest to 0.3, which prints as 0.30000000000000004. The tool shows each stored value, the exact decimal answer and the double nearest to it, and whether \`===\` would be true. Sums, differences and products of two decimals are supported; for money, store whole cents or use a decimal type.`,
});
