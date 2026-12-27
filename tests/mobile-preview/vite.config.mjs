import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
export default defineConfig({
  configFile: false,
  root: fileURLToPath(new URL("../../", import.meta.url)),
  resolve: { alias: { "@": fileURLToPath(new URL("../../", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  define: { "process.env.NODE_ENV": JSON.stringify("development"), "process.env": "{}" },
  plugins: [{
    name: "local-mobile-test-results",
    configureServer(server) {
      if (!process.env.MOBILE_TEST_RESULT) return;
      server.middlewares.use("/__mobile_test_result", (req, res) => {
        if (req.method !== "POST") { res.statusCode = 405; res.end(); return; }
        let body = "";
        req.on("data", chunk => { body += chunk; if (body.length > 200000) req.destroy(); });
        req.on("end", () => { writeFileSync(process.env.MOBILE_TEST_RESULT, body); res.end("ok"); });
      });
    },
  }],
  server: { host: "127.0.0.1", port: 4173, strictPort: true },
});
