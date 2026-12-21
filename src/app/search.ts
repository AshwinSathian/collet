// Ranking for the palette. Pure, so it is unit-tested in Node.

export interface Entry {
  id: string;
  label: string;
  hint?: string;
  aliases: string[];
  kind: "action" | "tool" | "doc";
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9+#.]+/g, " ").trim();

/** Damerau-Levenshtein distance capped at 2. */
function near(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function wordScore(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 3;
    if (w.startsWith(q)) best = Math.max(best, 2);
    else if (q.length >= 4 && (near(q, w) <= 1 || near(q, w.slice(0, q.length)) <= 1)) best = Math.max(best, 1);
  }
  return best;
}

export function score(query: string, e: Entry): number {
  const q = norm(query);
  if (!q) return 1;
  const label = norm(e.label);
  const phrases = [label, ...e.aliases.map(norm)];
  if (label === q) return 1000;
  if (label.startsWith(q)) return 900;
  if (phrases.some((p) => p === q)) return 850;
  if (phrases.some((p) => p.startsWith(q))) return 800;
  if (phrases.some((p) => p.includes(q))) return 700;
  const words = [...new Set(phrases.join(" ").split(" "))];
  const qs = q.split(" ");
  let total = 0;
  for (const part of qs) {
    const s = wordScore(part, words);
    if (!s) return 0;
    total += s;
  }
  return 100 + total * 50;
}

export function rank(query: string, entries: Entry[], limit = 30): Entry[] {
  return entries
    .map((e, i) => ({ e, i, s: score(query, e) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.e);
}
