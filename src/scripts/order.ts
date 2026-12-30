import branches from "../data/branches.json";
import cafe from "../data/cafe.json";
import { addDays, clock, dayName, el, hhmm, manilaNow, peso, send } from "./client.ts";

type Item = {
  id: string;
  name: string;
  sizes: { id: string; label: string; price: number }[];
  extras: boolean;
  out: boolean;
};
type Line = {
  id: string;
  size: string;
  name: string;
  label: string;
  price: number;
  extras: boolean;
  addOns: string[];
  qty: number;
};
const KEY = "order";
const form = document.querySelector<HTMLFormElement>("#order-form")!;
// The branch picked last stays picked when a link does not name one.
const asked = new URL(location.href);
const kept = sessionStorage.getItem("branch");
if (asked.searchParams.has("branch")) sessionStorage.setItem("branch", form.dataset.branch!);
else if (kept && kept !== form.dataset.branch) {
  asked.searchParams.set("branch", kept);
  location.replace(asked);
  // Nothing below may run on the page being left, or the thing in the link is added twice.
  await new Promise(() => {});
}
const branch = branches.find((b) => b.id === form.dataset.branch)!;
const list = document.querySelector<HTMLUListElement>("#order-lines")!;
const pill = document.querySelector<HTMLAnchorElement>("[data-order]")!;
const error = document.querySelector<HTMLElement>("#order-error")!;
const said = document.querySelector<HTMLElement>("#order-said")!;
const day = form.elements.namedItem("day") as HTMLSelectElement;
const time = form.elements.namedItem("time") as HTMLSelectElement;
const addOns: { id: string; name: string; price: number }[] = JSON.parse(form.dataset.addOns!);
const catalogue: Item[] = JSON.parse(form.dataset.catalogue!);
/** What can be ordered today, or nothing. */
function onSale(id?: string | null, size?: string | null) {
  const item = catalogue.find((i) => i.id === id && !i.out);
  const chosen = item?.sizes.find((z) => z.id === size);
  return item && chosen && { item, size: chosen };
}

function tell(text: string) {
  const note = document.querySelector<HTMLElement>("#order-note")!;
  note.textContent = text;
  note.hidden = false;
}
// Only lines still on today's menu survive a reload, and always at the page's current price.
let lines: Line[] = [];
try {
  const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as Line[];
  const gone: string[] = [];
  lines = saved.flatMap((l) => {
    const now = onSale(l.id, l.size);
    if (!now) gone.push(l.name);
    return now ? [{ ...l, price: now.size.price }] : [];
  });
  if (gone.length)
    tell(`Taken off your order, not available at ${branch.name} today: ${gone.join(", ")}.`);
} catch {
  sessionStorage.removeItem(KEY);
}

const lineTotal = (l: Line) =>
  (l.price + l.addOns.reduce((s, id) => s + (addOns.find((a) => a.id === id)?.price ?? 0), 0)) *
  l.qty *
  100;

function draw() {
  sessionStorage.setItem(KEY, JSON.stringify(lines));
  list.replaceChildren(
    ...lines.map((l, i) => {
      const step = (n: number, label: string, text: string) =>
        el(
          "button",
          {
            type: "button",
            className: "step",
            ariaLabel: `${label} ${l.name}`,
            onclick: () => {
              l.qty += n;
              if (l.qty < 1) lines.splice(i, 1);
              draw();
              (
                list.querySelectorAll<HTMLButtonElement>(".step")[
                  Math.min(i * 2 + (n > 0 ? 1 : 0), list.querySelectorAll(".step").length - 1)
                ] ?? form.querySelector<HTMLElement>("h2")
              )?.focus();
            },
          },
          text,
        );
      const li = el(
        "li",
        {},
        el(
          "div",
          { className: "line" },
          el("p", {}, el("b", {}, l.name), ...(l.label ? [el("br"), l.label] : [])),
          el(
            "div",
            { className: "qty" },
            step(-1, "Remove one", "−"),
            el("span", {}, String(l.qty)),
            step(1, "Add one", "+"),
          ),
          el("p", { className: "line-total" }, peso(lineTotal(l))),
        ),
      );
      if (l.extras) {
        const box = el(
          "details",
          { open: l.addOns.length > 0 },
          el("summary", {}, "Shots, milk and syrup"),
        );
        for (const a of addOns) {
          const input = el("input", {
            type: "checkbox",
            checked: l.addOns.includes(a.id),
            onchange: () => {
              l.addOns = input.checked ? [...l.addOns, a.id] : l.addOns.filter((x) => x !== a.id);
              draw();
              list.children[i]
                ?.querySelectorAll<HTMLInputElement>("input")
                [addOns.indexOf(a)]?.focus();
            },
          });
          box.append(el("label", {}, input, `${a.name} +₱${a.price}`));
        }
        li.append(box);
      }
      return li;
    }),
  );
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = peso(lines.reduce((s, l) => s + lineTotal(l), 0));
  document.querySelector("#order-total")!.textContent = total;
  form.querySelector("[data-total]")!.textContent = total;
  form.dataset.empty = String(count === 0);
  pill.textContent = count ? `Order: ${count}, ${total}` : "Order";
}

function add(id?: string | null, size?: string | null) {
  const found = onSale(id, size);
  if (!found) return false;
  const { item, size: z } = found;
  const label = item.sizes.length > 1 ? z.label : "";
  const same = lines.find((l) => l.id === id && l.size === size && !l.addOns.length);
  if (same) same.qty++;
  else
    lines.push({
      id: item.id,
      size: z.id,
      name: item.name,
      label,
      price: z.price,
      extras: item.extras,
      addOns: [],
      qty: 1,
    });
  said.textContent = `${[item.name, label].filter(Boolean).join(", ")}, added to your order.`;
  draw();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    pill.animate({ scale: [1, 1.09, 1] }, { duration: 320, easing: "ease-out" });
  return true;
}
document.addEventListener("click", (e) => {
  const button = (e.target as Element).closest<HTMLElement>("[data-add]");
  if (button) add(button.dataset.add, button.dataset.size);
});

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
function slots(date: string) {
  const now = manilaNow();
  const first = date === now.date ? now.minutes + cafe.pickup.leadMinutes + 1 : 0;
  const out: string[] = [];
  for (
    let m = toMin(branch.hours.open);
    m < toMin(branch.hours.close);
    m += cafe.pickup.slotMinutes
  )
    if (m >= first) out.push(hhmm(m));
  return out;
}
const fillTimes = () =>
  time.replaceChildren(...slots(day.value).map((t) => el("option", { value: t }, clock(t))));
const today = manilaNow().date;
day.replaceChildren(
  ...Array.from({ length: cafe.pickup.maxDaysAhead + 1 }, (_, i) => addDays(today, i))
    .filter((d) => slots(d).length)
    .map((d) => el("option", { value: d }, d === today ? "Today" : dayName(d))),
);
day.addEventListener("change", fillTimes);
fillTimes();

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const f = new FormData(form);
  error.hidden = true;
  button.disabled = true;
  try {
    const order = await send<{ code: string }>("/api/orders", {
      branch: branch.id,
      items: lines.map(({ id, size, addOns, qty }) => ({ id, size, addOns, qty })),
      pickupAt: `${f.get("day")}T${f.get("time")}`,
      name: f.get("name"),
      contact: f.get("contact"),
      cupName: f.get("cupName"),
    });
    sessionStorage.removeItem(KEY);
    const { url } = await send<{ url: string }>(`/api/orders/${order.code}/checkout`).catch(() => ({
      url: `/order/${order.code}`,
    }));
    location.assign(url);
  } catch (err) {
    error.textContent = (err as Error).message;
    error.hidden = false;
    error.focus();
    button.disabled = false;
  }
});
draw();

// A link from the home page can put one thing in the order. It is taken out of the address so a reload does not add it again.
const here = new URL(location.href);
const [wanted, size] = ["add", "size"].map((k) => here.searchParams.get(k));
if (wanted) {
  here.searchParams.delete("add");
  here.searchParams.delete("size");
  history.replaceState(null, "", here);
  if (!add(wanted, size)) tell(`That one is not available at ${branch.name} today.`);
}
