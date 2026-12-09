/* Build the three CrazyGames cover images from existing Steam key art.
   Landscape: the 1920x1080 endcard as-is (no Steam-specific text on it).
   Portrait:  library-capsule (600x900) center-cropped to 9:16, Chinese footer removed.
   Square:    a 1080x1080 crop of the endcard that keeps the title and the fly face. */
import sharp from "sharp";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assets = path.join(root, "steam/assets");
const out = path.join(root, "crazygames/covers");
await mkdir(out, { recursive: true });

await copyFile(path.join(assets, "endcard-1920x1080.png"), path.join(out, "landscape.png"));

// Portrait 9:16: the full capsule art minus the UNIT 01 footer, over a blurred,
// zoomed copy of the same art so the backdrop is guaranteed to match.
const art = await sharp(path.join(assets, "library-capsule.png"))
  .extract({ left: 0, top: 0, width: 600, height: 780 })
  .resize(1080, 1404, { kernel: "lanczos3", fit: "fill" })
  .sharpen({ sigma: 0.6 })
  .png()
  .toBuffer();
const bottom = await sharp(art).extract({ left: 0, top: 1146, width: 1080, height: 258 }).flip().toBuffer();
// Top band: mirror of the art's top, blurred and faded into a flat color that
// matches the art's own top edge, so the flipped title is not readable.
const topStats = await sharp(art).extract({ left: 0, top: 0, width: 1080, height: 2 }).stats();
const tc = topStats.dominant;
const topMirror = await sharp(art).extract({ left: 0, top: 0, width: 1080, height: 258 }).flip().blur(30).toBuffer();
const fade = Buffer.from(
  `<svg width="1080" height="258" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="rgb(${tc.r},${tc.g},${tc.b})" stop-opacity="1"/>
      <stop offset="0.55" stop-color="rgb(${tc.r},${tc.g},${tc.b})" stop-opacity="0.75"/>
      <stop offset="1" stop-color="rgb(${tc.r},${tc.g},${tc.b})" stop-opacity="0"/>
    </linearGradient></defs>
    <rect width="1080" height="258" fill="url(#f)"/>
  </svg>`,
);
const top = await sharp(topMirror).composite([{ input: fade, top: 0, left: 0 }]).toBuffer();
await sharp({ create: { width: 1080, height: 1920, channels: 3, background: "#0b2126" } })
  .composite([{ input: top, top: 0, left: 0 }, { input: bottom, top: 1662, left: 0 }, { input: art, top: 258, left: 0 }])
  .png()
  .toFile(path.join(out, "portrait.png"));

// Square: the capsule face + title, cropped 1:1 instead of the endcard slice.
await sharp(path.join(assets, "library-capsule.png"))
  .extract({ left: 0, top: 70, width: 600, height: 600 })
  .resize(1080, 1080, { kernel: "lanczos3", fit: "fill" })
  .sharpen({ sigma: 0.6 })
  .png()
  .toFile(path.join(out, "square.png"));

for (const name of ["landscape", "portrait", "square"]) {
  const meta = await sharp(path.join(out, `${name}.png`)).metadata();
  console.log(`${name}.png ${meta.width}x${meta.height}`);
}
