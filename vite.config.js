import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:4173",
      "/cdn": "http://localhost:4173",
      "/uploads": "http://localhost:4173",
      "/fonts": "http://localhost:4173",
      "/static/logo_bg.svg": "http://localhost:4173",
      "/static/logo_text.svg": "http://localhost:4173",
      "/static/favicon.ico": "http://localhost:4173",
      "/static/favicon-96x96.png": "http://localhost:4173",
    },
  },
});
