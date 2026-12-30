/** One finger or the mouse turning something sideways. The page still scrolls up and down. */
type Turned = {
  held: boolean;
  grab(): void;
  drag(by: number, seconds: number): void;
  release(quiet: number): void;
};

/** Less than this many pixels is a tap, however shaky the finger. */
export const TAP = 6;

/** reach: how many pixels turn it by one radian. tap: a press that did not move. */
export function byHand(
  grip: HTMLElement,
  thing: Turned,
  reach: () => number,
  wake: () => void,
  tap?: () => void,
) {
  let [x, at, far] = [0, 0, 0];
  grip.addEventListener("pointerdown", (e) => {
    if (thing.held || (e.pointerType === "mouse" && e.button)) return;
    grip.setPointerCapture(e.pointerId);
    [x, at, far] = [e.clientX, e.timeStamp, 0];
    thing.grab();
    wake();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!thing.held) return;
    far += Math.abs(e.clientX - x);
    thing.drag((e.clientX - x) / reach(), (e.timeStamp - at) / 1000);
    [x, at] = [e.clientX, e.timeStamp];
  });
  for (const kind of ["pointerup", "pointercancel"] as const)
    grip.addEventListener(kind, (e) => {
      if (!thing.held) return;
      thing.release((e.timeStamp - at) / 1000);
      wake();
      if (kind === "pointerup" && far < TAP) tap?.();
    });
}

/** Loads a picture, with one more try: a dropped one on a poor connection should not leave a gap. */
export async function picture(src: string) {
  for (const end of ["", "?again"]) {
    const img = new Image();
    img.src = src + end;
    try {
      await img.decode();
      return img;
    } catch {
      // Tried again, then left out.
    }
  }
}

/** Loads a set, every eighth picture first, so it can turn early and only gets smoother. */
export async function pictures(
  count: number,
  src: (k: number) => string,
  got: (k: number, img: HTMLImageElement) => void,
  gaps = [8, 4, 2, 1],
  wanted = () => true,
) {
  const order = gaps.flatMap((gap) =>
    [...Array(Math.ceil(count / gap)).keys()].map((i) => i * gap),
  );
  const todo = [...new Set(order)];
  const one = async () => {
    for (let k = todo.shift(); k !== undefined && wanted(); k = todo.shift()) {
      const img = await picture(src(k));
      if (img) got(k, img);
    }
  };
  await Promise.all(Array.from({ length: 6 }, one));
}

/** The nearest picture that has arrived. round: whether the last is next to the first. */
export function nearest<T>(set: T[], want: number, count: number, round: boolean) {
  for (let d = 0; d < count; d++)
    for (const n of [want + d, want - d]) {
      const k = round ? ((n % count) + count) % count : n;
      if (set[k]) return k;
    }
}

export function whenNear(box: Element, go: () => void, margin = "30%") {
  new IntersectionObserver(
    ([e], io) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      go();
    },
    { rootMargin: margin },
  ).observe(box);
}
