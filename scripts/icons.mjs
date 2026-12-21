// Renders the app icons from the mark. Run once when the mark changes: node scripts/icons.mjs
import sharp from "sharp";
const mark = (bg, pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${bg}"/><g transform="translate(${pad} ${pad}) scale(${(24 - 2 * pad) / 24})" fill="none" stroke="#63d3c8" stroke-width="2.2"><circle cx="12" cy="12" r="8.5" stroke-dasharray="11.35 2" stroke-dashoffset="5.7"/><circle cx="12" cy="12" r="3.2"/></g></svg>`;
for (const [file, size, pad] of [["icon-192.png", 192, 3], ["icon-512.png", 512, 3], ["icon-maskable-512.png", 512, 5], ["apple-touch-icon.png", 180, 3]]) {
  await sharp(Buffer.from(mark("#0e1114", pad))).resize(size, size).png().toFile(`public/${file}`);
}
