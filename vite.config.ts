import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { offlineFreebase } from "./scripts/offline-freebase";
import { twicDownloads } from "./scripts/twic-plugin";
export default defineConfig({
  base: process.env.FREEBASE_BASE || "/freebase/",
  plugins: [react(), twicDownloads(), offlineFreebase(), {
    name: "freebase-local-worker-reload",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        // Firefox can reject a revalidated module worker on reload when Vite's
        // bodyless 304 has no MIME type (NS_ERROR_CORRUPTED_CONTENT in CI).
        // Send the complete development worker; production uses hashed assets.
        if (new URL(request.url || "/", "http://localhost").searchParams.has("worker_file")) {
          delete request.headers["if-none-match"];
          delete request.headers["if-modified-since"];
        }
        next();
      });
    },
  }],
  build: { target: "es2022" },
  // Build output remains static. The local launcher alone downloads personal
  // TWIC copies, whose upstream does not allow cross-origin browser fetching.
});
