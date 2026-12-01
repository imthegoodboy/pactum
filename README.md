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
- **Guilloché seals and certificate borders** generated from each agreement
  id, as on banknotes and cheques: a visual fingerprint of the agreement.
- Printable certificate, share link with QR code for the QoreX mobile app.

![An executed agreement with one signature verified](docs/screenshots/agreement-verified.png)

## On-chain proof (qorechain-diana testnet)

| | |
| --- | --- |
| Pactum contract | [`0x6595e598Cc0085508Ba4633fCC6013C9f97C8F8B`](https://explore.qore.network/address/0x6595e598Cc0085508Ba4633fCC6013C9f97C8F8B) |
| Deployment | [`0xb18b2571…`](https://explore.qore.network/tx/0xb18b2571cc365033c1d5f11eedc748e0cb24a0af7541b759d682a843dc4f8ed7), block 11,087,702, after the QCAI Stage 1 fixes |
| First deployment | [`0x20ddbB1b…2A1C`](https://explore.qore.network/address/0x20ddbB1bb8D79bFd87821F4250eE8966DF242A1C), the version audited in Stage 1 |
| Deployer | `qor1p5xf5n9eyuzlff0u06a0ss8v9hmunlhj6qqmee` |
| Relayer | `qor1acm4wg5kjz45mz7jj8wlndcy4hquuqarhyerc4` (EVM window scoped to Pactum) |
| Creator’s wallet (QoreX) | `qor1z9v4dxqyz8fmm8cdyemtt4fnvdnvg3ska9kank` |

An agreement created and signed **through the web UI** by two QoreX-derived
wallets (`0x7fd2b1d5…fe68`, executed):

| Party | Hybrid-signed native tx | Sealed by the contract |
| --- | --- | --- |
| `qor1mz0ad7…ccheq` (creator) | [`2707F2F2…0A28`](https://explore.qore.network/tx/2707F2F27D20F82BA2A3829C4DC69699EE1E6FE5DAA0741E5D4E7B55997D0A28) | [`0x9ec49e29…cb0c`](https://explore.qore.network/tx/0x9ec49e290fd7d73c89f01dd6916ae608bd234db14d87f6fe7a06e8fa9e4dcb0c) |
| `qor14w8k4e…lnnq9h` | [`484853C6…2528`](https://explore.qore.network/tx/484853C6B9910EDCCB20C15567D1409DF1D3AAFBCB1B34457EAC59962AC12528) | [`0x92591181…63a4`](https://explore.qore.network/tx/0x9259118157001ddd70266b9608b7049f4bf5fae75b16322a477206fa70f763a4) |

Check any of it yourself:

```sh
cd contracts && pnpm check-proof 2707F2F27D20F82BA2A3829C4DC69699EE1E6FE5DAA0741E5D4E7B55997D0A28
#   ML-DSA-87    VALID, verified on chain by Pactum via pqcVerify
cd web && pnpm run agreement 0x7fd2b1d5b8d13f7d894103b0822b3223a8cdd6eb9506fa33eb65e48b43ccfe68
```

## Security audit

QCAI audit (EVM/Solidity setting): Stage 1 report, every finding with its fix or
reason and regression test, and Stage 2 are in [docs/AUDIT.md](docs/AUDIT.md)
and [docs/audit/](docs/audit/).

## Tests

| Suite | What it proves | Run |
| --- | --- | --- |
| Contract (27 tests) | Every check in [AUDIT.md](docs/AUDIT.md) and a regression test per QCAI finding, on real hybrid-signed transactions from `@qorechain/sdk` verified with the real ML-DSA-87 implementation, plus a real QoreX testnet transaction read byte for byte | `cd contracts && pnpm test` |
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
