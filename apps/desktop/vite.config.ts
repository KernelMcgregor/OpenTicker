import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One page per Tauri window. Window URLs in tauri.conf.json point at these paths.
export default defineConfig({
  root: "src",
  plugins: [react()],
  // Keep Rust errors visible in the terminal.
  clearScreen: false,
  server: {
    // Tauri expects a fixed port (devUrl in tauri.conf.json).
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // The dev dependency scan resolves entries from `root`; the build input below resolves from
  // the working directory.
  optimizeDeps: {
    entries: ["ticker/index.html", "settings/index.html"],
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        ticker: "src/ticker/index.html",
        settings: "src/settings/index.html",
      },
    },
  },
});
