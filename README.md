# Pactum

**Agreements that stay provable after Q-Day.**

Pactum is a document-signing dApp on the QoreChain testnet. Every signature is a
hybrid secp256k1 + ML-DSA-87 (NIST FIPS 204) signature made by the signer's own
QoreX wallet, and a smart contract re-verifies the post-quantum half on chain
with QoreChain's `pqcVerify` precompile before it records anything.

The document itself never leaves your browser: only its SHA-256 fingerprint is
recorded.

> Work in progress for the QoreChain "Build Before Q-Day" Developer Fest
> (Post-Quantum dApp category). Full documentation lands as the build
> progresses.

## Repository layout

| Folder | What it is |
| --- | --- |
| `contracts/` | Hardhat 3 project, scaffolded with `npx create-qorechain-dapp contracts --template hardhat` |
| `web/` | Vite + React app, scaffolded with `npx create-qorechain-dapp web --template fullstack-web` |

## Built with

- [`create-qorechain-dapp`](https://www.npmjs.com/package/create-qorechain-dapp) (hardhat and fullstack-web templates)
- [`@qorechain/sdk`](https://www.npmjs.com/package/@qorechain/sdk), [`@qorechain/evm`](https://www.npmjs.com/package/@qorechain/evm), [`@qorechain/pqc`](https://www.npmjs.com/package/@qorechain/pqc), [`@qorechain/qorex-types`](https://www.npmjs.com/package/@qorechain/qorex-types)
- Hardhat 3, viem, Vite, React

## License

MIT
