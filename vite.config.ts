// Vite config for the stitaP web app (tool store, playground, docs, site builder UI).
// `npm run dev` serves it at http://localhost:5173; `npm run build` writes dist/.
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // components.json and every import use "@/…" for src/
    alias: { "@": path.resolve(__dirname, "src") },
  },
  server: { port: 5173 },
});
