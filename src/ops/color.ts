import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

// CSS colour parsing and conversion, written out because workers have no CSS parser.
// Matrices and algorithms follow CSS Color Module Level 4 (sample code in its section 18).

type V3 = [number, number, number];
type M3 = [V3, V3, V3];
const mul = (m: M3, v: V3): V3 => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];

const SRGB_XYZ: M3 = [[0.41239079926595934, 0.357584339383878, 0.1804807884018343], [0.21263900587151027, 0.715168678767756, 0.07219231536073371], [0.01933081871559182, 0.11919477979462598, 0.9505321522496607]];
const XYZ_SRGB: M3 = [[3.2409699419045226, -1.537383177570094, -0.4986107602930034], [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559], [0.05563007969699366, -0.20397695888897652, 1.0569715142428786]];
const P3_XYZ: M3 = [[0.4865709486482162, 0.26566769316909306, 0.1982172852343625], [0.2289745640697488, 0.6917385218365064, 0.079286914093745], [0, 0.04511338185890264, 1.043944368900976]];
const XYZ_P3: M3 = [[2.493496911941425, -0.9313836179191239, -0.40271078445071684], [-0.8294889695615747, 1.7626640603183463, 0.023624685841943577], [0.03584583024378447, -0.07617238926804182, 0.9568845240076872]];
const D65_D50: M3 = [[1.0479297925449969, 0.022946870601609652, -0.05019226628920524], [0.02962780877005599, 0.9904344267538799, -0.017073799063418826], [-0.009243040646204504, 0.015055191490298152, 0.7518742814281371]];
const D50_D65: M3 = [[0.955473421488075, -0.02309845494876471, 0.06325924320057072], [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323], [0.012314014864481998, -0.020507649298898964, 1.330365926242124]];
const XYZ_LMS: M3 = [[0.819022437996703, 0.3619062600528904, -0.1288737815209879], [0.0329836539323885, 0.9292868615863434, 0.0361446663506424], [0.0481771893596242, 0.2642395317527308, 0.6335478284694309]];
const LMS_OKLAB: M3 = [[0.210454268309314, 0.7936177747023054, -0.0040720430116193], [1.9779985324311684, -2.42859224204858, 0.450593709617411], [0.0259040424655478, 0.7827717124575296, -0.8086757549230774]];
const OKLAB_LMS: M3 = [[1, 0.3963377773761749, 0.2158037573099136], [1, -0.1055613458156586, -0.0638541728258133], [1, -0.0894841775298119, -1.2914855480194092]];
const LMS_XYZ: M3 = [[1.2268798758459243, -0.5578149944602171, 0.2813910456659647], [-0.0405757452148008, 1.112286803280317, -0.0717110580655164], [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816]];
const D50: V3 = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

const toLin = (c: number) => (Math.abs(c) <= 0.04045 ? c / 12.92 : Math.sign(c) * ((Math.abs(c) + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => (Math.abs(c) <= 0.0031308 ? c * 12.92 : Math.sign(c) * (1.055 * Math.abs(c) ** (1 / 2.4) - 0.055));

/** Every colour is held as CIE XYZ (D65) plus alpha. */
export interface Colour {
  xyz: V3;
  alpha: number;
}

export const srgbToXyz = (rgb: V3): V3 => mul(SRGB_XYZ, rgb.map(toLin) as V3);
export const xyzToSrgb = (xyz: V3): V3 => mul(XYZ_SRGB, xyz).map(fromLin) as V3;
const p3ToXyz = (rgb: V3): V3 => mul(P3_XYZ, rgb.map(toLin) as V3);
const xyzToP3 = (xyz: V3): V3 => mul(XYZ_P3, xyz).map(fromLin) as V3;

function labToXyz([L, a, b]: V3): V3 {
  const f1 = (L + 16) / 116;
  const f0 = a / 500 + f1;
  const f2 = f1 - b / 200;
  const x = f0 ** 3 > EPS ? f0 ** 3 : (116 * f0 - 16) / KAPPA;
  const y = L > KAPPA * EPS ? ((L + 16) / 116) ** 3 : L / KAPPA;
  const z = f2 ** 3 > EPS ? f2 ** 3 : (116 * f2 - 16) / KAPPA;
  return mul(D50_D65, [x * D50[0], y * D50[1], z * D50[2]]);
}
function xyzToLab(xyz: V3): V3 {
  const d50 = mul(D65_D50, xyz);
  const f = d50.map((v, i) => {
    const x = v / D50[i];
    return x > EPS ? Math.cbrt(x) : (KAPPA * x + 16) / 116;
  });
  return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
}
export const xyzToOklab = (xyz: V3): V3 => mul(LMS_OKLAB, mul(XYZ_LMS, xyz).map(Math.cbrt) as V3);
export const oklabToXyz = (lab: V3): V3 => mul(LMS_XYZ, mul(OKLAB_LMS, lab).map((v) => v ** 3) as V3);

const toPolar = ([L, a, b]: V3): V3 => {
  const C = Math.hypot(a, b);
  const H = C < 1e-9 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return [L, C, H];
};
const fromPolar = ([L, C, H]: V3): V3 => [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];

function hslToRgb([h, s, l]: V3): V3 {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
function rgbToHsl([r, g, b]: V3): V3 {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 1e-7) {
    s = l === 0 || l === 1 ? 0 : (max - l) / Math.min(l, 1 - l);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  if (s < 0) {
    h += 180;
    s = Math.abs(s);
  }
  return [h % 360, s, l];
}
function hwbToRgb([h, w, b]: V3): V3 {
  if (w + b >= 1) {
    const g = w / (w + b);
    return [g, g, g];
  }
  return hslToRgb([h, 1, 0.5]).map((c) => c * (1 - w - b) + w) as V3;
}
function rgbToHwb(rgb: V3): V3 {
  const [h] = rgbToHsl(rgb);
  return [h, Math.min(...rgb), 1 - Math.max(...rgb)];
}

// ---- parsing ----

export class ColourError extends Error {}

export const NAMED: Record<string, string> = Object.fromEntries(
  "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32"
    .split(" ")
    .reduce<[string, string][]>((acc, x, i, a) => (i % 2 ? acc : [...acc, [x, a[i + 1]]]), []),
);

function hexToRgb(h: string): [V3, number] {
  const x = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
  const n = (i: number) => parseInt(x.slice(i, i + 2), 16) / 255;
  return [[n(0), n(2), n(4)], x.length === 8 ? n(6) : 1];
}

/** One argument: a number, a percentage, an angle, or `none`. */
interface Arg {
  v: number;
  unit: "" | "%" | "deg" | "rad" | "grad" | "turn" | "none";
  raw: string;
}

function args(body: string, fn: string): { parts: Arg[]; alpha?: Arg } {
  const legacy = body.includes(",");
  let main = body;
  let alphaText: string | undefined;
  if (legacy) {
    const bits = body.split(",").map((s) => s.trim());
    if (bits.some((b) => !b)) throw new ColourError(`An empty value in ${fn}(): check the commas`);
    if (bits.length === 4) alphaText = bits.pop();
    main = bits.join(" ");
  } else if (body.includes("/")) {
    const [a, b, ...rest] = body.split("/");
    if (rest.length) throw new ColourError(`Only one “/” is allowed in ${fn}(), before the alpha value`);
    main = a;
    alphaText = b.trim();
  }
  const parse = (t: string): Arg => {
    if (/^none$/i.test(t)) return { v: 0, unit: "none", raw: t };
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/i.exec(t);
    if (!m) throw new ColourError(`“${t}” is not a number in ${fn}()`);
    return { v: Number(m[1]), unit: (m[2]?.toLowerCase() ?? "") as Arg["unit"], raw: t };
  };
  const parts = main.trim().split(/\s+/).filter(Boolean).map(parse);
  return { parts, alpha: alphaText !== undefined ? parse(alphaText) : undefined };
}

const angle = (a: Arg) => {
  const deg = a.unit === "rad" ? (a.v * 180) / Math.PI : a.unit === "grad" ? a.v * 0.9 : a.unit === "turn" ? a.v * 360 : a.v;
  return ((deg % 360) + 360) % 360;
};
/** A number or a percentage, where 100% is `full`. */
const num = (a: Arg, full: number) => (a.unit === "%" ? (a.v / 100) * full : a.v);
const alphaOf = (a?: Arg) => (a ? Math.min(1, Math.max(0, a.unit === "%" ? a.v / 100 : a.v)) : 1);

export function parseColour(input: string): Colour {
  const s = input.trim().toLowerCase().replace(/;$/, "");
  if (!s) throw new ColourError("Type a colour: #0a6464, rgb(10 100 100), oklch(45% 0.08 195), teal");
  if (s === "transparent") return { xyz: [0, 0, 0], alpha: 0 };
  if (NAMED[s]) return { xyz: srgbToXyz(hexToRgb(NAMED[s])[0]), alpha: 1 };
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex && (s.startsWith("#") || /\d/.test(s))) {
    const [rgb, alpha] = hexToRgb(hex[1]);
    return { xyz: srgbToXyz(rgb), alpha };
  }
  if (/^#/.test(s)) throw new ColourError("A hex colour has 3, 4, 6 or 8 hex digits after #");
  const m = /^([a-z-]+)\(\s*(.*?)\s*\)$/s.exec(s);
  if (!m) throw new ColourError(`“${input.trim()}” is not a colour this tool reads`);
  const fn = m[1];
  if (/\b(calc|var|from)\b/.test(m[2])) throw new ColourError("calc(), var() and relative colours (from …) need a browser's CSS engine; type plain numbers");
  if (fn === "color") return colorFn(m[2]);
  const { parts, alpha } = args(m[2], fn);
  const need = (n: number) => {
    if (parts.length !== n) throw new ColourError(`${fn}() needs ${n} values before the alpha, found ${parts.length}`);
  };
  const a = alphaOf(alpha);
  switch (fn) {
    case "rgb":
    case "rgba": {
      need(3);
      return { xyz: srgbToXyz(parts.map((p) => num(p, 255) / 255) as V3), alpha: a };
    }
    case "hsl":
    case "hsla": {
      need(3);
      return { xyz: srgbToXyz(hslToRgb([angle(parts[0]), num(parts[1], 100) / 100, num(parts[2], 100) / 100])), alpha: a };
    }
    case "hwb": {
      need(3);
      return { xyz: srgbToXyz(hwbToRgb([angle(parts[0]), num(parts[1], 100) / 100, num(parts[2], 100) / 100])), alpha: a };
    }
    case "lab": {
      need(3);
      return { xyz: labToXyz([num(parts[0], 100), num(parts[1], 125), num(parts[2], 125)]), alpha: a };
    }
    case "lch": {
      need(3);
      return { xyz: labToXyz(fromPolar([num(parts[0], 100), num(parts[1], 150), angle(parts[2])])), alpha: a };
    }
    case "oklab": {
      need(3);
      return { xyz: oklabToXyz([num(parts[0], 1), num(parts[1], 0.4), num(parts[2], 0.4)]), alpha: a };
    }
    case "oklch": {
      need(3);
      return { xyz: oklabToXyz(fromPolar([num(parts[0], 1), num(parts[1], 0.4), angle(parts[2])])), alpha: a };
    }
    default:
      throw new ColourError(`${fn}() is not a CSS colour function`);
  }
}

function colorFn(body: string): Colour {
  const space = body.trim().split(/\s+/)[0];
  const { parts, alpha } = args(body.trim().slice(space.length), "color");
  if (parts.length !== 3) throw new ColourError(`color() needs a space and 3 values, found ${parts.length}`);
  const v = parts.map((x) => num(x, 1)) as V3;
  const a = alphaOf(alpha);
  if (space === "srgb") return { xyz: srgbToXyz(v), alpha: a };
  if (space === "srgb-linear") return { xyz: mul(SRGB_XYZ, v), alpha: a };
  if (space === "display-p3") return { xyz: p3ToXyz(v), alpha: a };
  if (space === "xyz" || space === "xyz-d65") return { xyz: v, alpha: a };
  if (space === "xyz-d50") return { xyz: mul(D50_D65, v), alpha: a };
  throw new ColourError(`color(${space} …) is not supported here; use srgb, srgb-linear, display-p3, xyz-d65 or xyz-d50`);
}

// ---- gamut mapping (CSS Color 4, section 13.2) ----

const inSrgb = (rgb: V3, e = 1e-6) => rgb.every((c) => c >= -e && c <= 1 + e);
const clip = (rgb: V3): V3 => rgb.map((c) => Math.min(1, Math.max(0, c))) as V3;
const deltaEOK = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Maps an OKLCH colour into sRGB by lowering chroma until clipping is no longer visible. Returns gamma-encoded sRGB. */
export function mapToSrgb(lch: V3): V3 {
  const [L, C, H] = lch;
  if (L >= 1) return [1, 1, 1];
  if (L <= 0) return [0, 0, 0];
  const rgbOf = (c: number) => xyzToSrgb(oklabToXyz(fromPolar([L, c, H])));
  if (inSrgb(rgbOf(C))) return clip(rgbOf(C));
  const JND = 0.02;
  const eps = 0.0001;
  let min = 0;
  let max = C;
  let minInGamut = true;
  let clipped = clip(rgbOf(C));
  if (deltaEOK(xyzToOklab(srgbToXyz(clipped)), fromPolar(lch)) < JND) return clipped;
  while (max - min > eps) {
    const chroma = (min + max) / 2;
    const cur = rgbOf(chroma);
    if (minInGamut && inSrgb(cur)) {
      min = chroma;
      continue;
    }
    clipped = clip(cur);
    const E = deltaEOK(xyzToOklab(srgbToXyz(clipped)), fromPolar([L, chroma, H]));
    if (E < JND) {
      if (JND - E < eps) return clipped;
      minInGamut = false;
      min = chroma;
    } else max = chroma;
  }
  return clipped;
}

// ---- output ----

const r = (x: number, d: number) => String(Number(x.toFixed(d)) === 0 ? 0 : Number(x.toFixed(d)));
const pct = (x: number, d = 1) => `${r(x * 100, d)}%`;
const alphaText = (a: number) => (a < 1 ? ` / ${r(a, 3)}` : "");
const hex2 = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0");

export function toHexString(rgb: V3, alpha = 1): string {
  return `#${rgb.map(hex2).join("")}${alpha < 1 ? hex2(alpha) : ""}`;
}

export interface Forms {
  srgb: V3;
  inGamut: boolean;
  inP3: boolean;
  lines: [string, string][];
}

export function forms(c: Colour): Forms {
  const raw = xyzToSrgb(c.xyz);
  const oklab = xyzToOklab(c.xyz);
  const oklch = toPolar(oklab);
  const inGamut = inSrgb(raw, 1e-4);
  const rgb = inGamut ? clip(raw) : mapToSrgb(oklch);
  const lab = xyzToLab(c.xyz);
  const lch = toPolar(lab);
  const hsl = rgbToHsl(rgb);
  const hwb = rgbToHwb(rgb);
  const p3 = xyzToP3(c.xyz);
  const a = alphaText(c.alpha);
  const lines: [string, string][] = [
    ["hex", toHexString(rgb, c.alpha)],
    ["rgb", `rgb(${rgb.map((x) => r(x * 255, 0)).join(" ")}${a})`],
    ["hsl", `hsl(${r(hsl[0], 1)} ${pct(hsl[1])} ${pct(hsl[2])}${a})`],
    ["hwb", `hwb(${r(hwb[0], 1)} ${pct(hwb[1])} ${pct(hwb[2])}${a})`],
    ["lab", `lab(${r(lab[0], 2)}% ${r(lab[1], 2)} ${r(lab[2], 2)}${a})`],
    ["lch", `lch(${r(lch[0], 2)}% ${r(lch[1], 2)} ${r(lch[2], 2)}${a})`],
    ["oklab", `oklab(${pct(oklab[0], 2)} ${r(oklab[1], 4)} ${r(oklab[2], 4)}${a})`],
    ["oklch", `oklch(${pct(oklch[0], 2)} ${r(oklch[1], 4)} ${r(oklch[2], 2)}${a})`],
    ["display-p3", `color(display-p3 ${p3.map((x) => r(x, 4)).join(" ")}${a})`],
  ];
  return { srgb: rgb, inGamut, inP3: inSrgb(p3, 1e-4), lines };
}

function nearestName(rgb: V3): string {
  const hex = toHexString(rgb).slice(1);
  const exact = Object.keys(NAMED).filter((k) => NAMED[k] === hex);
  if (exact.length) return exact.join(", ");
  const me = xyzToOklab(srgbToXyz(rgb));
  let best = "";
  let bestD = Infinity;
  for (const [k, v] of Object.entries(NAMED)) {
    const d = deltaEOK(me, xyzToOklab(srgbToXyz(hexToRgb(v)[0])));
    if (d < bestD) [best, bestD] = [k, d];
  }
  return `none; closest is ${best} (ΔEOK ${r(bestD, 3)})`;
}

// ---- contrast (WCAG 2.2, 1.4.3, 1.4.6, 1.4.11) ----

export const luminance = (rgb: V3) => {
  const [R, G, B] = rgb.map(toLin);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
};
export const contrast = (a: V3, b: V3) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (fg: V3, alpha: number, bg: V3): V3 => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha)) as V3;

/** The OKLCH lightness nearest the colour's own that reaches `target` against bg, keeping chroma and hue. */
export function nearestPassing(lch: V3, bg: V3, target: number): { rgb: V3; L: number; ratio: number } | null {
  for (let step = 0; step <= 1000; step++) {
    for (const dir of [-1, 1]) {
      const L = lch[0] + (dir * step) / 1000;
      if (L < 0 || L > 1) continue;
      // Round to 8 bits first: that is what the printed hex gives.
      const rgb = mapToSrgb([L, lch[1], lch[2]]).map((c) => Math.round(c * 255) / 255) as V3;
      const ratio = contrast(rgb, bg);
      if (ratio >= target) return { rgb, L, ratio };
    }
  }
  return null;
}

const verdict = (ratio: number, need: number) => `${ratio >= need ? "pass" : "fail"} (needs ${need})`;

export function describe(text: string, bgText: string): Result {
  let c: Colour;
  try {
    c = parseColour(text);
  } catch (e) {
    if (e instanceof ColourError) return fail(e.message, { hint: "Accepted: #hex, rgb(), hsl(), hwb(), lab(), lch(), oklab(), oklch(), color(display-p3 …) and the 148 CSS colour names." });
    throw e;
  }
  const f = forms(c);
  const pad = 12;
  const lines = f.lines.map(([k, v]) => `${k.padEnd(pad)}${v}`);
  lines.push(`${"name".padEnd(pad)}${nearestName(f.srgb)}`);
  const notes: string[] = [];
  const warnings: string[] = [];
  if (!f.inGamut) warnings.push(`Outside sRGB${f.inP3 ? " but inside Display P3" : ", and outside Display P3"}. hex, rgb, hsl and hwb show the nearest sRGB colour found by lowering chroma (CSS Color 4 gamut mapping); the other forms keep the exact colour.`);
  if (bgText.trim()) {
    let bg: Colour;
    try {
      bg = parseColour(bgText);
    } catch (e) {
      if (e instanceof ColourError) return fail(`Background: ${e.message}`);
      throw e;
    }
    const bgRgb0 = forms(bg).srgb;
    const bgRgb = bg.alpha < 1 ? over(bgRgb0, bg.alpha, [1, 1, 1]) : bgRgb0;
    if (bg.alpha < 1) notes.push("The background is translucent; it was placed over white to measure contrast.");
    const fgRgb = c.alpha < 1 ? over(f.srgb, c.alpha, bgRgb) : f.srgb;
    if (c.alpha < 1) notes.push("The colour is translucent; it was blended over the background to measure contrast.");
    const ratio = contrast(fgRgb, bgRgb);
    const shown = Math.floor(ratio * 100) / 100;
    lines.push("", `Contrast with ${toHexString(bgRgb)}`);
    lines.push(`  Ratio         ${shown.toFixed(2)} : 1`);
    lines.push(`  Normal text   AA ${verdict(ratio, 4.5)}, AAA ${verdict(ratio, 7)}`);
    lines.push(`  Large text    AA ${verdict(ratio, 3)}, AAA ${verdict(ratio, 4.5)}`);
    lines.push(`  UI and icons  ${verdict(ratio, 3)}`);
    const lch = toPolar(xyzToOklab(srgbToXyz(fgRgb)));
    for (const [label, need] of [["AA", 4.5], ["AAA", 7]] as const) {
      if (ratio >= need) continue;
      const n = nearestPassing(lch, bgRgb, need);
      lines.push(n
        ? `  Nearest ${label.padEnd(4)}  ${toHexString(n.rgb)}  oklch(${pct(n.L, 1)} ${r(lch[1], 4)} ${r(lch[2], 1)}), ${(Math.floor(n.ratio * 100) / 100).toFixed(2)} : 1`
        : `  Nearest ${label.padEnd(4)}  none: no lightness of this hue reaches ${need} : 1 on this background`);
    }
  }
  return ok(lines.join("\n"), { notes, warnings, filename: "colour.txt" });
}

export const ops: Record<string, Op> = {
  convert: { label: "Convert a colour", in: "text", out: "text", cost: "live", run: async (i, o: Opts) => describe(await asText(i), String(o.bg ?? "")) },
};
