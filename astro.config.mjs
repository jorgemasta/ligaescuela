// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://liga-minis.jorgemastana.workers.dev",
  output: "server",
  adapter: cloudflare({ imageService: "passthrough" }),
  // Favourite team and group live in plain cookies; no KV-backed sessions needed.
  session: false,
  // Pages render per request (times depend on "now"), so prefetch the likely next page on intent.
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  trailingSlash: "never",
  vite: { plugins: [tailwindcss()] },
});
