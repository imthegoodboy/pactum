# Pactum web app and relayer

Vite + React app, scaffolded with `npx create-qorechain-dapp web --template fullstack-web`.

- `src/lib/`: chain logic shared by the browser, the relayer and the scripts
- `src/pages/`, `src/components/`: the app
- `server/`, `api/`: the relayer and its HTTP endpoints (Vercel functions; the dev server serves them too)
- `scripts/`: `admin` (relayer operations), `e2e` (live testnet), `ui-e2e` (browser), `agreement` (print one)

```sh
pnpm admin init && pnpm admin register
pnpm dev
pnpm e2e
pnpm ui-e2e
```

See the [main README](../README.md).
