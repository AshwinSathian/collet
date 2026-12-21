import type { Detector } from "./types";

const PAIR = /^(\s*)(?:-\s+)?[A-Za-z_][\w.-]*:(?:\s+\S.*)?$/;

export const detectors: Detector[] = [
  {
    id: "yaml",
    tool: "convert",
    test(s) {
      if (s[0] === "{" || s[0] === "[" || s[0] === "<") return null;
      const lines = s.split("\n", 200).filter((l) => l.trim() && !/^\s*#/.test(l));
      const pairs = lines.filter((l) => PAIR.test(l));
      // "Key: value" lines alone are also HTTP headers or email headers; YAML shows nesting or a list.
      const nested = pairs.some((l) => /^\s+\S/.test(l)) || lines.some((l) => /^\s*-\s+\S/.test(l));
      if (s.startsWith("---\n") && lines.length > 1) return { summary: "YAML document", certain: true };
      if (pairs.length >= 3 && pairs.length >= lines.length * 0.6 && nested) return { summary: `YAML, ${pairs.length} keys`, certain: true };
      if (pairs.length >= 2 && pairs.length === lines.length) return { summary: "Looks like YAML", certain: false };
      return null;
    },
  },
  {
    id: "xml",
    tool: "convert",
    test(s) {
      if (s.startsWith("<?xml")) return { summary: "XML document", certain: true };
      const open = /^<([A-Za-z_][\w.:-]*)[\s>/]/.exec(s);
      if (!open || /^(html|svg|!doctype)$/i.test(open[1])) return null;
      if (new RegExp(`</${open[1].replace(/[.]/g, "\\.")}>\\s*$`).test(s)) return { summary: `XML, root element <${open[1]}>`, certain: true };
      return null;
    },
  },
  {
    id: "csv",
    tool: "convert",
    test(s) {
      const lines = s.split("\n", 20).filter((l) => l.trim());
      if (lines.length < 2 || /[{}<>]/.test(lines[0])) return null;
      for (const [d, name] of [[",", "CSV"], ["\t", "TSV"]] as const) {
        const n = lines[0].split(d).length;
        if (n > 1 && lines.every((l) => l.split(d).length === n)) return { summary: `${name}, ${n} columns`, certain: false };
      }
      return null;
    },
  },
];
