import { defineConfig } from "vite";

// `pnpm playground`: the renderer playground (index.html) and perf page (perf.html).
export default defineConfig({
  server: { port: 5199 },
  build: { rollupOptions: { input: { index: "index.html", perf: "perf.html" } } },
});
