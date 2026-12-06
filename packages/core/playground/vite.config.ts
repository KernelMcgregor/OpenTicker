import { defineConfig } from "vite";

// `pnpm playground`: the renderer playground (index.html), the channels (channels.html), perf page
// (perf.html) and logo page (logos.html).
export default defineConfig({
  server: { port: 5199 },
  build: {
    rollupOptions: {
      input: {
        index: "index.html",
        perf: "perf.html",
        logos: "logos.html",
        channels: "channels.html",
      },
    },
  },
});
