// Fetch the CC0 wood scan from Poly Haven, checked against the published md5. node scripts/film/fetch.mjs [folder]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "D:/DevCache/blender/assets");
// The colour needs 8k: one tile is 183 cm wide and the cup is filmed from very near.
const want = { oak_veneer_01: { Diffuse: "8k", nor_gl: "4k", Rough: "2k" } };

async function grab(url) {
  const res = await fetch(url, { headers: { "user-agent": "asset-fetch/1.0" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}
const sum = (b) => createHash("md5").update(b).digest("hex");
for (const [id, maps] of Object.entries(want)) {
  const all = JSON.parse(await grab(`https://api.polyhaven.com/files/${id}`));
  await Promise.all(
    Object.entries(maps).map(async ([map, size]) => {
      const { url, md5 } = all[map][size].jpg;
      const path = resolve(root, id, `${map}-${size}.jpg`);
      if (new URL(url).hostname !== "dl.polyhaven.org") throw new Error(`bad host ${url}`);
      if (existsSync(path) && sum(readFileSync(path)) === md5) return;
      const body = await grab(url);
      if (sum(body) !== md5) throw new Error(`checksum ${path}`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, body);
    }),
  );
}
console.log("wood ready in", root);
