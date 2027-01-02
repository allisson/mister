import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  worker: { format: "es" },
  // The licenses of the libraries must go with them.
  build: { license: { fileName: "licenses.md" } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // src/pwa.ts registers the service worker, and a new version waits for the user.
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,webmanifest}"],
        navigateFallback: "/index.html",
      },
    }),
  ],
});
