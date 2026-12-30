/** Live latte art. Units are cup radii, +y is away from you. The same flow as scripts/film/tulip.py. */
export type Point = readonly [x: number, y: number];
export type Drop = { at: Point; area: number; milk: boolean; push: Point; reach: number };

/** The 3x3 that takes picture points (0 to 1) to the coffee's surface, from four known spots. */
export function surfaceFrom(picture: Point[], surface: Point[]) {
  const rows = picture.flatMap(([x, y], i) => {
    const [u, v] = surface[i];
    return [
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v],
    ];
  });
  for (let c = 0; c < 8; c++) {
    let best = c;
    for (let r = c; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r;
    [rows[c], rows[best]] = [rows[best], rows[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = rows[r][c] / rows[c][c];
      for (let k = c; k < 9; k++) rows[r][k] -= f * rows[c][k];
    }
  }
  return [...rows.map((r, i) => r[8] / r[i]), 1];
}
export function through(m: number[], [x, y]: Point): Point {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

/** The milk moves on its own clock, so a slow phone and a fast screen pour the same picture. */
export const STEP = 1 / 120;
const between = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Turns the hand into milk. Held still or rocked, the jug pours a blob that pushes itself forward and
 * folds the last one around it. Drawn quickly, the milk thins to a line that cuts.
 */
export class Pourer {
  poured = 0;
  private pours = 0;
  private since = 0;
  private last?: Point;
  private way = 0;
  private turned = 1;
  /** Blobs stop here; a little is kept back for the line that finishes it. */
  static FULL = 0.8;
  static BRIM = 0.88;

  lift() {
    if (this.last) this.pours++;
    this.last = undefined;
    this.since = 0;
  }
  step(at: Point): Drop | undefined {
    const [dx, dy] = this.last ? [at[0] - this.last[0], at[1] - this.last[1]] : [0, 0];
    this.last = at;
    this.since += STEP;
    this.turned += STEP;
    const way = Math.abs(dx) / STEP > 0.15 ? Math.sign(dx) : 0;
    // Each rock of the hand folds a thin line of crema in.
    if (way && way !== this.way && this.since > 0.15) this.turned = 0;
    if (way) this.way = way;
    // Rocking is sideways, so a pull shows in the other direction.
    const line = between((Math.hypot(dx * 0.35, dy) / STEP - 0.6) / 0.6);
    if (this.poured >= (line > 0.5 ? Pourer.BRIM : Pourer.FULL)) return;
    const area = STEP * (0.21 * (1 - line) + 0.02 * line);
    this.poured += area;
    const fresh = this.pours > 0 && this.since < 0.32;
    const held = 0.42 * STEP * (1 - line);
    const drawn = line * 0.6;
    return {
      at,
      area,
      milk: line > 0.3 || !(fresh || this.turned < 0.07),
      push: [dx * drawn, dy * drawn - held],
      reach: 0.055 * line + (0.24 + 0.16 * Math.min(1, this.since)) * (1 - line),
    };
  }
}

/** One press of the hand: where it was at each moment since it went down. */
export class Stroke {
  done = false;
  private path: [seconds: number, at: Point][] = [];
  constructor(at: Point) {
    this.path.push([0, at]);
  }
  add(seconds: number, at: Point) {
    this.path.push([Math.max(seconds, this.long), at]);
  }
  get long() {
    return this.path[this.path.length - 1][0];
  }
  at(seconds: number): Point {
    const i = this.path.findIndex(([t]) => t >= seconds);
    if (i < 0) return this.path[this.path.length - 1][1];
    if (i === 0) return this.path[0][1];
    const [[t0, p], [t1, q]] = [this.path[i - 1], this.path[i]];
    const k = (seconds - t0) / (t1 - t0);
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  }
}

/**
 * The jug. It takes a moment to arrive and tip, so it follows the hand's path from where that began,
 * a touch quicker until it has caught up. Nothing the hand did is lost.
 */
export class Jug {
  strokes: Stroke[] = [];
  rest: Point;
  lip: Point;
  lean = 0;
  stream = 0;
  pourer = new Pourer();
  private played = 0;

  constructor(rest: Point) {
    this.rest = rest;
    this.lip = rest;
  }
  get idle() {
    const [x, y] = this.lip;
    const home = Math.hypot(x - this.rest[0], y - this.rest[1]) < 0.002;
    return !this.strokes.length && this.stream === 0 && this.lean < 0.005 && home;
  }
  /** now: how long the open stroke has been held. */
  step(now = 0): Drop | undefined {
    const stroke = this.strokes[0];
    const open = this.stream === 1;
    if (stroke && open) {
      const end = stroke.done ? stroke.long : Math.max(stroke.long, now);
      this.played = Math.min(end, this.played + STEP * (end - this.played > 0.03 ? 1.35 : 1));
    }
    const goal = stroke ? stroke.at(this.played) : this.rest;
    const pull = 1 - Math.exp(-STEP / (open ? 0.018 : 0.09));
    const [x, y] = this.lip;
    this.lip = [x + (goal[0] - x) * pull, y + (goal[1] - y) * pull];
    const there = Math.hypot(this.lip[0] - goal[0], this.lip[1] - goal[1]) < 0.04;
    const tip = stroke ? (open || there ? 1 : 0.8) : 0;
    this.lean += (tip - this.lean) * (1 - Math.exp(-STEP / 0.06));
    const flows = stroke && (open || (there && this.lean > 0.75));
    this.stream = between(this.stream + (flows ? STEP : -STEP) / 0.08);
    if (!stroke || this.stream < 1) {
      if (!stroke && this.stream === 0) this.pourer.lift();
      return;
    }
    const drop = this.pourer.step(this.lip);
    if (stroke.done && this.played >= Math.max(stroke.long, 0) && there) {
      this.strokes.shift();
      this.played = 0;
      this.pourer.lift();
      // The stream has to stop before the next stroke starts somewhere else.
      this.stream = 0.99;
    }
    return drop;
  }
}

/** A tulip poured by itself: a rocked base, three petals behind it, then the line through them. */
export function tulipStrokes(): Stroke[] {
  const petals: [y: number, long: number, rocks: number][] = [
    [-0.12, 1.25, 4],
    [0.2, 0.85, 1],
    [0.44, 0.6, 0],
    [0.64, 0.4, 0],
  ];
  const strokes = petals.map(([y, long, rocks]) => {
    const s = new Stroke([0, y]);
    for (let t = STEP; t < long; t += STEP)
      s.add(t, [rocks ? 0.035 * Math.sin((2 * Math.PI * rocks * t) / long) : 0, y]);
    return s;
  });
  const line = new Stroke([0, 0.66]);
  line.add(0.78, [0, -0.88]);
  strokes.push(line);
  for (const s of strokes) s.done = true;
  return strokes;
}

const VERTEX = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const FLOW = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D was; uniform vec2 at,push; uniform float area,milk,reach;
vec2 speed(vec2 p){
  vec2 r=p-at, n=vec2(-push.y,push.x);
  float g=exp(-dot(r,r)/(2.*reach*reach)), w=1.-min(dot(p,p),1.), s=dot(n,r);
  vec2 d=-g*w*s*r/(reach*reach)-2.*g*s*p+g*w*n;
  return vec2(d.y,-d.x);
}
void main(){
  vec2 p=(uv*2.-1.)*1.02;
  p-=speed(p-speed(p)*.5);
  vec2 r=p-at; float q=dot(r,r);
  if(q<area){ o=vec4(milk); return; }
  p=at+r*sqrt(1.-area/q);
  float m=dot(p,p)>1.04?0.:texture(was,p/1.02*.5+.5).r;
  // Moving a picture blurs it a little each time, and foam keeps its edge.
  o=vec4(mix(m,smoothstep(.15,.85,m),.16));
}`;
const SHOW = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D was,crema,white,next; uniform float on; uniform mat3 seen; uniform vec3 shade; uniform vec2 round;
void main(){
  vec2 at=vec2(uv.x,1.-uv.y); vec3 h=seen*vec3(at,1.); vec2 p=h.xy/h.z;
  // The milk turns with the cup.
  vec2 c=vec2(p.x*round.x+p.y*round.y,p.y*round.x-p.x*round.y);
  vec2 q=c/1.02*.5+.5; float m=dot(p,p)<1.08?mix(texture(was,q).r,texture(next,q).r,on):0.;
  vec4 a=texture(crema,at), b=texture(white,at);
  o=mix(a,b,smoothstep(.0,1.,m));
  vec2 d=p-shade.xy; o.rgb*=1.-shade.z*.3*exp(-dot(d,d)/.16)*step(dot(p,p),1.3);
}`;

/** The coffee's surface on the graphics chip: one picture of where the milk is, moved by each drop. */
export class Surface {
  private gl: WebGL2RenderingContext;
  private flow: WebGLProgram;
  private show: WebGLProgram;
  private side: { t: WebGLTexture; f: WebGLFramebuffer }[];
  private plates: WebGLTexture[];
  private seen: number[];
  private n = 1024;

  constructor(canvas: HTMLCanvasElement, plates: HTMLImageElement[], seen: number[]) {
    const gl = canvas.getContext("webgl2", { alpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("no WebGL 2");
    this.gl = gl;
    this.seen = seen;
    const program = (fragment: string) => {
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
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(p) ?? "shader");
      return p;
    };
    this.flow = program(FLOW);
    this.show = program(SHOW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const texture = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.side = [0, 1].map(() => {
      const t = texture();
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, this.n, this.n);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f };
    });
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.plates = plates.map((img) => {
      const t = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      return t;
    });
    this.clear();
  }
  clear() {
    const { gl } = this;
    for (const { f } of this.side) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }
  private at(p: WebGLProgram, name: string) {
    return this.gl.getUniformLocation(p, name);
  }
  add(d: Drop) {
    const { gl, flow: p } = this;
    const [now, next] = this.side;
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.f);
    gl.viewport(0, 0, this.n, this.n);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, now.t);
    gl.uniform1i(this.at(p, "was"), 0);
    gl.uniform2f(this.at(p, "at"), ...d.at);
    gl.uniform2f(this.at(p, "push"), ...d.push);
    gl.uniform1f(this.at(p, "area"), d.area);
    gl.uniform1f(this.at(p, "milk"), Number(d.milk));
    gl.uniform1f(this.at(p, "reach"), d.reach);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.side = [next, now];
  }
  private kept: WebGLTexture[] = [];
  /** Puts the milk as it is now aside, smaller, to be shown again later. */
  keep() {
    const { gl } = this;
    const size = this.n / 2;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, size, size);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.side[0].f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.blitFramebuffer(0, 0, this.n, this.n, 0, 0, size, size, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.deleteFramebuffer(f);
    this.kept.push(t);
  }
  /** Shows the cup from another side. */
  face(img: HTMLImageElement) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.plates[0]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  }
  /** shade: where the jug's shadow falls on the coffee, and how dark it is. turned: the cup's angle. kept: which one put aside, if not the milk as it is; a part of one is on its way to the next. */
  draw(shade: [number, number, number], turned = 0, kept?: number) {
    const { gl, show: p } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.useProgram(p);
    const one = Math.floor(kept ?? 0);
    const milk = kept === undefined ? this.side[0].t : this.kept[one];
    const next = kept === undefined ? milk : (this.kept[one + 1] ?? milk);
    gl.uniform1f(this.at(p, "on"), (kept ?? 0) - one);
    for (const [i, t] of [milk, ...this.plates, next].entries()) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(this.at(p, ["was", "crema", "white", "next"][i]), i);
    }
    gl.uniformMatrix3fv(this.at(p, "seen"), true, this.seen);
    gl.uniform3f(this.at(p, "shade"), ...shade);
    gl.uniform2f(this.at(p, "round"), Math.cos(turned), Math.sin(turned));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
