import { defineConfig } from "vite";

// `pnpm playground`: the renderer playground (index.html), the channels (channels.html) and the
// perf page (perf.html).
export default defineConfig({
  server: { port: 5199 },
  build: {
    rollupOptions: { input: { index: "index.html", perf: "perf.html", channels: "channels.html" } },
  },
});
