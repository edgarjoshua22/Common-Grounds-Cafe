import { el, send } from "./client.ts";

type Reply = { reply: string; quick: string[] };
const dialog = document.querySelector<HTMLDialogElement>("#desk")!;
const log = document.querySelector<HTMLElement>("#desk-log")!;
const quick = document.querySelector<HTMLElement>("#desk-quick")!;
const form = document.querySelector<HTMLFormElement>("#desk-form")!;
const input = form.querySelector<HTMLInputElement>("input")!;
let busy = false;

function say(text: string, mine = false) {
  const [before, link] = mine ? [text] : text.split(/(\/menu)$/);
  const body = link ? [before, el("a", { href: link }, "the menu")] : [text];
  log.append(el("p", { className: mine ? "me" : "" }, ...body));
  log.scrollTop = log.scrollHeight;
}
function offer(list: string[]) {
  quick.replaceChildren(
    ...list.map((t) => el("button", { type: "button", onclick: () => ask(t) }, t)),
  );
}
async function ask(text: string) {
  if (busy) return;
  busy = true;
  say(text, true);
  try {
    const out = await send<Reply>("/api/desk", { text });
    say(out.reply);
    offer(out.quick);
  } catch (error) {
    say((error as Error).message);
  }
  busy = false;
  input.focus({ preventScroll: true });
}
for (const b of document.querySelectorAll("[data-desk]"))
  b.addEventListener("click", () => {
    if (!log.childElementCount) {
      say("Hi, front desk here. Ask about the menu, hours or how to order. Taglish is fine.");
      offer(["What are your best sellers?", "What pastries do you have?", "Open ba kayo ngayon?"]);
    }
    dialog.showModal();
    input.focus();
  });
document.querySelector("#desk-close")!.addEventListener("click", () => dialog.close());
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  input.value = "";
  ask(text);
});
