import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "patch",
    tool: "diff",
    test(s) {
      const git = s.startsWith("diff --git ");
      if (!git && !/^--- .*\n\+\+\+ /.test(s)) return null;
      if (!/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(s)) return git ? { summary: "Git diff with no text changes", certain: true } : null;
      const files = (s.match(/^\+\+\+ /gm) ?? []).length;
      let add = 0;
      let del = 0;
      for (const l of s.split("\n")) {
        if (l.startsWith("+") && !l.startsWith("+++ ")) add++;
        else if (l.startsWith("-") && !l.startsWith("--- ")) del++;
      }
      return { summary: `Unified diff, ${files} file${files === 1 ? "" : "s"}, +${add} −${del}`, certain: true };
    },
  },
];
