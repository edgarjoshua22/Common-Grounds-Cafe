/** Pictures of something that moves, and every moment between two of them.
 * Each spot is looked up in the picture before and the one after, where it was then, and the two are
 * mixed. Where it was comes from a sheet made with the pictures: how far away it is, for something
 * that only turns (depth), or how far it moves until the next picture and the one before (flow). */
export type Reel = {
  count: number;
  /** Whether the last is next to the first. */
  round: boolean;
  /** Of one picture, or of what it is made smaller to. */
  size: [number, number];
  src: (k: number) => string;
  /** Every so many stay unpacked while it is in use; the rest only near the moment shown. */
  hold: number;
  /** Uses the pictures another reel has fetched. */
  from?: string;
  motion: { src: string; across: number; down: number; tile: number[] } & (
    | { kind: "depth" }
    /** reach: the longest way on the sheet, as a share of the picture's width and height. */
    | { kind: "flow"; reach: number[] }
  );
};

const VERTEX = `#version 300 es
in vec2 p; out vec2 at;
void main() { at = vec2(p.x, -p.y) * 0.5 + 0.5; gl_Position = vec4(p, 0, 1); }`;
const START = `#version 300 es
precision highp float;
uniform sampler2D one, two, sheet;
uniform vec2 size, tiles, tile;
uniform float t, spot, count;
uniform vec2 which;
in vec2 at; out vec4 colour;
float read(float n, vec2 s) {
  vec2 edge = 0.6 / tile;
  return texture(sheet, (vec2(mod(n, tiles.x), floor(n / tiles.x)) + clamp(s, edge, 1.0 - edge)) / tiles).r;
}`;
// The camera and the depth range are those of scripts/film/solo.py.
const DEPTH = `
const vec3 EYE = vec3(0, -86.6, 54.4);
const vec3 AHEAD = vec3(0, 0.864296, -0.502985), UP = vec3(0, 0.502985, 0.864296);
vec3 moved(float k) {
  vec2 lens = vec2(18.0 / 182.0 * size.x / size.y, 18.0 / 182.0), s = at;
  float by = (spot - k) / count * 6.2831853, c = cos(by), n = sin(by), off = 0.0;
  for (int i = 0; i < 4; i++) {
    float far = 88.0 + 24.0 * read(mod(k, count), s);
    if (far < 89.5) return vec3(at, 1);
    vec2 seen = vec2(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0) * lens * far;
    vec3 p = EYE + vec3(seen.x, 0, 0) + UP * seen.y + AHEAD * far;
    vec3 q = vec3(p.x * c - p.y * n, p.x * n + p.y * c, p.z) - EYE;
    vec2 now = vec2(q.x, dot(q, UP)) / dot(q, AHEAD) / lens;
    vec2 miss = at - vec2(now.x + 1.0, 1.0 - now.y) * 0.5;
    off = length(miss * size);
    s += miss;
  }
  return vec3(s, clamp(1.5 - off / 2.0, 0.0, 1.0));
}`;
// Four tiles for each gap between two pictures: across and down to the next, across and down back.
const FLOW = `
uniform vec2 reach;
vec2 way(float gap, float back, vec2 s) {
  float n = mod(gap, count) * 4.0 + back * 2.0;
  vec2 v = vec2(read(n, s), read(n + 1.0, s)) * 255.0 - 128.0;
  // One step either way is still nothing: the packing is not exact.
  return sign(v) * max(abs(v) - 1.0, 0.0) / 125.0 * reach;
}
vec3 moved(float k) {
  float gap = floor(spot), part = spot - gap, off = 0.0;
  bool after = k > spot;
  if (part == 0.0 && after) gap -= 1.0, part = 1.0;
  float share = after ? 1.0 - part : part;
  vec2 s = at;
  for (int i = 0; i < 4; i++) {
    vec2 miss = at - (s + way(gap, after ? 1.0 : 0.0, s) * share);
    off = length(miss * size);
    s += miss;
  }
  // The nearest picture may still be on its way: on to one further off, gap by gap.
  if (after) for (float g = gap + 1.0; g < k; g++) s += way(g, 0.0, s);
  else for (float g = gap - 1.0; g >= k; g--) s += way(g, 1.0, s);
  return vec3(s, clamp(1.5 - off / 2.0, 0.0, 1.0));
}`;
const END = `
void main() {
  vec3 a = moved(which.x), b = moved(which.y);
  vec4 a0 = texture(one, at), b0 = texture(two, at), a1 = texture(one, a.xy), b1 = texture(two, b.xy);
  // A spot that slid off the edge, or onto it, was hidden then: ask the other picture.
  float least = min(a0.a, b0.a), most = max(a0.a, b0.a);
  a.z *= clamp(1.0 - max(least - a1.a, a1.a - most) * 10.0, 0.0, 1.0);
  b.z *= clamp(1.0 - max(least - b1.a, b1.a - most) * 10.0, 0.0, 1.0);
  float wa = (1.0 - t) * (a.z + 0.001), wb = t * (b.z + 0.001);
  colour = mix(mix(a0, b0, t), mix(a1, b1, wb / (wa + wb)), max(a.z, b.z));
}`;

type Program = { p: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
type Kept = Reel & {
  name: string;
  packed: Map<number, Blob>;
  open: Map<number, WebGLTexture | ImageBitmap>;
  tried: Map<number, number>;
  fetching: Set<number>;
  opening: Set<number>;
};
/** The sheet is kept with the pictures, under a number none of them has. */
export const SHEET = -1;
/** 0, 16, 32 ... then the ones between those, and so on: early on it moves, later it gets sharper. */
export const inOrder = (count: number, down = 1) => {
  const order = [SHEET];
  for (let gap = 16; gap >= down; gap /= 2) for (let k = 0; k < count; k += gap) order.push(k);
  return [...new Set(order)];
};
const TRIES = 3;
/** Pictures a second that can be unpacked while something moves. */
const PACE = 40;

export class Between {
  private canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext | null;
  private programs?: Record<"depth" | "flow", Program>;
  private plan: () => Iterable<[name: string, ks: number[]]>;
  private wake: () => void;
  private reels = new Map<string, Kept>();
  private loading = 0;
  private opening = 0;
  /** Unpacked pictures waiting for their turn to go to the graphics chip. */
  private waiting: { reel: Kept; k: number; img: ImageBitmap }[] = [];

  /** "force-cache" takes the stored pictures without asking the server if they changed. */
  cache: RequestCache = "default";

  /** plan: what to fetch, the most important first. */
  constructor(
    width: number,
    height: number,
    plan: () => Iterable<[name: string, ks: number[]]>,
    wake: () => void,
  ) {
    this.plan = plan;
    this.wake = wake;
    [this.canvas.width, this.canvas.height] = [width, height];
    this.gl = this.canvas.getContext("webgl2", { antialias: false });
    if (this.gl) this.begin();
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => {
      for (const reel of this.reels.values()) reel.open.clear();
      this.begin();
      this.wake();
    });
  }
  private begin() {
    const gl = this.gl!;
    const program = (fragment: string): Program => {
      const p = gl.createProgram();
      for (const [kind, text] of [
        [gl.VERTEX_SHADER, VERTEX],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, text);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, "p");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error(gl.getProgramInfoLog(p) ?? "shader");
      const places = new Map<string, WebGLUniformLocation | null>();
      return {
        p,
        at(name) {
          if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
          return places.get(name)!;
        },
      };
    };
    try {
      this.programs = { depth: program(START + DEPTH + END), flow: program(START + FLOW + END) };
    } catch {
      // Without it the nearest picture is shown.
      this.gl = null;
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  private texture(img: ImageBitmap) {
    const gl = this.gl!;
    const t = gl.createTexture();
    // The first three hold what is being drawn.
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    img.close();
    return t;
  }

  add(name: string, reel: Reel) {
    if (this.reels.has(name)) return;
    this.reels.set(name, {
      ...reel,
      name,
      packed: reel.from ? this.reels.get(reel.from)!.packed : new Map(),
      open: new Map(),
      tried: new Map(),
      fetching: new Set(),
      opening: new Set(),
    });
  }
  /** Forgets every reel, for a screen that needs other pictures. */
  clear(width: number, height: number) {
    this.only([]);
    this.reels.clear();
    [this.canvas.width, this.canvas.height] = [width, height];
  }
  /** How many of these are downloaded, or lost for good. */
  arrived(name: string, ks: number[]) {
    const reel = this.reels.get(name);
    if (!reel) return 0;
    return ks.filter(
      (k) => reel.packed.has(k) || (!reel.fetching.has(k) && (reel.tried.get(k) ?? 0) >= TRIES),
    ).length;
  }

  fetchMore() {
    while (this.loading < 6) {
      const job = this.next();
      if (!job) return;
      const { reel, k } = job;
      this.loading++;
      reel.fetching.add(k);
      reel.tried.set(k, (reel.tried.get(k) ?? 0) + 1);
      fetch(k === SHEET ? reel.motion.src : reel.src(k), { cache: this.cache })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          reel.packed.set(k, await res.blob());
        })
        // A dropped one is asked for again; without it the pictures beside it do the work.
        .catch(() => {})
        .finally(() => {
          this.loading--;
          reel.fetching.delete(k);
          this.fetchMore();
          this.wake();
        });
    }
  }
  private next() {
    for (const [name, ks] of this.plan()) {
      const reel = this.reels.get(name);
      if (!reel) continue;
      for (const k of ks)
        if (!reel.packed.has(k) && !reel.fetching.has(k) && (reel.tried.get(k) ?? 0) < TRIES)
          return { reel, k };
    }
  }

  /** Hands what was unpacked to the graphics chip, little enough not to hold up a frame. */
  settle(most = 2) {
    for (const { reel, k, img } of this.waiting.splice(0, most)) {
      reel.opening.delete(k);
      reel.open.set(k, this.gl ? this.texture(img) : img);
    }
    if (this.waiting.length) this.wake();
  }
  /** Unpacks what this moment needs, off the main thread. speed: in pictures a second. */
  prepare(name: string, spot: number, speed: number) {
    const reel = this.reels.get(name);
    if (!reel) return;
    const { count, round, hold } = reel;
    const inside = (k: number) => (round ? ((k % count) + count) % count : k);
    const held = [SHEET];
    for (let k = 0; k < count; k += hold) held.push(k);
    if (!round) held.push(count - 1);
    // Too fast to see each one, and too fast to unpack them: then every second, fourth ...
    let gap = 1;
    while (gap < hold && Math.abs(speed) / gap > PACE) gap *= 2;
    const near: number[] = [];
    const first = Math.floor(spot / gap) * gap;
    for (let i = -1; i < 7; i++) {
      const k = inside(speed < 0 ? first + gap - i * gap : first + i * gap);
      if (k >= 0 && k < count) near.push(k);
    }
    // What is on the screen now first, then what holds it together, then what comes.
    for (const k of new Set([SHEET, ...near.slice(1, 3), ...held, ...near])) {
      if (this.opening >= 4) break;
      const blob = reel.packed.get(k);
      if (!blob || reel.open.has(k) || reel.opening.has(k)) continue;
      reel.opening.add(k);
      this.opening++;
      const [resizeWidth, resizeHeight] = reel.size;
      createImageBitmap(blob, {
        premultiplyAlpha: "premultiply",
        colorSpaceConversion: "none",
        ...(reel.from && k !== SHEET && { resizeWidth, resizeHeight, resizeQuality: "medium" }),
      })
        .then((img) => {
          // It may have been let go meanwhile.
          if (reel.opening.has(k)) this.waiting.push({ reel, k, img });
          else img.close();
        })
        .catch(() => {
          reel.opening.delete(k);
          reel.packed.delete(k);
        })
        .finally(() => {
          this.opening--;
          this.wake();
        });
    }
    let spare = reel.open.size - held.length - 10;
    for (const k of [...reel.open.keys()]) {
      if (spare <= 0) break;
      if (held.includes(k) || near.includes(k)) continue;
      this.close(reel, k);
      spare--;
    }
  }
  private close(reel: Kept, k: number) {
    const was = reel.open.get(k)!;
    if (was instanceof ImageBitmap) was.close();
    else this.gl!.deleteTexture(was);
    reel.open.delete(k);
  }
  /** Frees everything unpacked but these; what was downloaded stays. */
  only(names: string[]) {
    for (const reel of this.reels.values()) {
      if (names.includes(reel.name)) continue;
      for (const k of [...reel.open.keys()]) this.close(reel, k);
      reel.opening.clear();
    }
    this.waiting = this.waiting.filter(({ reel, img }) => {
      const stays = names.includes(reel.name);
      if (!stays) img.close();
      return stays;
    });
  }
  /** These are unpacked, or lost for good. */
  ready(name: string, ks: number[]) {
    const reel = this.reels.get(name);
    if (!reel?.open.size) return false;
    return ks.every(
      (k) =>
        reel.open.has(k) ||
        (!reel.packed.has(k) && !reel.fetching.has(k) && (reel.tried.get(k) ?? 0) >= TRIES),
    );
  }
  /** The canvas everything is drawn on, for taking several at once. */
  get surface() {
    return this.gl && !this.gl.isContextLost() ? this.canvas : undefined;
  }
  has(name: string) {
    return Boolean(this.reels.get(name)?.open.size);
  }

  /** Draws this moment into a corner of the canvas and gives back the canvas and the part of it to
   * use. To be used at once: the next one takes its place. */
  picture(name: string, spot: number, x = 0, y = 0, size?: number) {
    const reel = this.reels.get(name);
    if (!reel) return;
    const { count, round, open, motion } = reel;
    const at = round ? ((spot % count) + count) % count : Math.min(count - 1, Math.max(0, spot));
    // A hair off a whole picture is that picture.
    const now = Math.abs(at - Math.round(at)) < 0.004 ? Math.round(at) : at;
    const find = (from: number, by: number) => {
      for (let i = 0, k = from; i < count; i++, k += by) {
        const got = open.get(round ? ((k % count) + count) % count : k);
        if (got) return { k, got };
      }
    };
    const low = find(Math.floor(now), -1);
    const high = find(Math.ceil(now), 1);
    const [a, b] = [low ?? high, high ?? low];
    if (!a || !b) return;
    const t = a.k === b.k ? 0 : (now - a.k) / (b.k - a.k);
    if (a.got instanceof ImageBitmap) {
      const img = (t < 0.5 ? a : b).got as ImageBitmap;
      return { img, x: 0, y: 0, w: img.width, h: img.height };
    }
    const gl = this.gl!;
    if (gl.isContextLost()) return;
    const [w, h] = [
      size ?? reel.size[0],
      size ? (size * reel.size[1]) / reel.size[0] : reel.size[1],
    ];
    const { p, at: place } = this.programs![motion.kind];
    // biome-ignore lint/correctness/useHookAtTopLevel: a WebGL call, not a React hook
    gl.useProgram(p);
    gl.viewport(x, this.canvas.height - y - h, w, h);
    const sheet = (open.get(SHEET) ?? null) as WebGLTexture | null;
    for (const [i, tex] of [a.got, b.got as WebGLTexture, sheet].entries()) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(place(["one", "two", "sheet"][i]), i);
    }
    // Without the sheet the two are only mixed.
    const spots = sheet ? [a.k, b.k, now] : [now, now, now];
    gl.uniform2f(place("which"), spots[0], spots[1]);
    gl.uniform1f(place("spot"), spots[2]);
    gl.uniform1f(place("count"), count);
    gl.uniform1f(place("t"), t);
    gl.uniform2f(place("size"), reel.size[0], reel.size[1]);
    gl.uniform2f(place("tiles"), motion.across, motion.down);
    gl.uniform2f(place("tile"), motion.tile[0], motion.tile[1]);
    if (motion.kind === "flow") gl.uniform2f(place("reach"), motion.reach[0], motion.reach[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return { img: this.canvas as CanvasImageSource, x, y, w, h };
  }
}
