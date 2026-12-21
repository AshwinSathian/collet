// Writes a 1200x630 share card per tool into dist/og/. Run after astro build.
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";

const tools = JSON.parse(readFileSync("dist/tools.json", "utf8"));
mkdirSync("dist/og", { recursive: true });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const wrap = (s, n) => {
  const out = [];
  let line = "";
  for (const w of s.split(" ")) {
    if ((line + " " + w).trim().length > n) {
      out.push(line.trim());
      line = w;
    } else line += " " + w;
  }
  out.push(line.trim());
  return out.slice(0, 3);
};
const card = (title, sub, group) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#0e1114"/>
  <rect x="0" y="0" width="1200" height="8" fill="#63d3c8"/>
  <g transform="translate(80 84) scale(2.6)" fill="none" stroke="#63d3c8" stroke-width="2.2"><circle cx="12" cy="12" r="8.5" stroke-dasharray="11.35 2" stroke-dashoffset="5.7"/><circle cx="12" cy="12" r="3.2"/></g>
  <text x="160" y="128" font-family="Menlo, DejaVu Sans Mono, monospace" font-size="40" fill="#e7eaee" font-weight="700">collet</text>
  <text x="80" y="250" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#9aa3ae">${esc(group)}</text>
  <text x="80" y="330" font-family="Helvetica, Arial, sans-serif" font-size="68" fill="#e7eaee" font-weight="700">${esc(title)}</text>
  ${wrap(sub, 48).map((l, i) => `<text x="80" y="${410 + i * 48}" font-family="Helvetica, Arial, sans-serif" font-size="36" fill="#c9d0d8">${esc(l)}</text>`).join("")}
  <text x="80" y="575" font-family="Helvetica, Arial, sans-serif" font-size="28" fill="#63d3c8">Runs in your browser. Nothing you paste is uploaded.</text>
</svg>`;
const jobs = tools.map((t) => sharp(Buffer.from(card(t.name, t.blurb, t.group))).png({ compressionLevel: 9 }).toFile(`dist/og/${t.id}.png`));
jobs.push(sharp(Buffer.from(card("Paste anything", "JSON, JWT, certificates, jq, SQL, hashes, regex, cron and more, named on paste.", "Developer tools"))).png().toFile("dist/og/home.png"));
await Promise.all(jobs);
console.log(`og: ${jobs.length} cards`);
