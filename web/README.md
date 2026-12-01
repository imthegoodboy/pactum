# Pactum web app and relayer

Vite + React app, scaffolded with `npx create-qorechain-dapp web --template fullstack-web`.

- `src/lib/`: chain logic shared by the browser, the relayer and the scripts
- `src/pages/`, `src/components/`: the app
- `server/`: the relayer; `server/routes/` are the HTTP endpoints (the dev server serves them; on Vercel `api/*.js` serves them, bundled by `scripts/build-api.mjs`)
- `scripts/`: `admin` (relayer operations), `e2e` (live testnet), `ui-e2e` (browser), `agreement` (print one)

```sh
pnpm admin init && pnpm admin register
pnpm dev
pnpm e2e
pnpm ui-e2e
```

See the [main README](../README.md).
