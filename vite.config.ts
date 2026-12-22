import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

// Tauri expects a fixed port and does not want Vite to obscure Rust errors.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // src-tauri is built by Cargo; don't let Vite watch it.
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    // One HTML entry point per window, sharing one bundle graph.
    rollupOptions: {
      input: {
        widget: resolve(__dirname, "index.html"),
        dashboard: resolve(__dirname, "dashboard.html"),
        panel: resolve(__dirname, "panel.html"),
      },
    },
  },
});
