import type { IncomingMessage } from "node:http";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/**
 * Serve the API routes (server/routes/*.ts) in development. Each exports
 * Web-standard handlers named after HTTP methods; in production Vercel runs
 * the same routes, bundled by scripts/build-api.mjs, through api/*.js.
 */
function devApi(): Plugin {
  const readBody = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });

  return {
    name: "pactum-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const match = /^\/api\/([a-z-]+)(?:\?.*)?$/.exec(req.url ?? "");
        if (!match) return next();
        try {
          const mod = await server.ssrLoadModule(`/server/routes/${match[1]}.ts`);
          const handler = mod[req.method ?? "GET"];
          if (typeof handler !== "function") {
            res.statusCode = 405;
            return res.end();
          }
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === "string") headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(", "));
          }
          const hasBody = req.method !== "GET" && req.method !== "HEAD";
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers,
            body: hasBody ? new Uint8Array(await readBody(req)) : undefined,
          });
          const response: Response = await handler(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Server-only secrets for the dev API (never exposed: no VITE_ prefix).
  const env = loadEnv(mode, process.cwd(), "");
  if (env.RELAYER_MNEMONIC && !process.env.RELAYER_MNEMONIC) process.env.RELAYER_MNEMONIC = env.RELAYER_MNEMONIC;

  return {
    plugins: [react(), devApi()],
    server: { port: 5173 },
    build: {
      target: "es2022",
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom", "@tanstack/react-query"],
            viem: ["viem"],
          },
        },
      },
    },
  };
});
