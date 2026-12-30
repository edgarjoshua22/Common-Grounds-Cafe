import type { DatabaseSync } from "node:sqlite";
import cafe from "../data/cafe.json" with { type: "json" };
import menu from "../data/menu.json" with { type: "json" };
import { clock } from "../scripts/client.ts";
import { type Branch, branches } from "./branches.ts";
import { text } from "./input.ts";
import { soldOutIds } from "./orders.ts";

const choices = ["Hours", "Best sellers", "Pastries"];
const kitchen = "Our kitchen handles milk, wheat, eggs, fish, soy and nuts.";
const weekdays = [
  ["sunday", "linggo"],
  ["monday", "lunes"],
  ["tuesday", "martes"],
  ["wednesday", "miyerkules"],
  ["thursday", "huwebes"],
  ["friday", "biyernes"],
  ["saturday", "sabado"],
];
const items = menu.sections.flatMap((section) =>
  section.items.map((item) => ({
    ...item,
    alias: normalize(item.name),
  })),
);

const pastries = menu.sections.find((section) => section.id === "bread")!.items;

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const branchAliases = branches.map((branch) => ({
  branch,
  aliases: [branch.name, branch.id, ...branch.aliases].map(normalize),
}));
const branchChoices = branches.map(({ name }) => name);
const branchQuestion = `Which branch? ${branchChoices.join(", ")}.`;
const branchLabel = (branch: Branch) =>
  branch.concept ? `${branch.name} (concept branch)` : branch.name;

export function mentionedBranch(message: string) {
  const query = ` ${normalize(message)} `;
  const matches = branchAliases.filter(({ aliases }) =>
    aliases.some((alias) => query.includes(` ${alias} `)),
  );
  return matches.length === 1 ? matches[0].branch : undefined;
}

function weekday(query: string) {
  return weekdays.findIndex((names) =>
    names.some((day) => new RegExp(`\\b${day}s?\\b`).test(query)),
  );
}

function stockReply(
  db: DatabaseSync,
  branch: Branch | undefined,
  describe: (sold: Set<string>) => string,
) {
  if (branch) return `${branchLabel(branch)}. ${describe(soldOutIds(db, branch.id))}`;
  const replies = new Set(branches.map(({ id }) => describe(soldOutIds(db, id))));
  return replies.size === 1 ? [...replies][0] : branchQuestion;
}

function faq(db: DatabaseSync, query: string, named: Branch | undefined) {
  if (/\b(own (coffee )?beans|sariling (coffee )?beans|bring.*beans|dala.*beans)\b/.test(query)) {
    return cafe.ownBeans;
  }
  if (
    /\b(payments?|pay|credit cards?|debit cards?|bayad|bayaran)\b/.test(query) ||
    /\b(accept|tumatanggap|pwede|may|meron)\b.*\b(gcash|maya|cash|cards?)\b/.test(query) ||
    /^(gcash|maya|cash|cards?)( po| ba)?$/.test(query)
  ) {
    return `We take ${cafe.payment.methods.join(" and ")}. ${cafe.payment.note}`;
  }
  const address =
    /\b(address(?:es)?|located|locations?|directions|nasaan|saan)\b/.test(query) ||
    /\bwhere (are|is|can i find)\b/.test(query);
  const hours =
    /\b(hours|opening|closing|nagbubukas|nagsasara|bukas ba kayo|open (pa )?ba|closed ba|are you open|open kayo|kayo open|open now)\b/.test(
      query,
    ) ||
    /\b(what time|when|oras).*(open|close|bukas|sara)\b/.test(query) ||
    (named && /\b(is|are)\b.*\b(open|closed)\b/.test(query));
  const list =
    /\b(which branches|what branches|list (the |your )?branches|all (four )?branches)\b/.test(
      query,
    );
  const branch = named;
  if (address || hours || list) {
    const day = weekday(query);
    return (branch && !list ? [branch] : branches)
      .map((entry) => {
        const { open, close, days } = entry.hours;
        const schedule =
          days.length === 7 ? "daily" : days.map((index) => weekdays[index][0]).join(", ");
        const when = day >= 0 && !days.includes(day) ? "Closed that day. " : "";
        const times = `${when}Hours: ${schedule}, ${clock(open)} to ${clock(close)}.`;
        return [
          entry.concept
            ? `${branchLabel(entry)}.`
            : `${entry.name} (the real cafe has closed; this site takes test orders).`,
          address || list ? `${entry.address}.` : "",
          hours ? times : "",
        ]
          .filter(Boolean)
          .join(" ");
      })
      .join("\n");
  }
  const item = items
    .filter(({ alias }) => ` ${query} `.includes(` ${alias} `))
    .sort((a, b) => b.alias.length - a.alias.length)[0];
  if (
    /\b(allerg\w*|contain\w*|ingredients|gatas|mani|dairy|milk|nuts?|peanuts?|wheat|gluten|eggs?|soy|fish)\b/.test(
      query,
    )
  ) {
    if (!item) return `Which menu item are you asking about? ${kitchen}`;
    const listed = item.contains.length
      ? `lists ${item.contains.join(", ")}`
      : "doesn’t list allergens";
    return `For ${item.name}, the menu ${listed}. ${kitchen}`;
  }
  if (/\b(vegan|vegetarian|meatless)\b/.test(query)) {
    if (/\bvegan\b/.test(query))
      return "I can’t confirm which dishes are vegan. Please ask the cafe team.";
    if (item)
      return item.vegetarian
        ? `The menu marks ${item.name} as vegetarian.`
        : `The menu doesn’t mark ${item.name} as vegetarian.`;
    return stockReply(
      db,
      branch,
      (sold) =>
        `Vegetarian options include ${
          items
            .filter((entry) => entry.vegetarian && !sold.has(entry.id))
            .map((entry) => entry.name)
            .join(", ") || "none currently available"
        }.`,
    );
  }
  const hot = /\b(hot|mainit)\b/.test(query);
  const cold = /\b(cold|iced|malamig)\b/.test(query);
  const temperature = (id: string) => (hot && id === "hot") || (cold && id.startsWith("iced-"));
  if (item) {
    const sizes = item.sizes.filter(
      (size) =>
        ((!hot && !cold) || temperature(size.id)) &&
        (!query.includes("grande") || size.id.includes("grande")) &&
        (!query.includes("venti") || size.id.includes("venti")),
    );
    if (!sizes.length) return `The menu doesn’t list that option for ${item.name}.`;
    const prices = sizes.map((size) => `${size.label} ₱${size.price}`);
    const price = `${item.name} comes in ${prices.join(", ")}.`;
    if (/\b(price[sd]?|costs?|magkano|how much)\b/.test(query)) {
      return named ? `${branchLabel(named)}. ${price}` : price;
    }
    return stockReply(db, branch, (sold) =>
      sold.has(item.id) ? `${item.name} is sold out right now.` : price,
    );
  }
  if (/\b(pastr(y|ies)|bread|tinapay|desserts?|sweets|cakes?)\b/.test(query)) {
    return stockReply(db, branch, (sold) => {
      const names = pastries.filter((entry) => !sold.has(entry.id));
      return names.length
        ? `Pastries and bread: ${names.map((entry) => `${entry.name} ₱${entry.sizes[0].price}`).join(", ")}.`
        : "The pastries are sold out right now.";
    });
  }
  const best =
    /\b(best ?sellers?|popular|recommend\w*|mabenta|masarap|what(?: s| is)? good)\b/.test(query);
  if (best || hot || cold || /\b(sold out|ubos)\b/.test(query)) {
    return stockReply(db, branch, (sold) => {
      if (/\b(sold out|ubos)\b/.test(query)) {
        const names = items.filter((entry) => sold.has(entry.id)).map((entry) => entry.name);
        return names.length
          ? `Sold out right now: ${names.join(", ")}.`
          : "Nothing is marked sold out right now.";
      }
      const names = items
        .filter(
          (entry) =>
            !sold.has(entry.id) &&
            (best ? entry.bestSeller : entry.sizes.some((size) => temperature(size.id))),
        )
        .slice(0, 6)
        .map((entry) => entry.name);
      return names.length
        ? `${best ? "Best sellers" : "Menu options"} include ${names.join(", ")}.`
        : "I don’t see any available right now.";
    });
  }
}

export function answer(db: DatabaseSync, value: unknown) {
  const query = normalize(text(value, "message", 300));
  const reply = (() => {
    if (
      /\b(book(ing)?|reserve|reservation|reserba)\b/.test(query) ||
      /\b(table|mesa)\b.*\b(bukas|ngayon|available|today|tomorrow)\b/.test(query)
    )
      return "No table bookings here, it is a walk-in cafe. You can order coffee and pastries ahead for pickup from /menu";
    const named = mentionedBranch(query);
    return (
      faq(db, query, named) ??
      (/\b(order|orders|pickup|pick up|takeout|take out)\b/.test(query)
        ? "Pick your coffee and pastries, choose a branch and a time, and collect it at the counter. Start at /menu"
        : named
          ? `${branchLabel(named)}. ${named.address}.`
          : "I’m not sure about that. I can help with hours, directions, the menu or how to order.")
    );
  })();
  return { reply, quick: choices };
}
