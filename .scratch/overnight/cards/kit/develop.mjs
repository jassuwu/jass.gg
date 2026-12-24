/* Turn a shot into the shipped card, plus the contact sheet it is judged on.

     node .scratch/overnight/cards/kit/develop.mjs <shot.png> <out.jpg>

   Writes <out.jpg> at exactly 1200x630, and next to the shot a
   `<name>-sheet.png` holding the card the way chat windows show it: 550px
   (Discord), 300px (a phone), the centre square (WhatsApp, and iMessage when
   it is short of room) at 160px, and X's rounded crop with its title pill over
   the bottom-left corner. A card that only works at full size does not work. */
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.resolve("package.json"));
const sharp = require("sharp");
const [src, out, q = "86"] = process.argv.slice(2);

const card = await sharp(src).resize(1200, 630, { kernel: "lanczos3" }).png().toBuffer();
const info = await sharp(card)
  .jpeg({ quality: Number(q), mozjpeg: true, chromaSubsampling: "4:4:4" })
  .toFile(out);

const at = (w) => sharp(card).resize(w).png().toBuffer();
const rounded = (w, h, r) =>
  Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}"/></svg>`);
const x = await sharp(await at(506))
  .composite([
    { input: rounded(506, 266, 16), blend: "dest-in" },
    {
      input: Buffer.from(
        `<svg width="506" height="266"><rect x="12" y="234" width="250" height="20" rx="4" fill="#000" opacity=".77"/><text x="18" y="248" font-family="Helvetica" font-size="12" fill="#fff">i build a lot of toys, and occasionally</text></svg>`,
      ),
    },
  ])
  .png()
  .toBuffer();
const square = await sharp(card).extract({ left: 285, top: 0, width: 630, height: 630 }).resize(160).png().toBuffer();

const sheet = path.join(path.dirname(src), `${path.basename(src, ".png")}-sheet.png`);
await sharp({ create: { width: 1150, height: 660, channels: 3, background: "#313338" } })
  .composite([
    { input: await at(550), left: 20, top: 20 },
    { input: x, left: 600, top: 20 },
    { input: await at(300), left: 20, top: 340 },
    { input: square, left: 350, top: 340 },
    { input: { create: { width: 560, height: 330, channels: 3, background: "#ffffff" } }, left: 570, top: 330 },
    { input: await at(300), left: 590, top: 350 },
    { input: square, left: 920, top: 350 },
  ])
  .png()
  .toFile(sheet);
console.log(`${out} ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)}KB, sheet ${sheet}`);
