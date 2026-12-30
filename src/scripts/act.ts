import { send } from "./client.ts";

const error = document.querySelector<HTMLElement>("#act-error");
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-post]"))
  b.addEventListener("click", async () => {
    b.disabled = true;
    if (error) error.hidden = true;
    try {
      const out = await send<{ url?: string }>(
        b.dataset.post!,
        b.dataset.body ? JSON.parse(b.dataset.body) : {},
      );
      const next = out.url ?? b.dataset.then;
      if (next) location.assign(next);
      else location.reload();
    } catch (err) {
      b.disabled = false;
      if (error) {
        error.textContent = (err as Error).message;
        error.hidden = false;
      }
    }
  });

const watch = document.querySelector<HTMLElement>("[data-watch]");
if (watch)
  setInterval(async () => {
    if (document.hidden) return;
    const res = await fetch(watch.dataset.watch!).catch(() => null);
    if (res?.ok && (await res.json()).status !== watch.dataset.status) location.reload();
  }, 10_000);
