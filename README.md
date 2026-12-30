# Common-Grounds Café: my old café, rebuilt

Scroll one latte from the bean to the table, then turn the menu in 3D, put your name on the cup and order for pickup.

![Scrolling through the site](docs/demo/common-grounds-demo.gif)

**Live:** https://common-grounds-cafe.onrender.com (the first visit can take a minute while the free server wakes up)

*Common-Grounds in Los Baños was real, opened in 2022 and has closed. This is a concept site: the other three branches are ideas, their pictures are made up, and payments are tests.*

`Astro` `TypeScript` `WebGL` `Node` `SQLite` `Blender` `PayMongo (test mode)` `Messenger webhook`

## What it does

- **The story:** scrolling moves one latte through grinding, brewing, pouring and serving. A WebGL shader draws the moments between two rendered pictures, so slow scrolling stays smooth.
- **The menu:** ten drinks and pastries to turn by hand, hot or iced, with your name written on the cup.
- **Pickup orders:** a cart, a branch, a pickup time and a test checkout. The server works out every price.
- **Front desk chat:** automatic answers about the menu, hours and orders in English and Taglish.
- **Owner page:** a sample dashboard, and a real one behind a password.

GrabFood and foodpanda are placeholders.

## Run it

Needs Node 24 or newer.

```
npm ci
npm run build
npm start
```

Then open http://localhost:4321. Without any settings, checkout uses a built-in test page and the owner login is off. The app refuses live payment keys.

Optional settings, in a `.env` file: `DATABASE_PATH`, `PUBLIC_ORIGIN`, `OWNER_PASSWORD_HASH` (made with `npm run owner-password`), `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, `MESSENGER_VERIFY_TOKEN`, `MESSENGER_APP_SECRET`.

Run the tests with `npm test`.

## Notes

- `render.yaml` sets up a free Render web service. Its disk is temporary, so test orders clear when the site sleeps.
- The products were rendered in Blender; the scripts are in `scripts/film`. The pastries and the wood are CC0 scans from [Poly Haven](https://polyhaven.com).
- The typeface is Archivo, under the SIL Open Font License (`public/fonts/LICENSE-archivo.txt`).
