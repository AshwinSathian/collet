// Writes THIRD_PARTY_NOTICES.md from the licence files of the packages that ship in the site.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const shipped = Object.keys(pkg.dependencies).filter((d) => d !== "astro"); // Astro builds the site; none of it ships
let out = "# Third-party notices\n\nCollet's own code is MIT licensed (see LICENSE). The site ships code and fonts from these packages, under their own licences.\n";
for (const name of shipped.sort()) {
  const dir = join("node_modules", name);
  const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  out += `\n## ${name} ${meta.version}\n\nLicence: ${meta.license ?? "see below"}. ${meta.homepage ?? meta.repository?.url ?? ""}\n`;
  if (file) out += "\n```\n" + readFileSync(join(dir, file), "utf8").trim() + "\n```\n";
  else out += "\nNo licence file in the package; the licence named above applies.\n";
  const extra = readdirSync(dir).find((f) => /^third-party-notices/i.test(f));
  if (extra) out += `\nThe package bundles further code; its notices follow.\n\n<details><summary>${name} third-party notices</summary>\n\n${readFileSync(join(dir, extra), "utf8").trim()}\n\n</details>\n`;
}
writeFileSync("THIRD_PARTY_NOTICES.md", out);
console.log(`notices: ${shipped.length} packages`);
