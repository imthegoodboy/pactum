# AI usage

Pactum was built by a solo developer working with **Claude Code** (Anthropic’s
coding agent, model Claude Opus 5.5) as an AI pair programmer. This file
records what the AI did, what the person did, and how the AI’s output was
checked.

## What the AI did

- **Research.** Read the hackathon rules, prizes and FAQ, and the QoreChain
  documentation. It then installed the `@qorechain/*` packages and read their
  type definitions to learn what the tools actually allow: for example that
  QoreX only exposes `signAndBroadcast` to dApps, that the public endpoints send
  CORS headers, and how the hybrid sign bytes are built.
- **Idea and architecture.** Compared the categories and existing entries,
  proposed Pactum, and designed the key mechanism: extracting the wallet’s
  ML-DSA-87 signature from a native QoreX transaction and re-verifying it in an
  EVM contract through `pqcVerify`. It proved this worked on the developer’s
  real testnet transaction before any product code was written.
- **Code.** Wrote the Solidity contracts (`HybridTx`, `Pactum`), the
  Hardhat tests, the deploy and proof scripts, the shared TypeScript chain
  library, the relayer and its API, and the React app.
- **Design.** Proposed the visual direction (security printing: guilloché
  seals and certificate borders generated from each agreement id), reviewed
  screenshots of its own work and revised the layout.
- **Testing.** Wrote and ran three suites: contract tests on real
  hybrid-signed transactions, a live testnet end-to-end test, and a browser
  end-to-end test with two QoreX test wallets clicking through the real UI.

## What the person did

- Chose the hackathon and the category, and approved the idea.
- Registered for the fest, set up QoreX on testnet, funded the deployer, and
  made the real QoreX transaction used as the first proof.
- Set direction and quality bars throughout (production-ready, everything on
  chain, privacy, a design that does not look generated) and reviewed the
  result.
- Runs the QCAI audit stages on the QoreChain dashboard and records the demo
  video.

## How the AI’s output was verified

Nothing was accepted on the AI’s word:

- The core claim was checked on chain first: the deployed contract verifies a
  real QoreX transaction’s ML-DSA-87 signature through `pqcVerify`
  (`pnpm check-proof`).
- Contract tests use real ML-DSA-87 signatures, checked by the real FIPS 204
  implementation before the precompile double accepts them, so they fail if
  the contract rebuilds the signed bytes even one byte differently.
- The end-to-end suites run against the live testnet with fresh accounts, and
  through the real browser UI.
- Secrets were kept out of the repository and scanned for before each commit.
