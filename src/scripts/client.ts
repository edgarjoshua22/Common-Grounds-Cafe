export const peso = (centavos: number) =>
  `₱${(centavos / 100).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;

export async function send<T>(url: string, body: unknown = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("No connection. Check your signal, then try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(new Error(data.message ?? "Something went wrong here. Try again."), {
      suggestions: data.suggestions as string[] | undefined,
    });
  return data as T;
}

/** Calendar date and minutes past midnight in Manila, wherever the visitor is. */
export function manilaNow() {
  const shifted = new Date(Date.now() + 8 * 3_600_000).toISOString();
  return {
    date: shifted.slice(0, 10),
    minutes: Number(shifted.slice(11, 13)) * 60 + Number(shifted.slice(14, 16)),
  };
}
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const dayName = (date: string) =>
  new Intl.DateTimeFormat("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
export const clock = (time: string) => {
  const h = Number(time.slice(0, 2));
  return `${h % 12 || 12}:${time.slice(3, 5)} ${h < 12 ? "AM" : "PM"}`;
};
export const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...kids: (Node | string)[]
) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
