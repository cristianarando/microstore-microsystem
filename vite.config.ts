import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: "local-store-api",
    async configureServer(server) {
      const { openStore, environmentSecrets } = await import("./src/runtime/store");
      const { serveRequest } = await import("./src/runtime/http");
      const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
      const store = await openStore({ dataDir: env.DATA_DIR || "data", secrets: environmentSecrets(env) });
      server.httpServer?.once("close", () => { void store.close(); });
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        const port = req.socket.localPort;
        const allowed = ["127.0.0.1", "localhost", "[::1]"].map(host => host + ":" + port);
        if (!allowed.includes(req.headers.host ?? "")) { res.writeHead(400).end(); return; }
        void serveRequest(store, req, res, "http://" + req.headers.host).catch(next);
      });
    },
  }],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: { framework: ["react", "react-dom", "react-router-dom"] },
      },
    },
  },
  server: { host: "127.0.0.1", fs: { deny: [".env", ".env.*", "**/.dev.vars*", "**/.wrangler/**", "**/outputs/**", "**/*.sqlite*", "**/objects/**", "**/.git/**", "**/*.{crt,pem}"] } },
}));
