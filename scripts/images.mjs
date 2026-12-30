// Builds public/img from the cafe's own photos: torn-paper cutouts, graded photos and the paper texture.
// Run: node scripts/images.mjs
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const SRC = "shared/brand/instagram/";
const OUT = "public/img/";
mkdirSync(OUT, { recursive: true });

// Polygons are in the units of `grid` (the width they were measured at). `edge` is the white paper border.
const CUTS = {
  "cut-orange-espresso": {
    file: "C7iseAOphvx",
    grid: 600,
    edge: 11,
    points: [
      [195, 300],
      [235, 278],
      [300, 274],
      [345, 300],
      [415, 308],
      [417, 345],
      [399, 372],
      [380, 520],
      [382, 612],
      [225, 612],
      [218, 500],
      [210, 370],
      [194, 345],
    ],
  },
  "cut-common-latte": {
    file: "C7RDrgrp1Yh",
    grid: 600,
    edge: 9,
    points: [
      [150, 318],
      [283, 302],
      [285, 280],
      [440, 275],
      [444, 312],
      [425, 360],
      [416, 502],
      [310, 508],
      [295, 526],
      [180, 526],
      [172, 400],
      [150, 360],
    ],
  },
  "cut-four-cups": {
    file: "C709zHmpjrQ",
    grid: 600,
    edge: 11,
    points: [
      [25, 365],
      [60, 345],
      [140, 345],
      [140, 308],
      [330, 305],
      [345, 340],
      [378, 330],
      [378, 285],
      [560, 285],
      [568, 340],
      [543, 380],
      [528, 578],
      [480, 580],
      [480, 646],
      [345, 652],
      [330, 617],
      [218, 617],
      [208, 690],
      [75, 692],
      [55, 450],
      [28, 415],
    ],
  },
  "cut-matcha": {
    file: "C8BQVsLJ3TV",
    grid: 1080,
    edge: 9,
    points: [
      [156, 918],
      [230, 884],
      [302, 914],
      [298, 1040],
      [276, 1079],
      [168, 1079],
      [152, 1000],
    ],
  },
  "cut-sposa": {
    file: "C8BQVsLJ3TV",
    grid: 1080,
    edge: 7,
    points: [
      [404, 884],
      [470, 860],
      [500, 878],
      [545, 874],
      [600, 893],
      [560, 930],
      [549, 962],
      [556, 1077],
      [404, 1077],
      [402, 1040],
      [428, 1000],
      [414, 962],
      [430, 926],
      [402, 908],
    ],
  },
  "cut-cinnamon": {
    file: "C9Jp9hdx34j",
    grid: 1080,
    edge: 0,
    points: [
      [288, 478],
      [540, 454],
      [832, 490],
      [778, 750],
      [742, 1146],
      [545, 1148],
      [538, 1192],
      [330, 1216],
      [318, 1184],
      [208, 1118],
      [208, 988],
      [290, 958],
      [360, 968],
      [340, 700],
    ],
  },
  "cut-tuna": {
    file: "C8mKQSJpw1V",
    grid: 600,
    edge: 7,
    points: [
      [65, 229],
      [85, 175],
      [193, 163],
      [284, 189],
      [280, 243],
      [265, 319],
      [377, 319],
      [386, 343],
      [513, 374],
      [517, 448],
      [499, 477],
      [494, 554],
      [487, 705],
      [347, 688],
      [109, 639],
      [105, 594],
      [125, 567],
      [173, 452],
      [143, 436],
      [123, 382],
      [88, 353],
    ],
  },
  "word-common": {
    file: "C8BQVsLJ3TV",
    grid: 1080,
    edge: 0,
    points: [
      [133, 66],
      [706, 29],
      [706, 148],
      [205, 177],
      [133, 172],
    ],
  },
  "word-grounds": {
    file: "C8BQVsLJ3TV",
    grid: 1080,
    edge: 0,
    points: [
      [361, 213],
      [936, 194],
      [931, 307],
      [470, 322],
      [359, 316],
    ],
  },
};

for (const [name, cut] of Object.entries(CUTS)) {
  const src = sharp(`${SRC}${cut.file}.jpg`);
  const { width, height } = await src.metadata();
  const k = width / cut.grid;
  const points = cut.points
    .map(([x, y]) => `${(x * k).toFixed(1)},${(y * k).toFixed(1)}`)
    .join(" ");
  const border = cut.edge * k;
  const svg = (inner) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inner}</svg>`,
    );
  const photo = await src
    .composite([{ input: svg(`<polygon points="${points}" fill="#fff"/>`), blend: "dest-in" }])
    .ensureAlpha()
    .png()
    .toBuffer();
  const paper = svg(
    `<polygon points="${points}" fill="#f4f3ee" stroke="#f4f3ee" stroke-width="${border * 2}" stroke-linejoin="bevel"/>`,
  );
  const flat = await sharp({
    create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([...(border ? [{ input: paper }] : []), { input: photo }])
    .png()
    .toBuffer();
  const info = await sharp(flat)
    .trim()
    .resize({ width: 620, withoutEnlargement: true })
    .webp({ quality: 78, alphaQuality: 80 })
    .toFile(`${OUT}${name}.webp`);
  console.log(name, info.width, info.height, info.size);
}

// One grade for every full photo: a little less colour, lifted contrast, neutral white.
const PHOTOS = {
  whisk: ["C6OTySFJwWM", 720, { left: 0, top: 400, width: 720, height: 880 }],
  orange: ["C7iseAOphvx", 1080],
  window: ["C7RDrgrp1Yh", 1080],
  sign: ["C-FVGwASZrs", 1080],
  crew: ["C2Y-u6CrtCT", 1080],
  night: ["C3HuV44rIuO", 1080],
  counter: ["C2ADL9MJ4Ed", 1080],
  shirts: ["C5FKNyDtyO6", 1080],
};
for (const [name, [file, full, crop]] of Object.entries(PHOTOS)) {
  for (const w of [560, full]) {
    const source = sharp(`${SRC}${file}.jpg`);
    if (crop) source.extract(crop);
    const graded = source
      .resize({ width: w, withoutEnlargement: true })
      .modulate({ saturation: 0.88 })
      .linear(1.05, -5);
    const a = await graded.clone().avif({ quality: 50 }).toFile(`${OUT}${name}-${w}.avif`);
    const b = await graded.clone().webp({ quality: 72 }).toFile(`${OUT}${name}-${w}.webp`);
    console.log(name, w, a.height, "avif", a.size, "webp", b.size);
  }
}
const tex = await sharp(`${SRC}C8g4cEspveR.jpg`)
  .extract({ left: 60, top: 330, width: 700, height: 560 })
  .resize(420, 336)
  .greyscale()
  .webp({ quality: 45 })
  .toFile(`${OUT}paper.webp`);
console.log("paper", tex.size);
