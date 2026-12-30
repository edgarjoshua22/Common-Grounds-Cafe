import node from "@astrojs/node";
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  build: { inlineStylesheets: "never" },
  // Every script and font stays an external file, so the CSP needs no unsafe-inline.
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
});
