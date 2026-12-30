// Turns the pictures from scripts/film/turns.py into what the site serves.
//   node scripts/pack-turns.mjs <pastry|branches|cup|bar-l|bar-p|story|story-l|story-p|table> <folder>
//   node scripts/pack-turns.mjs <solo|depth> <folder with one folder for each product>
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const [set, from] = process.argv.slice(2);
const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const [part, side] = set.split("-");
const to = here(`public/${part === "depth" ? "solo" : part}/`);
mkdirSync(to, { recursive: true });
const total = {};
const save = async (img, name, quality) => {
  const { size } = await img
    .webp({ quality, alphaQuality: 80, effort: 5 })
    .toFile(`${to}${name}.webp`);
  const kind = name.split("-").slice(0, -1).join("-");
  total[kind] = (total[kind] ?? 0) + size;
};
const three = (k) => String(k).padStart(3, "0");
const files = readdirSync(from).filter((f) => /^\w+-\d{3}\.png$/.test(f));
if (part === "solo")
  for (const name of readdirSync(from)) {
    const turns = readdirSync(`${from}/${name}`).filter((f) => /^turn-\d{3}\.png$/.test(f));
    for (let i = 0; i < turns.length; i += 6)
      await Promise.all(
        turns
          .slice(i, i + 6)
          .map((f) =>
            save(
              sharp(`${from}/${name}/${f}`),
              f.replace("turn", name.replace(".", "-")).slice(0, -4),
              68,
            ),
          ),
      );
  }
if (part === "depth") {
  // All angles of one product on one sheet, 12 across. The edge is drawn on outwards a little, so a
  // spot just beside the product moves along with it.
  const [w, h] = [180, 210];
  for (const name of readdirSync(from)) {
    const tiles = await Promise.all(
      [...Array(96).keys()].map(async (k) => {
        const px = await sharp(`${from}/${name}/depth-${three(k)}.png`)
          .ensureAlpha()
          .raw()
          .toBuffer();
        let d = new Uint8Array(w * h).map((_, i) => (px[i * 4 + 3] > 127 ? px[i * 4] : 0));
        for (let grow = 0; grow < 5; grow++) {
          const was = d;
          d = was.map((v, i) => {
            const x = i % w;
            if (v || !x || x === w - 1 || i < w || i >= w * (h - 1)) return v;
            const by = [was[i - 1], was[i + 1], was[i - w], was[i + w]].filter(Boolean);
            return by.length && by.reduce((a, b) => a + b) / by.length;
          });
        }
        return {
          input: Buffer.from(d),
          raw: { width: w, height: h, channels: 1 },
          left: (k % 12) * w,
          top: Math.floor(k / 12) * h,
        };
      }),
    );
    const sheet = sharp({
      create: { width: 12 * w, height: 8 * h, channels: 3, background: "#000" },
    });
    await save(sheet.composite(tiles), `${name.replace(".", "-")}-depth`, 90);
  }
}
for (let i = 0; i < files.length; i += 6)
  await Promise.all(
    files.slice(i, i + 6).map(async (f) => {
      const [, scene, n] = f.match(/^(\w+)-(\d{3})/);
      const img = sharp(`${from}/${f}`);
      if (part === "story") {
        await save(img.clone(), side ? `${side}-${scene}-${n}` : `${scene}-${n}`, 68);
        // Beans close to the eye are out of focus.
        if (scene === "spin" && n % 2 === 0)
          await save(
            sharp(await img.resize(300).blur(9).png().toBuffer()).resize(200),
            `haze-${three(n / 2)}`,
            66,
          );
        return;
      }
      if (part === "bar") {
        const k = Number(n);
        const name =
          scene === "shot" ? `${k % 2 ? "flow" : "still"}-${three(k >> 1)}` : `${scene}-${n}`;
        return save(img, `${side}-${name}`, scene === "shot" ? 74 : 62);
      }
      await save(img.clone(), `l-${n}`, 66);
      await save(img.clone().resize({ width: 720 }), `s-${n}`, 66);
    }),
  );
if (part === "bar") {
  const file = here("src/data/bar.json");
  let all = {};
  try {
    all = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  const steps = files.filter((f) => f.startsWith("shot")).length / 2;
  all[side] = { ...JSON.parse(readFileSync(`${from}/shot.json`, "utf8")), steps };
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}
for (const [k, v] of Object.entries(total)) console.log(set, k, Math.round(v / 1024), "KB");
