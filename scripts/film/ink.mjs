// Cuts the cafe's hand lettering out of its own poster: the ink is the only green in the picture. node scripts/film/ink.mjs
import { join } from "node:path";
import sharp from "sharp";

const poster = "shared/brand/instagram/C8BQVsLJ3TV.jpg";
const words = {
  "ink-common": { left: 134, top: 22, width: 576, height: 166 },
  "ink-grounds": { left: 352, top: 188, width: 592, height: 138 },
};
for (const [name, area] of Object.entries(words)) {
  const size = { width: area.width * 3, height: area.height * 3 };
  const { data } = await sharp(poster)
    .extract(area)
    .resize({ ...size, kernel: "cubic" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ink = Buffer.alloc(size.width * size.height);
  for (let i = 0; i < ink.length; i++)
    ink[i] = Math.min(255, Math.max(0, (data[i * 3 + 1] - data[i * 3] - 14) * 7));
  // A soft copy cut at a low level is a slightly fatter marker, like the one used on the cups.
  const raw = { ...size, channels: 1 };
  const fat = await sharp(ink, { raw })
    .blur(5)
    .linear(6, -300)
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  await sharp({ create: { ...size, channels: 3, background: "#fff" } })
    .joinChannel(fat, { raw })
    .png()
    .toFile(join("scripts/film", `${name}.png`));
}
