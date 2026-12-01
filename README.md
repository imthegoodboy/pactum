# Pactum

**Agreements a quantum computer can’t forge.**

Pactum is a document-signing dApp on QoreChain. Every signature is a hybrid
secp256k1 + ML-DSA-87 (NIST FIPS 204) signature made in the signer’s own QoreX
wallet, and a smart contract verifies the post-quantum half on chain with
QoreChain’s `pqcVerify` precompile before it records anything. The document
never leaves the signer’s device: only its SHA-256 fingerprint is used.

Built for the QoreChain “Build Before Q-Day” Developer Fest, **Post-Quantum
dApp** category.

**Live app: <https://pactum-eight.vercel.app>** (QoreChain testnet; connect QoreX
switched to Testnet)

**Demo video (2 min): <https://youtu.be/xuBBu5oahBo>**: recorded from the live
app; every signature in it is a real QoreChain testnet transaction.

![Pactum home page](docs/screenshots/home.png)

## Why

Leases, loans, employment contracts and property papers stay important for
decades. Today’s e-signatures rely on RSA or elliptic-curve keys, which a large
enough quantum computer can derive from their public keys. After that, anyone
could produce a valid-looking signature on a document dated whenever they like,
and every old signature stops proving anything. Pactum signs with ML-DSA-87,
the strongest level of the post-quantum standard NIST published in 2024, and
records each signature on QoreChain with a timestamp.

## How it works

```
 signer's browser                QoreChain native lane            QoreChain EVM lane
 ────────────────                ─────────────────────            ──────────────────
 1. SHA-256 of the file
    (stays on the device)
 2. QoreX signs a 1 uqor  ───►   hybrid tx, memo:
    self-transfer                "pactum:v1:sign:<agreement id>"
                                 (secp256k1 + ML-DSA-87;
                                  the chain checks both)
 3. POST /api/relay {txHash} ─► relayer reads the tx from the chain itself
                                          │
                                          ▼
                                 Pactum.sign(id, party, txBody, authInfo, sig)
                                   ├─ HybridTx.parse: rebuild the exact bytes ML-DSA-87 signed
                                   ├─ memo must name this action on this agreement
                                   ├─ pqcKeyStatus(party)  → the party's registered key   (0x…0a02)
                                   └─ pqcVerify(key, sig, signBytes) → must be true        (0x…0a01)
```

- **The relayer is not trusted.** QoreX cannot send EVM transactions yet, so a
  relayer pays the EVM gas, but it never holds anyone’s key and cannot create
  or alter an action: the contract re-verifies every signature. Its own EVM
  window is scoped to the Pactum contract only. Anyone can relay with
  `pnpm admin relay <tx hash>`.
- **Terms cannot be altered.** The agreement id is a hash of every term
  (document fingerprint, parties, deadline, salt, title, chain and contract),
  and the creator’s signature commits to that id.
- **Everything is on chain.** Agreements, parties, signatures and their native
  transaction hashes live in the contract; the app reads them from the chain
  and keeps no database.

Details, including where each check happens and which test covers it:
[docs/AUDIT.md](docs/AUDIT.md).

## Features

- **Create**: drop a document, add parties by `qor1…` address (Pactum checks
  each has a registered ML-DSA-87 key), set an optional title and deadline,
  and sign. A live certificate preview shows the agreement’s seal and id.
- **Sign or decline**: open the link, add your copy of the document (it must
  match byte for byte), approve in QoreX. Declining closes the agreement and is
  signed too.
- **Withdraw**: the creator can withdraw an open agreement, with a signature.
- **Verify any signature yourself** in the browser, five checks: the raw
  transaction hashes to what the contract recorded; it was sent by that party
  with the right memo; ML-DSA-87 verifies in the browser (no node trusted); the
  contract re-verifies it live through `pqcVerify`; and the sealing transaction.
- **Verify a document**: find every agreement that signed a given file.
- **Evidence file**: the raw signed transactions and public keys in one JSON
  file, which Pactum verifies with no network at all.
- **My agreements**: everything your account is a party to, read from the
  contract, grouped by what needs doing.
- **Recovery**: if sealing is interrupted after QoreX signed, the browser keeps
  the transaction hash and offers to finish sealing.
- **Durable after key changes**: the contract stores the hash of the exact
  ML-DSA-87 key that verified each signature and logs the key itself, so every
  signature stays verifiable after a party rotates or migrates keys (QoreChain
  supports key migration).
- **Check a document from anywhere**: drop a file on the home page to see
  whether, and by whom, it was signed.
- **Live from the contract**: the home page shows the contract’s own counts and
  newest agreements (titles hidden).
- **Guilloché seals and certificate borders** generated from each agreement
  id, as on banknotes and cheques: a visual fingerprint of the agreement.
- Printable certificate with a QR code back to on-chain verification, share
  link with QR code for the QoreX mobile app, time zones on every timestamp.

![An executed agreement with one signature verified](docs/screenshots/agreement-verified.png)

## On-chain proof (qorechain-diana testnet)

| | |
| --- | --- |
| Pactum contract (v3) | [`0x5B5cFbf73c3a81CC23b0009849Ae9EFB922f647e`](https://explore.qore.network/address/0x5B5cFbf73c3a81CC23b0009849Ae9EFB922f647e) |
| Deployment | [`0x1d7fead9…`](https://explore.qore.network/tx/0x1d7fead9799ede5ba920704287b63b91e6044c7d863d3cdc1ec66ce268f5f9f6), block 11,088,945 |
| Earlier versions | [`0x20ddbB1b…2A1C`](https://explore.qore.network/address/0x20ddbB1bb8D79bFd87821F4250eE8966DF242A1C) (audited in QCAI Stage 1), [`0x6595e598…8F8B`](https://explore.qore.network/address/0x6595e598Cc0085508Ba4633fCC6013C9f97C8F8B) (Stage 1 fixes, audited in Stage 2) |
| Deployer | `qor1p5xf5n9eyuzlff0u06a0ss8v9hmunlhj6qqmee` |
| Relayer | `qor1acm4wg5kjz45mz7jj8wlndcy4hquuqarhyerc4` (EVM window scoped to Pactum) |
| Creator’s wallet (QoreX) | `qor1z9v4dxqyz8fmm8cdyemtt4fnvdnvg3ska9kank` |

An agreement created and signed **through the web UI** by two QoreX-derived
wallets on v3 (`0xcf3aa7bd…5990`, executed):

| Party | Hybrid-signed native tx | Sealed by the contract |
| --- | --- | --- |
| `qor1ajy46d…v8d6e` (creator) | [`F07A0A04…2885`](https://explore.qore.network/tx/F07A0A0432B5130264982B81A40B18F3F47841409B40BBC7A22DF739542E2885) | [`0x3a8591c3…4020`](https://explore.qore.network/tx/0x3a8591c395a4c6380ca5696f2646153afe56c4740e1e5f37c2b43c3609124020) |
| `qor1932n7e…pkhph` | [`1D98B75E…CF21`](https://explore.qore.network/tx/1D98B75EFA30CDB1D9041FFD07107C61B02FEFCEC2C2CE948B1106BED285CF21) | [`0xf053179f…4eee`](https://explore.qore.network/tx/0xf053179f72f0b477e415acf142a7120b5715c83ba8ca6e2c97fccf2571cb4eee) |

Check any of it yourself:

```sh
cd contracts && pnpm check-proof F07A0A0432B5130264982B81A40B18F3F47841409B40BBC7A22DF739542E2885
#   ML-DSA-87    VALID, verified on chain by Pactum via pqcVerify
cd web && pnpm run agreement 0xcf3aa7bdcd31420737a1f5f938c74793334e851e2606218495129e93827e5990
```

## Security audit

QCAI audit (EVM/Solidity setting): Stage 1 scored 72/100, Stage 2 78/100. Every
finding with its fix or reason and regression test, plus our own review and the
v3 changes it led to, is in [docs/AUDIT.md](docs/AUDIT.md); reports in
[docs/audit/](docs/audit/).

## Tests

| Suite | What it proves | Run |
| --- | --- | --- |
| Contract (31 tests) | Every check in [AUDIT.md](docs/AUDIT.md), a regression test per QCAI finding, key rotation after signing, on real hybrid-signed transactions from `@qorechain/sdk` verified with the real ML-DSA-87 implementation, plus a real QoreX testnet transaction read byte for byte | `cd contracts && pnpm test` |
| Live end-to-end | Fresh accounts on qorechain-diana: create, sign, execute, decline, withdraw, idempotent relaying, tampered terms, outsiders, wrong-key withdrawal; three-way verification | `cd web && pnpm e2e` |
| Browser end-to-end | Two QoreX wallets ([`@qorechain/qorex-wallet-mock`](https://www.npmjs.com/package/@qorechain/qorex-wallet-mock), real hybrid signing) click through the real UI on testnet: create, refuse a wrong file, sign, verify, export and offline-verify evidence, My agreements; every page fits a 390 px phone | `cd web && pnpm dev` then `pnpm ui-e2e` |

Both end-to-end suites also pass against the deployed production app:
`E2E_RELAY_URL=https://pactum-eight.vercel.app pnpm e2e` and
`UI_BASE=https://pactum-eight.vercel.app pnpm ui-e2e`.

## Run it

Requirements: Node.js 20+, pnpm 12, and for the browser test Microsoft Edge.

```sh
# Contracts
cd contracts
pnpm install
pnpm test
pnpm dev-account          # testnet-only deployer into .env (git-ignored)
# fund it from https://dashboard.qorechain.io/faucet, then:
pnpm window register      # register its ML-DSA-87 key
pnpm window open          # open an EVM window
pnpm deploy:testnet       # writes deployments/ and web/src/generated/pactum.ts

# Web app and relayer
cd ../web
pnpm install
pnpm admin init           # relayer account into .env (git-ignored)
pnpm admin fund <relayer qor1…> 50
pnpm admin register
pnpm dev                  # http://localhost:5173, API included
```

Deploying: `web/` is a Vercel project (`vercel.json`). Set `RELAYER_MNEMONIC`
as a sensitive environment variable. At install time `scripts/build-api.mjs`
bundles each API route with its dependencies into one ES module, because
Vercel’s function loader cannot load CosmJS (CommonJS) next to ESM-only
dependencies.

## Repository

| Path | |
| --- | --- |
| `contracts/` | Hardhat 3 project, scaffolded with `npx create-qorechain-dapp contracts --template hardhat` |
| `contracts/contracts/HybridTx.sol` | Reads a QoreChain hybrid transaction in the EVM |
| `contracts/contracts/Pactum.sol` | The agreement contract |
| `web/` | Vite + React app, scaffolded with `npx create-qorechain-dapp web --template fullstack-web` |
| `web/src/lib/` | Chain logic shared by the browser, the relayer and the scripts |
| `web/server/` | The relayer; `server/routes/` holds the HTTP endpoints (`/api/relay`, `/api/health`), which `api/*.js` serves on Vercel |
| `docs/AUDIT.md`, `docs/audit/` | QCAI audit stages and the post-quantum design |

## Privacy

- The document never leaves the device; only its SHA-256 fingerprint goes on
  chain, and it reveals nothing without the file.
- On chain and public: the fingerprint, party addresses, the title if one is
  given, and when each party responded.
- No database, analytics or cookies. The app stores only a wallet-connected
  flag and unsealed transaction hashes in the browser’s local storage.
- Pages send no referrer, so agreement links do not leak to linked sites.

## Limitations

- Testnet only: the PQC precompiles are active on `qorechain-diana`; mainnet
  activation needs a chain upgrade and has no date yet.
- A relayer is needed until QoreX signs EVM transactions; it is untrusted and
  replaceable (see above).
- Signers need a QoreX account with its ML-DSA-87 key registered on QoreChain
  and a little test QOR for the fee (about 0.05 QOR per signature).
- The deadline is checked when a signature is sealed (EVM block time).
- The evidence file carries the public keys as registered at export time; the
  agreement page reads them live from the chain.

## AI usage

See [AI_USAGE.md](AI_USAGE.md).

## Credits

- QoreChain: [`create-qorechain-dapp`](https://www.npmjs.com/package/create-qorechain-dapp) (hardhat and
  fullstack-web templates), `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/pqc`,
  `@qorechain/qorex-types`, `@qorechain/qorex-wallet-mock`
- Hardhat 3, viem, CosmJS, React, React Router, TanStack Query, `qrcode`,
  `@scure/base`, Vite, Playwright (`playwright-core`)
- Fonts: Bodoni Moda, Public Sans, IBM Plex Mono (Google Fonts, SIL OFL)

## License

MIT
