# Pactum contracts

Hardhat 3 project, scaffolded with `npx create-qorechain-dapp contracts --template hardhat`.

- `contracts/HybridTx.sol`: reads a QoreChain hybrid (secp256k1 + ML-DSA-87) native transaction from calldata and rebuilds the signed bytes and the transaction hash.
- `contracts/Pactum.sol`: the agreement contract; verifies every action with the `pqcKeyStatus` and `pqcVerify` precompiles.
- `test/Pactum.ts`: 21 tests on real hybrid-signed transactions.

```sh
pnpm test
pnpm window status | register | open
pnpm deploy:testnet
pnpm check-proof <native tx hash>
```

See the [main README](../README.md) and [docs/AUDIT.md](../docs/AUDIT.md).
