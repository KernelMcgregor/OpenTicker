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
