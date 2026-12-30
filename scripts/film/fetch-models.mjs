// Fetch the CC0 pastry scans from Poly Haven, checked against the published md5. node scripts/film/fetch-models.mjs [folder]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

const root = resolve(process.argv[2] ?? "D:/DevCache/blender/assets");
const want = { croissant: "4k", carrot_cake: "4k", strawberry_chocolate_cake: "4k" };

async function grab(url) {
  if (
    new URL(url).protocol !== "https:" ||
    !/(^|\.)polyhaven\.(org|com)$/.test(new URL(url).hostname)
  )
    throw new Error(`bad host ${url}`);
  const res = await fetch(url, { headers: { "user-agent": "asset-fetch/1.0" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}
const sum = (b) => createHash("md5").update(b).digest("hex");
await Promise.all(
  Object.entries(want).map(async ([id, size]) => {
    const all = JSON.parse(await grab(`https://api.polyhaven.com/files/${id}`));
    const { include, ...gltf } = all.gltf[size].gltf;
    const files = { [`${id}.gltf`]: gltf, ...include };
    await Promise.all(
      Object.entries(files).map(async ([name, { url, md5 }]) => {
        const path = resolve(root, id, name);
        if (!path.startsWith(resolve(root, id) + sep)) throw new Error(`bad path ${name}`);
        if (existsSync(path) && sum(readFileSync(path)) === md5) return;
        const body = await grab(url);
        if (sum(body) !== md5) throw new Error(`checksum ${path}`);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, body);
      }),
    );
    console.log(id, Object.keys(files).join(" "));
  }),
);
